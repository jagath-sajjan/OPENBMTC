import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    Pressable,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from 'react-native';
import { SafeAreaView, type Edge, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import {
    getAllStops,
    getLiveEtaAPI,
    getLiveVehiclesAPI,
    getNearbyStopsAPI,
    getRouteEndpoints,
    getRouteMapFeaturesAPI,
    getRouteStopFeaturesAPI,
    searchAll,
} from '../../utils/api';
import {
    clearActiveTrip,
    loadHomeSnapshot,
    loadSavedStore,
    saveHomeSnapshot,
    startActiveTrip,
    type CachedHomeSnapshot,
    type RoutinePlace,
    type SavedStore,
} from '../../utils/storage';
import {
    buildTripShareMessage,
    estimateWalkMinutes,
    findNextScheduled,
    formatClockFromTimestamp,
    formatShortDistance,
    getDefaultRoutineKey,
    getGreetingKey,
    getIstParts,
    getLastBusWindow,
} from '../../utils/routine';
import { fontForText, useLanguage } from '../../utils/preferences';
import RoutineSetupModal from '../../components/RoutineSetupModal';
import { WebTransitMap, type WebTransitMapHandle } from '../../components/WebTransitMap';
import { getLeftRailWidth, LAPTOP_BREAKPOINT } from './_layout';
import type { LiveEta, LiveVehicle, Route, Stop } from '../../types/database';

const CENTRAL_BENGALURU: [number, number] = [77.5946, 12.9716];
const HOME_MAP_PADDING = { top: 72, bottom: 48, left: 48, right: 48 };

interface NearestBusRow {
    routeId: string;
    destination: string;
    etaMinutes: number | null;
    scheduledTime?: string | null;
    serviceType?: string;
}

interface NearestStopView {
    id: string;
    name: string;
    nameKn?: string | null;
    distanceMeters: number;
    lat?: number;
    lng?: number;
    buses: NearestBusRow[];
    fromCache?: boolean;
}

function getIconTintForService(serviceType?: string): string {
    const lower = (serviceType || '').toLowerCase();
    if (lower.includes('vayu') || lower.includes('airport')) return '#A8E5BC';
    if (lower.includes('vajra')) return '#C7ADEB';
    return '#FFA776';
}

function isNetworkFailure(err: any): boolean {
    if (!err) return false;
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.onLine) {
        return true;
    }
    if (err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED') return true;
    if (err.isAxiosError && !err.response) return true;
    const msg = String(err.message || '').toLowerCase();
    return msg.includes('network error') || msg.includes('failed to fetch');
}

export default function HomeScreen() {
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const isLaptop = width >= LAPTOP_BREAKPOINT;
    const isSmallPhone = width < 375;
    const railWidth = getLeftRailWidth(width);
    const laptopLeftWidth = Math.round(Math.min(500, Math.max(390, (width - railWidth) * 0.4)));
    const router = useRouter();
    const { t, font, lang, stopPrimaryName } = useLanguage();
    const isKn = lang === 'kn';

    const [nowMinutes, setNowMinutes] = useState(() => getIstParts().totalMinutes);
    const [saved, setSaved] = useState<SavedStore>({
        stops: [],
        routes: [],
        commutes: [],
        recents: [],
        routines: {},
        activeTrip: null,
    });
    const [selectedRoutineKey, setSelectedRoutineKey] = useState<'home' | 'college' | null>(null);
    const [heroEta, setHeroEta] = useState<LiveEta | null>(null);
    const [heroNextEta, setHeroNextEta] = useState<LiveEta | null>(null);
    const [heroLoading, setHeroLoading] = useState(false);

    const [hasLocationPermission, setHasLocationPermission] = useState(false);
    const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
    const [nearestStop, setNearestStop] = useState<NearestStopView | null>(null);
    const [nearestLoading, setNearestLoading] = useState(false);

    const [snapshot, setSnapshot] = useState<CachedHomeSnapshot | null>(null);
    const [isOffline, setIsOffline] = useState(
        Platform.OS === 'web' && typeof navigator !== 'undefined' ? !navigator.onLine : false
    );

    const [whereToQuery, setWhereToQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const [searchStops, setSearchStops] = useState<Stop[]>([]);
    const [searchRoutes, setSearchRoutes] = useState<Route[]>([]);
    const [searching, setSearching] = useState(false);
    const searchReqIdRef = useRef(0);

    const [modalVisible, setModalVisible] = useState(false);
    const [modalLabel, setModalLabel] = useState<'home' | 'college'>('home');
    const [shareFeedback, setShareFeedback] = useState<string | null>(null);

    // Laptop map state
    const mapRef = useRef<WebTransitMapHandle | null>(null);
    const [mapReady, setMapReady] = useState(false);
    const allStopsLoadedRef = useRef(false);
    const userCenteredRef = useRef(false);
    const routeReqIdRef = useRef(0);
    const [selectedMapRoute, setSelectedMapRoute] = useState<string | null>(null);
    const [mapRouteVehicles, setMapRouteVehicles] = useState<LiveVehicle[]>([]);
    const [mapRouteLoading, setMapRouteLoading] = useState(false);

    const refreshCounterRef = useRef(0);
    const lastSnapshotRef = useRef<CachedHomeSnapshot | null>(null);

    // Keep IST clock fresh
    useEffect(() => {
        const tick = () => setNowMinutes(getIstParts().totalMinutes);
        tick();
        const id = setInterval(tick, 30_000);
        return () => clearInterval(id);
    }, []);

    // Web online/offline events
    useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined') return;
        const onOnline = () => {
            setIsOffline(false);
            void refreshAll(saved, selectedRoutineKey);
        };
        const onOffline = () => setIsOffline(true);
        window.addEventListener('online', onOnline);
        window.addEventListener('offline', onOffline);
        return () => {
            window.removeEventListener('online', onOnline);
            window.removeEventListener('offline', onOffline);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saved, selectedRoutineKey]);

    const activeRoutineKey = useMemo(() => {
        if (selectedRoutineKey && saved.routines[selectedRoutineKey]) {
            return selectedRoutineKey;
        }
        return getDefaultRoutineKey(saved.routines, nowMinutes);
    }, [selectedRoutineKey, saved.routines, nowMinutes]);

    const activeRoutine: RoutinePlace | null = activeRoutineKey
        ? saved.routines[activeRoutineKey] ?? null
        : null;

    const persistSnapshot = useCallback(async (patch: Partial<CachedHomeSnapshot>) => {
        const next: CachedHomeSnapshot = {
            ...(lastSnapshotRef.current || { updatedAt: Date.now() }),
            ...patch,
            updatedAt: Date.now(),
        };
        lastSnapshotRef.current = next;
        setSnapshot(next);
        await saveHomeSnapshot(next);
    }, []);

    const fetchHeroLive = useCallback(
        async (routine: RoutinePlace | null, reqId: number) => {
            if (!routine) {
                setHeroEta(null);
                setHeroNextEta(null);
                setHeroLoading(false);
                return;
            }
            setHeroLoading(true);
            try {
                const res = await getLiveEtaAPI(routine.stopId, routine.routeId);
                if (reqId !== refreshCounterRef.current) return;
                const arrivals = res.arrivals || [];
                const first = arrivals[0] ?? null;
                const second = arrivals[1] ?? null;
                setHeroEta(first);
                setHeroNextEta(second);
                setIsOffline(false);
                await persistSnapshot({
                    routineKey: routine.label,
                    heroEta: first
                        ? {
                              routeId: routine.routeId,
                              stopId: routine.stopId,
                              stopName: routine.stopName,
                              destination: routine.destination,
                              etaMinutes: first.eta_minutes,
                              vehicleNo: first.vehicle_no,
                              capturedAt: Date.now(),
                          }
                        : null,
                });
            } catch (err) {
                if (reqId !== refreshCounterRef.current) return;
                if (isNetworkFailure(err)) setIsOffline(true);
                setHeroEta(null);
                setHeroNextEta(null);
            } finally {
                if (reqId === refreshCounterRef.current) setHeroLoading(false);
            }
        },
        [persistSnapshot]
    );

    const fetchNearest = useCallback(
        async (store: SavedStore, reqId: number) => {
            const { status } = await Location.getForegroundPermissionsAsync();
            const granted = status === 'granted';
            if (reqId !== refreshCounterRef.current) return;
            setHasLocationPermission(granted);
            if (!granted) {
                setNearestLoading(false);
                return;
            }

            setNearestLoading(true);
            try {
                const pos = await Location.getCurrentPositionAsync({
                    accuracy: Location.Accuracy.Balanced,
                });
                setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                const nearby = await getNearbyStopsAPI(
                    pos.coords.latitude,
                    pos.coords.longitude,
                    2000,
                    1,
                    true
                );
                if (reqId !== refreshCounterRef.current) return;

                const stop = nearby.stops[0];
                if (!stop) {
                    setNearestStop(null);
                    setIsOffline(false);
                    return;
                }

                const coords = Array.isArray(stop.geometry?.coordinates)
                    ? (stop.geometry.coordinates as number[])
                    : null;
                const lat = coords && Number.isFinite(coords[1]) ? coords[1] : undefined;
                const lng = coords && Number.isFinite(coords[0]) ? coords[0] : undefined;

                const primaryStopId = stop.chalo_stop_id || stop.stop_ids?.[0] || stop.id;
                const candidateRoutes = (stop.route_list || []).slice(0, 8);
                const nowMins = getIstParts().totalMinutes;

                const routeResults = await Promise.all(
                    candidateRoutes.map(async (routeId): Promise<NearestBusRow> => {
                        const [etaRes, endpoints] = await Promise.all([
                            getLiveEtaAPI(primaryStopId, routeId).catch(() => null),
                            getRouteEndpoints(routeId).catch(() => null),
                        ]);
                        const first = etaRes?.arrivals?.[0] ?? null;

                        let scheduledTime: string | null = null;
                        const matchingRoutine = [store.routines.home, store.routines.college].find(
                            (r) => r && r.routeId.toUpperCase() === routeId.toUpperCase()
                        );
                        if (!first && matchingRoutine?.scheduledTimes?.length) {
                            const nextSched = findNextScheduled(
                                matchingRoutine.scheduledTimes,
                                nowMins
                            );
                            if (nextSched && !nextSched.tomorrow) {
                                scheduledTime = nextSched.time;
                            }
                        }

                        return {
                            routeId,
                            destination:
                                first?.destination ||
                                endpoints?.to ||
                                endpoints?.from ||
                                stop.name,
                            etaMinutes: first ? first.eta_minutes : null,
                            scheduledTime,
                            serviceType: endpoints?.serviceType,
                        };
                    })
                );

                if (reqId !== refreshCounterRef.current) return;

                routeResults.sort((a, b) => {
                    const aLive = typeof a.etaMinutes === 'number';
                    const bLive = typeof b.etaMinutes === 'number';
                    if (aLive !== bLive) return aLive ? -1 : 1;
                    if (aLive && bLive) return (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999);
                    const aSched = Boolean(a.scheduledTime);
                    const bSched = Boolean(b.scheduledTime);
                    if (aSched !== bSched) return aSched ? -1 : 1;
                    return 0;
                });

                const top3 = routeResults.slice(0, 3);
                const nextNearest: NearestStopView = {
                    id: primaryStopId,
                    name: stop.name,
                    nameKn: stop.name_kn ?? null,
                    distanceMeters: stop.distance_meters ?? 0,
                    lat,
                    lng,
                    buses: top3,
                };
                setNearestStop(nextNearest);
                setIsOffline(false);
                await persistSnapshot({
                    nearestStop: {
                        id: nextNearest.id,
                        name: nextNearest.name,
                        nameKn: nextNearest.nameKn,
                        distanceMeters: nextNearest.distanceMeters,
                        lat,
                        lng,
                        buses: nextNearest.buses.map((b) => ({
                            routeId: b.routeId,
                            destination: b.destination,
                            etaMinutes: b.etaMinutes,
                            serviceType: b.serviceType,
                        })),
                    },
                });
            } catch (err) {
                if (reqId !== refreshCounterRef.current) return;
                if (isNetworkFailure(err)) setIsOffline(true);
            } finally {
                if (reqId === refreshCounterRef.current) setNearestLoading(false);
            }
        },
        [persistSnapshot]
    );

    const refreshAll = useCallback(
        async (store: SavedStore, forcedKey?: 'home' | 'college' | null) => {
            const reqId = ++refreshCounterRef.current;
            const nowMins = getIstParts().totalMinutes;
            const key =
                forcedKey && store.routines[forcedKey]
                    ? forcedKey
                    : getDefaultRoutineKey(store.routines, nowMins);
            const routine = key ? store.routines[key] ?? null : null;
            await Promise.all([fetchHeroLive(routine, reqId), fetchNearest(store, reqId)]);
        },
        [fetchHeroLive, fetchNearest]
    );

    useFocusEffect(
        useCallback(() => {
            let cancelled = false;
            let timer: ReturnType<typeof setInterval> | null = null;

            Promise.all([loadSavedStore(), loadHomeSnapshot()]).then(([store, snap]) => {
                if (cancelled) return;
                setSaved(store);
                if (snap) {
                    lastSnapshotRef.current = snap;
                    setSnapshot(snap);
                }
                void refreshAll(store, selectedRoutineKey);
                timer = setInterval(() => {
                    void refreshAll(store, selectedRoutineKey);
                }, 20_000);
            });

            return () => {
                cancelled = true;
                if (timer) clearInterval(timer);
            };
        }, [refreshAll, selectedRoutineKey])
    );

    // Load all 5,292 stops onto the laptop map once (cached 24h)
    useEffect(() => {
        if (!isLaptop || Platform.OS !== 'web' || !mapReady || allStopsLoadedRef.current) return;
        let cancelled = false;

        getAllStops()
            .then((stops) => {
                if (cancelled) return;
                allStopsLoadedRef.current = true;
                const features = stops
                    .filter((s) => Array.isArray(s.geometry?.coordinates))
                    .map((s) => ({
                        type: 'Feature',
                        geometry: s.geometry,
                        properties: {
                            name: s.name,
                            name_kn: s.name_kn ?? null,
                            stop_id: s.chalo_stop_id ?? s.stop_ids?.[0] ?? null,
                            route_count: s.route_count,
                        },
                    }));
                mapRef.current?.sendCommand({
                    type: 'setStops',
                    data: { type: 'FeatureCollection', features },
                });
            })
            .catch(() => {});

        return () => {
            cancelled = true;
        };
    }, [isLaptop, mapReady]);

    const displayedNearest: NearestStopView | null = nearestStop
        ? nearestStop
        : isOffline && snapshot?.nearestStop
          ? { ...snapshot.nearestStop, fromCache: true }
          : null;

    // Show user dot, nearest stop pin, and walking path zoomed to fit on laptop map
    useEffect(() => {
        if (!isLaptop || Platform.OS !== 'web' || !mapReady || selectedMapRoute) return;
        const stopLat = displayedNearest?.lat;
        const stopLng = displayedNearest?.lng;
        if (
            !userCoords ||
            typeof stopLat !== 'number' ||
            typeof stopLng !== 'number'
        ) {
            return;
        }

        let cancelled = false;
        const shouldFit = !userCenteredRef.current;
        const user = userCoords;
        const stop = { lat: stopLat, lng: stopLng };

        // Draw straight dashed connector immediately and zoom to fit
        mapRef.current?.sendCommand({
            type: 'setWalkContext',
            user,
            stop,
            fit: shouldFit,
        });
        userCenteredRef.current = true;

        // Upgrade to actual street-following footpath if routing service responds quickly
        const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${user.lng},${user.lat};${stop.lng},${stop.lat}?overview=full&geometries=geojson`;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;

        fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (cancelled) return;
                const coords = data?.routes?.[0]?.geometry?.coordinates;
                if (Array.isArray(coords) && coords.length >= 2) {
                    mapRef.current?.sendCommand({
                        type: 'setWalkContext',
                        user,
                        stop,
                        path: coords,
                        fit: shouldFit,
                    });
                }
            })
            .catch(() => {
                // Keep direct dashed connector
            })
            .finally(() => {
                if (timer) clearTimeout(timer);
            });

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            ctrl?.abort();
        };
    }, [
        isLaptop,
        mapReady,
        userCoords,
        displayedNearest?.lat,
        displayedNearest?.lng,
        selectedMapRoute,
    ]);

    // Highlight selected route and live buses on the laptop map
    const highlightRouteOnMap = useCallback(async (routeId: string) => {
        const clean = routeId.trim().toUpperCase();
        const reqId = ++routeReqIdRef.current;
        setSelectedMapRoute(clean);
        setMapRouteLoading(true);
        setMapRouteVehicles([]);

        const livePromise = getLiveVehiclesAPI(clean, 300)
            .then((r) => r.vehicles || [])
            .catch(() => [] as LiveVehicle[]);

        try {
            const [features, exactStops] = await Promise.all([
                getRouteMapFeaturesAPI(clean),
                getRouteStopFeaturesAPI(clean),
            ]);
            if (reqId !== routeReqIdRef.current) return;

            if (features.length > 0) {
                const upFeature =
                    features.find((f: any) => f.properties?.direction === 'UP') || features[0];
                const downFeature =
                    features.find(
                        (f: any) =>
                            f !== upFeature &&
                            (f.properties?.direction === 'DOWN' ||
                                f.properties?.first_stop === upFeature?.properties?.last_stop)
                    ) || null;

                const upFeatures = upFeature ? [upFeature] : [];
                const downFeatures = downFeature ? [downFeature] : [];
                const allowedStopIds = new Set<string>();
                [upFeature, downFeature].forEach((feat: any) => {
                    (feat?.properties?.stop_ids || []).forEach((sid: string) =>
                        allowedStopIds.add(sid)
                    );
                });

                const stopFeatures = exactStops
                    .filter((f: any) =>
                        allowedStopIds.size === 0
                            ? true
                            : allowedStopIds.has(f.properties?.chalo_stop_id)
                    )
                    .map((f: any) => ({
                        type: 'Feature',
                        geometry: f.geometry,
                        properties: {
                            name: f.properties?.name || '',
                            name_kn: f.properties?.name_kn ?? null,
                            stop_id: f.properties?.chalo_stop_id ?? f.properties?.id ?? null,
                            route_count: f.properties?.route_count ?? 0,
                        },
                    }));

                mapRef.current?.sendCommand({
                    type: 'setRoute',
                    upFeatures,
                    downFeatures,
                    stopFeatures,
                    direction: 'BOTH',
                    fit: true,
                });
            }
        } catch {
            // Keep UI calm on transient route fetch failure
        } finally {
            if (reqId === routeReqIdRef.current) setMapRouteLoading(false);
        }

        const vehicles = await livePromise;
        if (reqId !== routeReqIdRef.current) return;
        setMapRouteVehicles(vehicles);
        mapRef.current?.sendCommand({ type: 'setLiveBuses', buses: vehicles });
    }, []);

    const clearMapRoute = useCallback(() => {
        routeReqIdRef.current += 1;
        setSelectedMapRoute(null);
        setMapRouteVehicles([]);
        setMapRouteLoading(false);
        userCenteredRef.current = false;
        mapRef.current?.sendCommand({ type: 'clearRoute' });
    }, []);

    // Keep live buses fresh while a route is selected on laptop
    useEffect(() => {
        if (!isLaptop || !mapReady || !selectedMapRoute) return;
        const id = setInterval(() => {
            getLiveVehiclesAPI(selectedMapRoute, 300)
                .then((res) => {
                    const vehicles = res.vehicles || [];
                    setMapRouteVehicles(vehicles);
                    mapRef.current?.sendCommand({ type: 'setLiveBuses', buses: vehicles });
                })
                .catch(() => {});
        }, 15_000);
        return () => clearInterval(id);
    }, [isLaptop, mapReady, selectedMapRoute]);

    // Inline "Where to?" autocomplete
    useEffect(() => {
        const trimmed = whereToQuery.trim();
        if (trimmed.length < 2) {
            searchReqIdRef.current += 1;
            setSearchStops([]);
            setSearchRoutes([]);
            setSearching(false);
            return;
        }
        const reqId = ++searchReqIdRef.current;
        setSearching(true);
        const timer = setTimeout(() => {
            searchAll(trimmed, 5)
                .then((res) => {
                    if (reqId !== searchReqIdRef.current) return;
                    setSearchStops(res.stops.slice(0, 4));
                    setSearchRoutes(res.routes.slice(0, 3));
                })
                .catch(() => {
                    if (reqId !== searchReqIdRef.current) return;
                    setSearchStops([]);
                    setSearchRoutes([]);
                })
                .finally(() => {
                    if (reqId === searchReqIdRef.current) setSearching(false);
                });
        }, 220);
        return () => clearTimeout(timer);
    }, [whereToQuery]);

    // New user: ask for location AFTER tapping Set Home
    const handleSetHome = async () => {
        try {
            const { status } = await Location.getForegroundPermissionsAsync();
            if (status !== 'granted') {
                const req = await Location.requestForegroundPermissionsAsync();
                setHasLocationPermission(req.status === 'granted');
                if (req.status === 'granted') {
                    const reqId = ++refreshCounterRef.current;
                    void fetchNearest(saved, reqId);
                }
            } else {
                setHasLocationPermission(true);
            }
        } catch {
            // Proceed to routine setup regardless
        }
        setModalLabel('home');
        setModalVisible(true);
    };

    const handleRoutineSaved = async () => {
        const store = await loadSavedStore();
        setSaved(store);
        await refreshAll(store, selectedRoutineKey);
    };

    const handleTrackPrimary = async () => {
        if (!activeRoutine) return;
        const nextStore = await startActiveTrip({
            routeId: activeRoutine.routeId,
            stopId: activeRoutine.stopId,
            stopName: activeRoutine.stopName,
            destination: activeRoutine.destination,
        });
        setSaved(nextStore);

        if (isLaptop && Platform.OS === 'web') {
            void highlightRouteOnMap(activeRoutine.routeId);
        } else {
            router.push({
                pathname: '/live-track',
                params: { routeId: activeRoutine.routeId },
            });
        }
    };

    const handleEndTrip = async () => {
        const nextStore = await clearActiveTrip();
        setSaved(nextStore);
        setShareFeedback(null);
    };

    const handleWhereToSubmit = () => {
        const q = whereToQuery.trim();
        if (!q) {
            router.push('/plan-trip');
            return;
        }
        setWhereToQuery('');
        setSearchStops([]);
        setSearchRoutes([]);
        router.push({ pathname: '/plan-trip', params: { to: q } });
    };

    const handleShareTrip = async () => {
        const trip = saved.activeTrip;
        if (!trip) return;
        const sched = activeRoutine
            ? findNextScheduled(activeRoutine.scheduledTimes, nowMinutes)
            : null;
        const lastBus = activeRoutine
            ? getLastBusWindow(activeRoutine.lastBusTime, nowMinutes)
            : null;

        const message = buildTripShareMessage({
            routeId: trip.routeId,
            fromStop: trip.stopName,
            destination: trip.destination,
            etaMinutes: heroEta ? heroEta.eta_minutes : null,
            scheduledTime: sched && !sched.tomorrow ? sched.time : lastBus?.time ?? null,
            lastBus: Boolean(lastBus),
        });

        try {
            if (Platform.OS === 'web') {
                const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
                if (nav?.share) {
                    await nav.share({ title: 'My BMTC trip', text: message });
                } else if (nav?.clipboard?.writeText) {
                    await nav.clipboard.writeText(message);
                    setShareFeedback('Copied for family');
                    setTimeout(() => setShareFeedback(null), 2600);
                } else {
                    setShareFeedback(message);
                    setTimeout(() => setShareFeedback(null), 3500);
                }
            } else {
                await Share.share({ message });
            }
        } catch {
            // User dismissed share sheet
        }
    };

    const handleMapEvent = useCallback(
        (evt: Record<string, any>) => {
            if (evt.type === 'ready') {
                setMapReady(true);
            } else if (evt.type === 'stopClick' && evt.stop?.name) {
                router.push({
                    pathname: '/stop-details',
                    params: { id: evt.stop.stop_id || '', name: evt.stop.name },
                });
            }
        },
        [router]
    );

    const greetingKey = getGreetingKey(nowMinutes, Boolean(saved.routines.college));
    const walkMinutes = useMemo(() => {
        if (!activeRoutine) return 5;
        if (
            nearestStop &&
            nearestStop.name.toLowerCase() === activeRoutine.stopName.toLowerCase() &&
            nearestStop.distanceMeters > 0
        ) {
            return estimateWalkMinutes(nearestStop.distanceMeters);
        }
        return activeRoutine.walkMinutes || 5;
    }, [activeRoutine, nearestStop]);

    const lastBusWindow = activeRoutine
        ? getLastBusWindow(activeRoutine.lastBusTime, nowMinutes)
        : null;
    const nextScheduled = activeRoutine
        ? findNextScheduled(activeRoutine.scheduledTimes, nowMinutes)
        : null;
    const cachedHero =
        snapshot?.heroEta &&
        activeRoutine &&
        snapshot.heroEta.routeId.toUpperCase() === activeRoutine.routeId.toUpperCase() &&
        snapshot.heroEta.stopId === activeRoutine.stopId
            ? snapshot.heroEta
            : null;

    const leaveFromLive = heroEta ? heroEta.eta_minutes - walkMinutes : null;
    const leaveFromSched =
        !heroEta && nextScheduled && !nextScheduled.tomorrow && nextScheduled.minutesAway <= 90
            ? nextScheduled.minutesAway - walkMinutes
            : null;

    const formatLeaveText = (mins: number, arrivalMins: number) => {
        if (arrivalMins <= 0) return 'At stop now';
        if (mins <= 0) return 'Leave now';
        return `Leave in ${mins} min`;
    };

    const hasHome = Boolean(saved.routines.home);
    const hasCollege = Boolean(saved.routines.college);
    const webNoOutline =
        Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : undefined;
    const bottomPad = (isKn ? 74 : 68) + Math.max(insets.bottom, 10) + 18;

    // Shared UI building blocks
    const renderWordmarkAndGreeting = () => (
        <View style={styles.brandBlock}>
            <Text style={isLaptop ? styles.wordmarkLaptop : styles.wordmarkPhone}>
                OpenBMTC
            </Text>
            <Text
                style={[
                    isLaptop ? styles.greetingLaptop : styles.greetingPhone,
                    { fontFamily: font('medium'), lineHeight: isKn ? 30 : 26 },
                ]}
            >
                {t(greetingKey)}
            </Text>
        </View>
    );

    const renderCredit = () => (
        <Text style={styles.creditLine}>Made by Jagath Sajjan</Text>
    );

    const renderMainCard = () => {
        if (!activeRoutine) {
            return (
                <View style={styles.card}>
                    <View style={styles.newUserTop}>
                        <Ionicons name="home-outline" size={24} color="#2D3748" />
                        <Text style={[styles.cardTitle, { fontFamily: font('bold') }]}>
                            {isKn ? 'ಮನೆ ಎಲ್ಲಿದೆ?' : "Where's home?"}
                        </Text>
                    </View>
                    <Text style={styles.cardCopy}>
                        Save your usual stop and bus to see when to leave in one glance.
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        onPress={handleSetHome}
                        style={({ hovered, pressed }: any) => [
                            styles.primaryBtn,
                            styles.primaryMint,
                            hovered && styles.primaryMintHover,
                            pressed && styles.pressed,
                        ]}
                    >
                        <Text style={styles.primaryBtnText}>{t('setHome')}</Text>
                    </Pressable>
                </View>
            );
        }

        const primaryBg = lastBusWindow ? styles.primaryCoral : styles.primaryMint;
        const primaryHoverBg = lastBusWindow
            ? styles.primaryCoralHover
            : styles.primaryMintHover;

        return (
            <View style={styles.card}>
                {lastBusWindow && (
                    <View style={styles.inlineNoticeRow}>
                        <Ionicons name="moon" size={16} color="#C2410C" />
                        <Text style={styles.inlineNoticeText}>
                            {lastBusWindow.departedRecently
                                ? `Last bus was around ${lastBusWindow.time} — check live`
                                : `Last bus tonight around ${lastBusWindow.time}`}
                        </Text>
                    </View>
                )}

                {isOffline && (
                    <View style={styles.inlineNoticeRow}>
                        <Ionicons name="cloud-offline-outline" size={16} color="#1F2937" />
                        <Text style={styles.inlineNoticeText}>
                            {cachedHero
                                ? `Offline · last seen ${formatClockFromTimestamp(cachedHero.capturedAt)}`
                                : 'Offline · saved info'}
                        </Text>
                        <Pressable
                            accessibilityRole="button"
                            style={styles.inlineTextTap}
                            onPress={() => {
                                setIsOffline(false);
                                void refreshAll(saved, selectedRoutineKey);
                            }}
                        >
                            <Text style={styles.inlineLinkText}>Retry</Text>
                        </Pressable>
                    </View>
                )}

                <View style={styles.heroHeaderRow}>
                    <View style={styles.heroRouteIdentity}>
                        <Ionicons
                            name="bus"
                            size={16}
                            color={lastBusWindow ? '#C2410C' : '#065F46'}
                        />
                        <Text style={styles.routeCode}>{activeRoutine.routeId}</Text>
                        <Text
                            style={[
                                styles.destText,
                                { fontFamily: fontForText(activeRoutine.destination, 'medium') },
                            ]}
                            numberOfLines={1}
                        >
                            to {activeRoutine.destination}
                        </Text>
                    </View>

                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Edit routine"
                        style={styles.inlineTextTap}
                        onPress={() => {
                            setModalLabel(activeRoutine.label);
                            setModalVisible(true);
                        }}
                    >
                        <Text style={styles.inlineLinkText}>Edit</Text>
                    </Pressable>
                </View>

                {heroLoading && !heroEta && !cachedHero ? (
                    <View style={styles.heroLoadingRow}>
                        <ActivityIndicator size="small" color="#1F2937" />
                        <Text style={styles.metaText}>Checking live bus…</Text>
                    </View>
                ) : heroEta && !isOffline ? (
                    <View style={styles.metricRow}>
                        <Text style={styles.etaBig}>
                            {heroEta.eta_minutes <= 0 ? 'Now' : `${heroEta.eta_minutes} min`}
                        </Text>
                        <View style={styles.leaveBlock}>
                            <Text style={styles.leaveText}>
                                {formatLeaveText(leaveFromLive ?? 0, heroEta.eta_minutes)}
                            </Text>
                            <Text style={styles.metaText}>
                                live · ~{walkMinutes} min walk
                            </Text>
                        </View>
                    </View>
                ) : isOffline && cachedHero ? (
                    <View style={styles.metricRow}>
                        <Text style={styles.etaBig}>~{cachedHero.etaMinutes} min</Text>
                        <View style={styles.leaveBlock}>
                            <Text style={styles.metaText}>
                                last seen {formatClockFromTimestamp(cachedHero.capturedAt)}
                            </Text>
                        </View>
                    </View>
                ) : nextScheduled ? (
                    <View style={styles.metricRow}>
                        <Text style={styles.etaBig}>{nextScheduled.time}</Text>
                        <View style={styles.leaveBlock}>
                            <Text style={styles.leaveText}>
                                {leaveFromSched !== null
                                    ? formatLeaveText(leaveFromSched, nextScheduled.minutesAway)
                                    : nextScheduled.tomorrow
                                      ? 'tomorrow'
                                      : 'scheduled'}
                            </Text>
                            <Text style={styles.metaText}>
                                scheduled{leaveFromSched !== null ? ` · ~${walkMinutes}m walk` : ''}
                            </Text>
                        </View>
                    </View>
                ) : lastBusWindow ? (
                    <View style={styles.metricRow}>
                        <Text style={styles.etaBig}>{lastBusWindow.time}</Text>
                        <View style={styles.leaveBlock}>
                            <Text style={styles.leaveText}>scheduled</Text>
                            <Text style={styles.metaText}>no live GPS right now</Text>
                        </View>
                    </View>
                ) : (
                    <View style={styles.noLiveBlock}>
                        <Text style={styles.noLiveTitle}>No live bus right now</Text>
                        <Text style={styles.metaText}>
                            {heroNextEta
                                ? `Next in ${heroNextEta.eta_minutes} min`
                                : `From ${activeRoutine.stopName}`}
                        </Text>
                    </View>
                )}

                <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleTrackPrimary()}
                    style={({ hovered, pressed }: any) => [
                        styles.primaryBtn,
                        primaryBg,
                        hovered && primaryHoverBg,
                        pressed && styles.pressed,
                    ]}
                >
                    <Ionicons name="radio-outline" size={18} color="#1F2937" />
                    <Text style={styles.primaryBtnText}>{t('trackBtn')}</Text>
                </Pressable>
            </View>
        );
    };

    const renderSearchBlock = (floatingDropdown: boolean) => (
        <View style={[styles.searchBlock, floatingDropdown && styles.searchBlockRelative]}>
            <View
                style={[
                    styles.searchBar,
                    searchFocused && styles.searchBarFocused,
                ]}
            >
                <Ionicons name="search" size={18} color="#4B5563" />
                <TextInput
                    style={[styles.searchInput, { fontFamily: font('medium') }, webNoOutline]}
                    value={whereToQuery}
                    onChangeText={setWhereToQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setSearchFocused(false)}
                    onSubmitEditing={handleWhereToSubmit}
                    placeholder={t('whereTo')}
                    placeholderTextColor="#525C6B"
                    returnKeyType="search"
                />
                {searching && <ActivityIndicator size="small" color="#1F2937" />}
                {whereToQuery.length > 0 && !searching && (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Clear search"
                        style={styles.clearBtn}
                        onPress={() => {
                            setWhereToQuery('');
                            setSearchStops([]);
                            setSearchRoutes([]);
                        }}
                    >
                        <Ionicons name="close-circle" size={19} color="#4B5563" />
                    </Pressable>
                )}
            </View>

            {(searchStops.length > 0 || searchRoutes.length > 0) && (
                <View
                    style={[
                        styles.autocompleteList,
                        floatingDropdown && styles.autocompleteFloating,
                    ]}
                >
                    {searchStops.map((s) => (
                        <Pressable
                            key={`s-${s.id}-${s.name}`}
                            accessibilityRole="button"
                            style={({ hovered, pressed }: any) => [
                                styles.autocompleteRow,
                                hovered && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => {
                                setWhereToQuery('');
                                setSearchStops([]);
                                setSearchRoutes([]);
                                router.push({ pathname: '/plan-trip', params: { to: s.name } });
                            }}
                        >
                            <Ionicons name="location-outline" size={17} color="#5B21B6" />
                            <Text
                                style={[
                                    styles.autocompleteText,
                                    { fontFamily: fontForText(s.name, 'medium') },
                                ]}
                                numberOfLines={1}
                            >
                                {s.name}
                            </Text>
                        </Pressable>
                    ))}
                    {searchRoutes.map((r) => (
                        <Pressable
                            key={`r-${r.name}`}
                            accessibilityRole="button"
                            style={({ hovered, pressed }: any) => [
                                styles.autocompleteRow,
                                hovered && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => {
                                setWhereToQuery('');
                                setSearchStops([]);
                                setSearchRoutes([]);
                                if (isLaptop && Platform.OS === 'web') {
                                    void highlightRouteOnMap(r.name);
                                } else {
                                    router.push({
                                        pathname: '/live-track',
                                        params: { routeId: r.name },
                                    });
                                }
                            }}
                        >
                            <Ionicons name="bus-outline" size={17} color="#065F46" />
                            <Text style={styles.autocompleteText} numberOfLines={1}>
                                {r.name}
                            </Text>
                        </Pressable>
                    ))}
                </View>
            )}

            {/* Home & College chips ONLY once saved */}
            {(hasHome || hasCollege) && (
                <View style={styles.chipsRow}>
                    {hasHome && saved.routines.home && (
                        <Pressable
                            accessibilityRole="button"
                            style={({ hovered, pressed }: any) => [
                                styles.shortcutChip,
                                hovered && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() =>
                                router.push({
                                    pathname: '/plan-trip',
                                    params: { to: saved.routines.home!.stopName },
                                })
                            }
                        >
                            <Ionicons name="home-outline" size={16} color="#065F46" />
                            <Text
                                style={[styles.shortcutText, { fontFamily: font('semibold') }]}
                                numberOfLines={1}
                            >
                                {t('homeLabel')}
                            </Text>
                        </Pressable>
                    )}
                    {hasCollege && saved.routines.college && (
                        <Pressable
                            accessibilityRole="button"
                            style={({ hovered, pressed }: any) => [
                                styles.shortcutChip,
                                hovered && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() =>
                                router.push({
                                    pathname: '/plan-trip',
                                    params: { to: saved.routines.college!.stopName },
                                })
                            }
                        >
                            <Ionicons name="school-outline" size={16} color="#92400E" />
                            <Text
                                style={[styles.shortcutText, { fontFamily: font('semibold') }]}
                                numberOfLines={1}
                            >
                                {t('collegeLabel')}
                            </Text>
                        </Pressable>
                    )}
                </View>
            )}
        </View>
    );

    const renderNearestStop = (selectableForMap: boolean) => {
        if (!hasLocationPermission) {
            return null;
        }

        if (nearestLoading && !displayedNearest) {
            return (
                <View style={styles.card}>
                    <View style={styles.heroLoadingRow}>
                        <ActivityIndicator size="small" color="#1F2937" />
                        <Text style={styles.metaText}>Finding closest stop…</Text>
                    </View>
                </View>
            );
        }

        if (!displayedNearest) return null;

        return (
            <View style={styles.cardNoPad}>
                <Pressable
                    accessibilityRole="button"
                    style={({ hovered, pressed }: any) => [
                        styles.nearestHeader,
                        hovered && styles.rowHover,
                        pressed && styles.pressed,
                    ]}
                    onPress={() =>
                        router.push({
                            pathname: '/stop-details',
                            params: { id: displayedNearest.id, name: displayedNearest.name },
                        })
                    }
                >
                    <Ionicons name="location" size={18} color="#6D28D9" />
                    <View style={styles.nearestCopy}>
                        <Text
                            style={[
                                styles.nearestName,
                                {
                                    fontFamily: fontForText(
                                        stopPrimaryName(
                                            displayedNearest.name,
                                            displayedNearest.nameKn
                                        ),
                                        'semibold'
                                    ),
                                },
                            ]}
                            numberOfLines={1}
                        >
                            {stopPrimaryName(displayedNearest.name, displayedNearest.nameKn)}
                        </Text>
                        <Text style={styles.metaText}>
                            {displayedNearest.distanceMeters > 0
                                ? `${formatShortDistance(displayedNearest.distanceMeters)} · ~${estimateWalkMinutes(displayedNearest.distanceMeters)} min walk`
                                : 'Nearby stop'}
                            {displayedNearest.fromCache ? ' · saved' : ''}
                        </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#4B5563" />
                </Pressable>

                {displayedNearest.buses.map((bus, idx) => {
                    const isSelected =
                        selectableForMap &&
                        selectedMapRoute?.toUpperCase() === bus.routeId.toUpperCase();
                    return (
                        <Pressable
                            key={`${bus.routeId}-${idx}`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSelected }}
                            style={({ hovered, pressed }: any) => [
                                styles.busRow,
                                idx > 0 && styles.rowDivider,
                                isSelected && styles.busRowSelected,
                                hovered && !isSelected && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => {
                                if (selectableForMap && Platform.OS === 'web') {
                                    if (isSelected) {
                                        clearMapRoute();
                                    } else {
                                        void highlightRouteOnMap(bus.routeId);
                                    }
                                } else {
                                    router.push({
                                        pathname: '/live-track',
                                        params: { routeId: bus.routeId },
                                    });
                                }
                            }}
                        >
                            <View style={styles.busLead}>
                                <View
                                    style={[
                                        styles.busDot,
                                        { backgroundColor: getIconTintForService(bus.serviceType) },
                                    ]}
                                />
                                <Text style={styles.busCode}>{bus.routeId}</Text>
                            </View>
                            <Text style={styles.busDest} numberOfLines={1}>
                                {bus.destination}
                            </Text>
                            <Text style={styles.busEta}>
                                {typeof bus.etaMinutes === 'number'
                                    ? displayedNearest.fromCache
                                        ? `~${bus.etaMinutes}m`
                                        : bus.etaMinutes <= 0
                                          ? 'Now'
                                          : `${bus.etaMinutes} min`
                                    : bus.scheduledTime
                                      ? `${bus.scheduledTime} scheduled`
                                      : 'No times available'}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
        );
    };

    const renderShareActiveTrip = () => {
        if (!saved.activeTrip) return null;
        return (
            <View style={styles.shareRow}>
                <Pressable
                    accessibilityRole="button"
                    style={({ hovered, pressed }: any) => [
                        styles.shareNeutralBtn,
                        hovered && styles.rowHover,
                        pressed && styles.pressed,
                    ]}
                    onPress={handleShareTrip}
                >
                    <Ionicons name="paper-plane-outline" size={18} color="#6D28D9" />
                    <Text style={styles.shareText}>
                        {shareFeedback || `${t('shareTrip')} (${saved.activeTrip.routeId})`}
                    </Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="End trip"
                    style={({ hovered, pressed }: any) => [
                        styles.endTripBtn,
                        hovered && styles.rowHover,
                        pressed && styles.pressed,
                    ]}
                    onPress={() => void handleEndTrip()}
                >
                    <Text style={styles.endTripText}>End</Text>
                </Pressable>
            </View>
        );
    };

    // ===== LAPTOP LAYOUT (900px and up) — left rail, content column, map =====
    if (isLaptop) {
        return (
            <View style={styles.laptopRoot}>
                <ScrollView
                    style={[styles.laptopLeftScroll, { width: laptopLeftWidth }]}
                    contentContainerStyle={[
                        styles.laptopLeftContent,
                        { paddingHorizontal: laptopLeftWidth >= 450 ? 24 : 20 },
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {renderWordmarkAndGreeting()}
                    {renderSearchBlock(true)}
                    {renderMainCard()}
                    {renderNearestStop(true)}
                    {renderShareActiveTrip()}
                    <View style={styles.creditSpacer}>{renderCredit()}</View>
                </ScrollView>

                {/* Right pane: live map with user dot, stop pin, walking path */}
                <View style={styles.laptopMapPane}>
                    {Platform.OS === 'web' ? (
                        <WebTransitMap
                            ref={mapRef}
                            initialCenter={CENTRAL_BENGALURU}
                            initialZoom={12.5}
                            attributionBottom={12}
                            fitPadding={HOME_MAP_PADDING}
                            onEvent={handleMapEvent}
                        />
                    ) : (
                        <View style={styles.mapFallback}>
                            <Ionicons name="map-outline" size={28} color="#4B5563" />
                            <Text style={styles.metaText}>Open Maps tab for live map view</Text>
                        </View>
                    )}

                    {/* Minimal zoom / clear controls (no floating stop name pill) */}
                    <View style={styles.mapControls}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Zoom in"
                            style={({ hovered, pressed }: any) => [
                                styles.mapControlBtn,
                                hovered && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => mapRef.current?.sendCommand({ type: 'zoomIn' })}
                        >
                            <Ionicons name="add" size={20} color="#1F2937" />
                        </Pressable>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Zoom out"
                            style={({ hovered, pressed }: any) => [
                                styles.mapControlBtn,
                                hovered && styles.rowHover,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => mapRef.current?.sendCommand({ type: 'zoomOut' })}
                        >
                            <Ionicons name="remove" size={20} color="#1F2937" />
                        </Pressable>
                        {selectedMapRoute && (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Clear highlighted route"
                                style={({ hovered, pressed }: any) => [
                                    styles.mapControlBtn,
                                    hovered && styles.rowHover,
                                    pressed && styles.pressed,
                                ]}
                                onPress={clearMapRoute}
                            >
                                {mapRouteLoading ? (
                                    <ActivityIndicator size="small" color="#1F2937" />
                                ) : (
                                    <Ionicons name="close" size={18} color="#1F2937" />
                                )}
                            </Pressable>
                        )}
                    </View>
                </View>

                <RoutineSetupModal
                    visible={modalVisible}
                    initialLabel={modalLabel}
                    existing={saved.routines}
                    onClose={() => setModalVisible(false)}
                    onSaved={handleRoutineSaved}
                />
            </View>
        );
    }

    // ===== PHONE LAYOUT (below 900px) — OpenBMTC, greeting, Where to?, Set Home, nearest stop, credit =====
    return (
        <View style={styles.phoneRoot}>
            <SafeAreaView edges={['top'] as Edge[]} style={styles.flex1}>
                <ScrollView
                    style={styles.flex1}
                    contentContainerStyle={[
                        styles.phoneScrollContent,
                        {
                            paddingHorizontal: isSmallPhone ? 14 : 18,
                            paddingBottom: bottomPad,
                        },
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {renderWordmarkAndGreeting()}
                    {renderSearchBlock(false)}
                    {renderMainCard()}
                    {renderNearestStop(false)}
                    {renderShareActiveTrip()}
                    <View style={styles.creditSpacer}>{renderCredit()}</View>
                </ScrollView>
            </SafeAreaView>

            <RoutineSetupModal
                visible={modalVisible}
                initialLabel={modalLabel}
                existing={saved.routines}
                onClose={() => setModalVisible(false)}
                onSaved={handleRoutineSaved}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    flex1: { flex: 1 },
    phoneRoot: {
        flex: 1,
        backgroundColor: '#F7F4EF',
    },
    phoneScrollContent: {
        paddingTop: 18,
        gap: 14,
        flexGrow: 1,
    },

    // Laptop split layout (left rail, content column, map)
    laptopRoot: {
        flex: 1,
        flexDirection: 'row',
        backgroundColor: '#F7F4EF',
        overflow: 'hidden',
        ...(Platform.OS === 'web' ? ({ height: '100vh' } as any) : null),
    },
    laptopLeftScroll: {
        flexGrow: 0,
        flexShrink: 0,
        backgroundColor: '#F7F4EF',
        borderRightWidth: 2,
        borderRightColor: '#2D3748',
    },
    laptopLeftContent: {
        flexGrow: 1,
        paddingTop: 22,
        paddingBottom: 18,
        gap: 14,
    },
    brandBlock: {
        gap: 2,
    },
    wordmarkPhone: {
        fontSize: 30,
        lineHeight: 35,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
        letterSpacing: -0.7,
    },
    wordmarkLaptop: {
        fontSize: 28,
        lineHeight: 33,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
        letterSpacing: -0.7,
    },
    creditSpacer: {
        marginTop: 'auto',
        paddingTop: 12,
    },
    creditLine: {
        fontSize: 12,
        lineHeight: 16,
        fontFamily: 'Poppins_500Medium',
        color: '#4B5563',
    },
    laptopMapPane: {
        flex: 1,
        position: 'relative',
        backgroundColor: '#F7F4EF',
        overflow: 'hidden',
    },
    mapFallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    mapControls: {
        position: 'absolute',
        top: 16,
        right: 16,
        gap: 8,
    },
    mapControlBtn: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        alignItems: 'center',
        justifyContent: 'center',
    },

    // Greeting
    greetingPhone: {
        fontSize: 17,
        fontFamily: 'Poppins_500Medium',
        color: '#4B5563',
        letterSpacing: -0.2,
    },
    greetingLaptop: {
        fontSize: 16,
        fontFamily: 'Poppins_500Medium',
        color: '#4B5563',
        letterSpacing: -0.2,
    },

    // Cards (neutral — color ONLY on primary button, icons, active nav item)
    card: {
        backgroundColor: '#FAF8F5',
        borderRadius: 20,
        borderWidth: 2,
        borderColor: '#2D3748',
        padding: 16,
        gap: 12,
    },
    cardNoPad: {
        backgroundColor: '#FAF8F5',
        borderRadius: 20,
        borderWidth: 2,
        borderColor: '#2D3748',
        overflow: 'hidden',
    },
    newUserTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    cardTitle: {
        fontSize: 19,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    cardCopy: {
        fontSize: 14,
        fontFamily: 'Poppins_400Regular',
        color: '#374151',
        lineHeight: 20,
    },

    // Hero returning state
    inlineNoticeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingBottom: 6,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E0D8',
    },
    inlineNoticeText: {
        flex: 1,
        fontSize: 12.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    heroHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    heroRouteIdentity: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
    },
    routeCode: {
        fontSize: 15,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    destText: {
        flex: 1,
        minWidth: 0,
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#4B5563',
    },
    inlineTextTap: {
        minHeight: 44,
        minWidth: 44,
        alignItems: 'flex-end',
        justifyContent: 'center',
        paddingHorizontal: 4,
    },
    inlineLinkText: {
        fontSize: 13.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
        textDecorationLine: 'underline',
    },
    metricRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
    },
    etaBig: {
        fontSize: 34,
        lineHeight: 38,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
        letterSpacing: -0.8,
    },
    leaveBlock: {
        alignItems: 'flex-end',
        flexShrink: 1,
    },
    leaveText: {
        fontSize: 14.5,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    metaText: {
        fontSize: 12.5,
        fontFamily: 'Poppins_500Medium',
        color: '#4B5563',
    },
    heroLoadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 8,
    },
    noLiveBlock: {
        gap: 2,
    },
    noLiveTitle: {
        fontSize: 18,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },

    // Single primary button per screen
    primaryBtn: {
        minHeight: 48,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 16,
    },
    primaryMint: {
        backgroundColor: '#A8E5BC',
    },
    primaryMintHover: {
        backgroundColor: '#95DCB0',
    },
    primaryCoral: {
        backgroundColor: '#FFA89A',
    },
    primaryCoralHover: {
        backgroundColor: '#F59485',
    },
    primaryBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },

    // Search block
    searchBlock: {
        gap: 10,
    },
    searchBlockRelative: {
        position: 'relative',
        zIndex: 20,
    },
    searchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 50,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        paddingHorizontal: 14,
        overflow: 'hidden',
    },
    searchBarFocused: {
        backgroundColor: '#FFFFFF',
        shadowColor: '#2D3748',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.25,
        shadowRadius: 0,
        ...(Platform.OS === 'web' ? ({ boxShadow: '0 0 0 2px #2D3748' } as any) : null),
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        fontSize: 15,
        color: '#1F2937',
        paddingVertical: 10,
    },
    clearBtn: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: -8,
        flexShrink: 0,
    },
    autocompleteList: {
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        overflow: 'hidden',
    },
    autocompleteFloating: {
        position: 'absolute',
        top: 56,
        left: 0,
        right: 0,
        zIndex: 30,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 12,
        elevation: 6,
    },
    autocompleteRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 46,
        paddingHorizontal: 14,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E0D8',
    },
    autocompleteText: {
        flex: 1,
        minWidth: 0,
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#1F2937',
    },
    chipsRow: {
        flexDirection: 'row',
        gap: 10,
    },
    shortcutChip: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    shortcutText: {
        fontSize: 14,
        color: '#1F2937',
    },

    // Nearest stop
    nearestHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 54,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E0D8',
    },
    nearestCopy: {
        flex: 1,
        minWidth: 0,
    },
    nearestName: {
        fontSize: 14.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    busRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 48,
        paddingHorizontal: 14,
        paddingVertical: 8,
    },
    rowDivider: {
        borderTopWidth: 1,
        borderTopColor: '#E5E0D8',
    },
    busRowSelected: {
        backgroundColor: '#EFECE6',
        borderLeftWidth: 4,
        borderLeftColor: '#2D3748',
        paddingLeft: 10,
    },
    busLead: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        minWidth: 74,
        flexShrink: 0,
    },
    busDot: {
        width: 9,
        height: 9,
        borderRadius: 5,
        borderWidth: 1,
        borderColor: '#2D3748',
    },
    busCode: {
        fontSize: 13.5,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    busDest: {
        flex: 1,
        minWidth: 0,
        fontSize: 13,
        fontFamily: 'Poppins_400Regular',
        color: '#374151',
    },
    busEta: {
        fontSize: 12.5,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
        textAlign: 'right',
        flexShrink: 0,
    },

    // Active-trip share row
    shareRow: {
        flexDirection: 'row',
        gap: 8,
    },
    shareNeutralBtn: {
        flex: 1,
        minHeight: 48,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 14,
    },
    shareText: {
        fontSize: 14,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    endTripBtn: {
        minHeight: 48,
        minWidth: 64,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 12,
    },
    endTripText: {
        fontSize: 14,
        fontFamily: 'Poppins_600SemiBold',
        color: '#4B5563',
    },

    rowHover: {
        backgroundColor: '#EFECE6',
    },
    pressed: {
        opacity: 0.85,
    },
});
