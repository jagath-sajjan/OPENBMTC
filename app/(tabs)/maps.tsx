import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { buildTransitMapHtml } from '../../components/TransitMapHtml';
import { WebTransitMap, type WebTransitMapHandle } from '../../components/WebTransitMap';
import RouteDetailsModal from '../../components/RouteDetailsModal';
import {
    getAllStops,
    getLiveEtaAPI,
    getLiveVehiclesAPI,
    getRouteMapFeaturesAPI,
    getRouteStopFeaturesAPI,
    getStopByName,
    searchAll,
} from '../../utils/api';
import type { LiveEta, LiveVehicle, Route, Stop } from '../../types/database';
import { useLanguage, fontForText } from '../../utils/preferences';

let WebView: any = null;
if (Platform.OS !== 'web') {
    WebView = require('react-native-webview').WebView;
}

const CHANNEL = 'openbmtc-map';
const QUICK_ROUTES = ['KIA-8', 'KIA-7A', '500-D', 'V-335E'];

type DirectionFilter = 'BOTH' | 'UP' | 'DOWN';

type SelectedStopInfo = {
    name: string;
    name_kn?: string | null;
    stop_id?: string | null;
    stop_ids?: string[];
    route_count?: number;
    route_list?: string[];
    lat: number;
    lng: number;
};

export default function MapsScreen() {
    const insets = useSafeAreaInsets();
    const tabBarHeight = useBottomTabBarHeight();
    const router = useRouter();
    const params = useLocalSearchParams<{ routeId?: string }>();
    const deepLinkRoute = typeof params.routeId === 'string' ? params.routeId.trim() : '';
    const { stopPrimaryName, stopSecondaryName } = useLanguage();
    const webViewRef = useRef<any>(null);
    const webMapRef = useRef<WebTransitMapHandle | null>(null);

    const mapHtml = useMemo(() => buildTransitMapHtml([77.5714, 12.9775]), []);

    const [mapReady, setMapReady] = useState(false);

    // Search
    const [query, setQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const [searching, setSearching] = useState(false);
    const [routeResults, setRouteResults] = useState<Route[]>([]);
    const [stopResults, setStopResults] = useState<Stop[]>([]);
    const searchReqIdRef = useRef(0);

    // Route state
    const [activeRoute, setActiveRoute] = useState<string | null>(null);
    const [routeLoading, setRouteLoading] = useState(false);
    const [liveLoading, setLiveLoading] = useState(false);
    const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('BOTH');
    const [liveVehicles, setLiveVehicles] = useState<LiveVehicle[]>([]);
    const [routeInfo, setRouteInfo] = useState<{ first: string; last: string; service: string } | null>(null);
    const [hasUpDown, setHasUpDown] = useState(false);

    // Stop state
    const [selectedStop, setSelectedStop] = useState<SelectedStopInfo | null>(null);
    const [loadingStopCard, setLoadingStopCard] = useState(false);
    const [stopEtas, setStopEtas] = useState<Record<string, LiveEta>>({});

    // Modal state
    const [modalVisible, setModalVisible] = useState(false);
    const [modalHighlightStop, setModalHighlightStop] = useState<string | undefined>(undefined);

    const [locating, setLocating] = useState(false);
    const allStopsLoadedRef = useRef(false);
    const routeReqIdRef = useRef(0);

    const sendCommand = useCallback((cmd: Record<string, unknown>) => {
        if (Platform.OS === 'web') {
            webMapRef.current?.sendCommand(cmd);
        } else {
            const msg = JSON.stringify({ channel: CHANNEL, ...cmd });
            webViewRef.current?.postMessage(msg);
        }
    }, []);

    // Load all 5,292 aggregated stops once (cached in AsyncStorage 24h) so pan & zoom never flicker
    useEffect(() => {
        if (!mapReady || allStopsLoadedRef.current) return;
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
                sendCommand({
                    type: 'setStops',
                    data: { type: 'FeatureCollection', features },
                });
            })
            .catch(() => {
                // Retry on next map ready if transient network failure
            });

        return () => {
            cancelled = true;
        };
    }, [mapReady, sendCommand]);

    const openStopByName = useCallback(
        async (stopName: string, lat?: number | null, lng?: number | null, seedKn?: string | null) => {
            setSearchFocused(false);
            setRouteResults([]);
            setStopResults([]);
            setStopEtas({});
            setLoadingStopCard(true);
            setSelectedStop({
                name: stopName,
                name_kn: seedKn ?? null,
                lat: lat ?? 12.9775,
                lng: lng ?? 77.5714,
            });
            if (typeof lat === 'number' && typeof lng === 'number') {
                sendCommand({ type: 'setSelectedStop', stop: { lat, lng }, fly: true });
            }

            try {
                const full = await getStopByName(stopName);
                if (!full) {
                    setLoadingStopCard(false);
                    return;
                }
                const coords = full.geometry?.coordinates as number[] | undefined;
                const stopLng = coords ? coords[0] : lng ?? 77.5714;
                const stopLat = coords ? coords[1] : lat ?? 12.9775;
                const stopIds = full.stop_ids || (full.chalo_stop_id ? [full.chalo_stop_id] : []);
                const primaryStopId = full.chalo_stop_id || stopIds[0] || null;

                setSelectedStop({
                    name: full.name,
                    name_kn: full.name_kn ?? seedKn ?? null,
                    stop_id: primaryStopId,
                    stop_ids: stopIds,
                    route_count: full.route_count,
                    route_list: full.route_list || [],
                    lat: stopLat,
                    lng: stopLng,
                });
                sendCommand({
                    type: 'setSelectedStop',
                    stop: { lat: stopLat, lng: stopLng },
                    fly: true,
                });

                // Fetch live ETAs for top 4 routes serving this stop
                if (primaryStopId && full.route_list?.length) {
                    const top = full.route_list.slice(0, 4);
                    const results = await Promise.all(
                        top.map(async (r) => {
                            try {
                                const res = await getLiveEtaAPI(primaryStopId, r);
                                return res.arrivals?.[0] ? ([r, res.arrivals[0]] as const) : null;
                            } catch {
                                return null;
                            }
                        })
                    );
                    const etaMap: Record<string, LiveEta> = {};
                    results.forEach((entry) => {
                        if (entry) etaMap[entry[0]] = entry[1];
                    });
                    setStopEtas(etaMap);
                }
            } catch {
                // Keep partial card visible
            } finally {
                setLoadingStopCard(false);
            }
        },
        [sendCommand]
    );

    const loadRouteOnMap = useCallback(
        async (routeId: string) => {
            const clean = routeId.trim().toUpperCase();
            if (!clean) return;
            const reqId = ++routeReqIdRef.current;

            setSearchFocused(false);
            setRouteResults([]);
            setStopResults([]);
            setSelectedStop(null);
            setQuery(clean);
            setActiveRoute(clean);
            setDirectionFilter('BOTH');
            setLiveVehicles([]);
            setRouteLoading(true);
            setLiveLoading(true);
            sendCommand({ type: 'setSelectedStop', stop: null });
            sendCommand({ type: 'setLiveBuses', buses: [] });

            // Fetch live buses independently so route lines draw immediately
            const livePromise = getLiveVehiclesAPI(clean)
                .then((res) => res.vehicles || [])
                .catch(() => [] as LiveVehicle[]);

            try {
                const [features, exactStops] = await Promise.all([
                    getRouteMapFeaturesAPI(clean),
                    getRouteStopFeaturesAPI(clean).catch(() => [] as any[]),
                ]);

                if (features.length === 0) {
                    setRouteInfo(null);
                    setHasUpDown(false);
                    return;
                }

                // Deduplicate to primary UP + DOWN variants for clean map lines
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
                setHasUpDown(Boolean(downFeature));
                setRouteInfo({
                    first: upFeature?.properties?.first_stop || '',
                    last: upFeature?.properties?.last_stop || '',
                    service: upFeature?.properties?.service_type || 'Ordinary',
                });

                // Only keep exact stops belonging to the displayed UP/DOWN directions (no stray variant stops)
                const allowedStopIds = new Set<string>();
                [upFeature, downFeature].forEach((feat: any) => {
                    (feat?.properties?.stop_ids || []).forEach((sid: string) => allowedStopIds.add(sid));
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

                sendCommand({
                    type: 'setRoute',
                    upFeatures,
                    downFeatures,
                    stopFeatures,
                    direction: 'BOTH',
                    fit: true,
                });
            } catch (err) {
                console.error('Failed to load route on map:', err);
            } finally {
                setRouteLoading(false);
            }

            const vehicles = await livePromise;
            if (reqId !== routeReqIdRef.current) return;
            setLiveVehicles(vehicles);
            setLiveLoading(false);
            sendCommand({ type: 'setLiveBuses', buses: vehicles });
        },
        [sendCommand]
    );

    const clearSelection = useCallback(() => {
        setActiveRoute(null);
        setRouteInfo(null);
        setHasUpDown(false);
        setLiveVehicles([]);
        setSelectedStop(null);
        setStopEtas({});
        setQuery('');
        setDirectionFilter('BOTH');
        sendCommand({ type: 'setSelectedStop', stop: null });
        sendCommand({ type: 'clearRoute' });
    }, [sendCommand]);

    const handleDirectionChange = (next: DirectionFilter) => {
        setDirectionFilter(next);
        sendCommand({ type: 'setDirection', direction: next });
        const filtered =
            next === 'BOTH'
                ? liveVehicles
                : liveVehicles.filter((v) => !v.direction || v.direction === next);
        sendCommand({ type: 'setLiveBuses', buses: filtered });
    };

    const centerOnUser = useCallback(async () => {
        setLocating(true);
        try {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') return;
            const pos = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
            });
            sendCommand({
                type: 'setUserLocation',
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                fly: true,
            });
        } catch {
            // Silently ignore if location unavailable
        } finally {
            setLocating(false);
        }
    }, [sendCommand]);

    // Auto-refresh live buses every 10s while a route is active
    useEffect(() => {
        if (!activeRoute || !mapReady) return;
        let cancelled = false;
        const interval = setInterval(async () => {
            try {
                const res = await getLiveVehiclesAPI(activeRoute);
                if (cancelled) return;
                const vehicles = res.vehicles || [];
                setLiveVehicles(vehicles);
                const filtered =
                    directionFilter === 'BOTH'
                        ? vehicles
                        : vehicles.filter((v) => !v.direction || v.direction === directionFilter);
                sendCommand({ type: 'setLiveBuses', buses: filtered });
            } catch {
                // Keep previous markers on transient failure
            }
        }, 10000);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [activeRoute, mapReady, directionFilter, sendCommand]);

    // Unified search autocomplete
    useEffect(() => {
        const trimmed = query.trim();
        if (!searchFocused || trimmed.length < 1) {
            setRouteResults([]);
            setStopResults([]);
            setSearching(false);
            return;
        }

        const reqId = ++searchReqIdRef.current;
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const res = await searchAll(trimmed, 5);
                if (reqId !== searchReqIdRef.current) return;
                setRouteResults(res.routes);
                setStopResults(res.stops);
            } catch {
                if (reqId !== searchReqIdRef.current) return;
                setRouteResults([]);
                setStopResults([]);
            } finally {
                if (reqId === searchReqIdRef.current) setSearching(false);
            }
        }, 250);

        return () => clearTimeout(timer);
    }, [query, searchFocused]);

    // Receive events from MapLibre map
    const handleMapEvent = useCallback(
        (data: Record<string, any>) => {
            if (!data || !data.type) return;

            if (data.type === 'ready') {
                setMapReady(true);
            } else if (data.type === 'stopClick' && data.stop?.name) {
                void openStopByName(
                    data.stop.name,
                    Number(data.stop.lat),
                    Number(data.stop.lng),
                    data.stop.name_kn
                );
            } else if (data.type === 'busClick' && data.vehicle) {
                setModalHighlightStop(data.vehicle.next_stop_name || undefined);
                setModalVisible(true);
            } else if (data.type === 'mapClick') {
                setSearchFocused(false);
            }
        },
        [openStopByName]
    );

    const handleMapPayload = useCallback(
        (raw: string) => {
            try {
                const data = JSON.parse(raw);
                if (!data || data.channel !== CHANNEL) return;
                handleMapEvent(data);
            } catch {
                // Ignore unrelated messages
            }
        },
        [handleMapEvent]
    );

    useEffect(() => {
        const timer = setTimeout(() => {
            setMapReady(true);
        }, 4000);
        return () => clearTimeout(timer);
    }, []);

    // Deep link support: /maps?routeId=KIA-8
    const deepLinkHandledRef = useRef<string | null>(null);
    useEffect(() => {
        if (!mapReady || !deepLinkRoute) return;
        const upper = deepLinkRoute.toUpperCase();
        if (deepLinkHandledRef.current === upper) return;
        deepLinkHandledRef.current = upper;
        void loadRouteOnMap(upper);
    }, [mapReady, deepLinkRoute, loadRouteOnMap]);

    const showSuggestions = searchFocused && (searching || routeResults.length > 0 || stopResults.length > 0);
    const hasBottomCard = Boolean(activeRoute || selectedStop);

    return (
        <View style={styles.container}>
            {/* Full-bleed MapLibre GL vector map (OpenFreeMap Liberty + Carto fallback) */}
            <View style={StyleSheet.absoluteFillObject}>
                {Platform.OS === 'web' ? (
                    <WebTransitMap
                        ref={webMapRef}
                        initialCenter={[77.5714, 12.9775]}
                        onEvent={handleMapEvent}
                    />
                ) : (
                    WebView && (
                        <WebView
                            ref={webViewRef}
                            source={{ html: mapHtml, baseUrl: 'https://tiles.openfreemap.org' }}
                            originWhitelist={['*']}
                            javaScriptEnabled
                            domStorageEnabled
                            onMessage={(e: any) => handleMapPayload(e.nativeEvent.data)}
                            style={styles.nativeWebView}
                        />
                    )
                )}
            </View>

            {/* Loading overlay before tiles initialize */}
            {!mapReady && (
                <View pointerEvents="none" style={styles.loadingOverlay}>
                    <View style={styles.loadingCard}>
                        <ActivityIndicator size="small" color="#2D3748" />
                        <Text style={styles.loadingText}>Loading map…</Text>
                    </View>
                </View>
            )}

            {/* Floating top search & quick chips */}
            <View
                pointerEvents="box-none"
                style={[styles.topOverlay, { top: Math.max(insets.top, 12) }]}
            >
                <View style={styles.searchWrapper}>
                    <Ionicons name="search" size={18} color="#6B7280" style={styles.searchIcon} />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search route or stop…"
                        placeholderTextColor="#9CA3AF"
                        value={query}
                        onFocus={() => setSearchFocused(true)}
                        onChangeText={(t) => {
                            setQuery(t);
                            setSearchFocused(true);
                        }}
                        onSubmitEditing={() => {
                            if (routeResults.length > 0) {
                                void loadRouteOnMap(routeResults[0].name);
                            } else if (stopResults.length > 0) {
                                const s = stopResults[0];
                                const coords = s.geometry?.coordinates as number[] | undefined;
                                void openStopByName(s.name, coords?.[1], coords?.[0], s.name_kn);
                            } else if (query.trim()) {
                                void loadRouteOnMap(query.trim());
                            }
                        }}
                        autoCapitalize="none"
                        autoCorrect={false}
                    />
                    {(query.length > 0 || activeRoute) && (
                        <Pressable
                            style={styles.clearBtn}
                            onPress={() => {
                                if (activeRoute || selectedStop) {
                                    clearSelection();
                                } else {
                                    setQuery('');
                                    setRouteResults([]);
                                    setStopResults([]);
                                }
                            }}
                        >
                            <Ionicons name="close-circle" size={20} color="#9CA3AF" />
                        </Pressable>
                    )}
                </View>

                {showSuggestions ? (
                    <View style={styles.dropdownCard}>
                        {searching && routeResults.length === 0 && stopResults.length === 0 && (
                            <View style={styles.dropdownLoading}>
                                <ActivityIndicator size="small" color="#2D3748" />
                                <Text style={styles.dropdownMeta}>Searching…</Text>
                            </View>
                        )}
                        {routeResults.length > 0 && (
                            <>
                                <Text style={styles.dropdownSectionLabel}>Routes</Text>
                                {routeResults.map((r, i) => (
                                    <Pressable
                                        key={`r-${r.name}-${i}`}
                                        style={({ pressed }) => [
                                            styles.dropdownRow,
                                            pressed && styles.pressedRow,
                                        ]}
                                        onPress={() => void loadRouteOnMap(r.name)}
                                    >
                                        <View style={[styles.dropdownBadge, { backgroundColor: '#FFA776' }]}>
                                            <Ionicons name="bus" size={13} color="#1F2937" />
                                        </View>
                                        <View style={styles.dropdownCopy}>
                                            <Text style={styles.dropdownTitle}>{r.name}</Text>
                                            <Text style={styles.dropdownMeta} numberOfLines={1}>
                                                {r.full_name}
                                            </Text>
                                        </View>
                                    </Pressable>
                                ))}
                            </>
                        )}
                        {stopResults.length > 0 && (
                            <>
                                <Text style={styles.dropdownSectionLabel}>Stops</Text>
                                {stopResults.map((s, i) => {
                                    const coords = s.geometry?.coordinates as number[] | undefined;
                                    return (
                                        <Pressable
                                            key={`s-${s._id || s.name}-${i}`}
                                            style={({ pressed }) => [
                                                styles.dropdownRow,
                                                pressed && styles.pressedRow,
                                            ]}
                                            onPress={() =>
                                                void openStopByName(s.name, coords?.[1], coords?.[0], s.name_kn)
                                            }
                                        >
                                            <View style={[styles.dropdownBadge, { backgroundColor: '#A8E5BC' }]}>
                                                <Ionicons name="location" size={13} color="#1F2937" />
                                            </View>
                                            <View style={styles.dropdownCopy}>
                                                <Text style={styles.dropdownTitle} numberOfLines={1}>
                                                    {s.name}
                                                </Text>
                                                <Text style={styles.dropdownMeta} numberOfLines={1}>
                                                    {s.route_count} route{s.route_count !== 1 ? 's' : ''}
                                                    {s.name_kn ? ` • ${s.name_kn}` : ''}
                                                </Text>
                                            </View>
                                        </Pressable>
                                    );
                                })}
                            </>
                        )}
                    </View>
                ) : (
                    !activeRoute && (
                        <View style={styles.quickChipsRow}>
                            {QUICK_ROUTES.map((r) => (
                                <Pressable
                                    key={r}
                                    style={({ pressed }) => [
                                        styles.quickChip,
                                        pressed && styles.pressedOpacity,
                                    ]}
                                    onPress={() => void loadRouteOnMap(r)}
                                >
                                    <Text style={styles.quickChipText}>{r}</Text>
                                </Pressable>
                            ))}
                        </View>
                    )
                )}
            </View>

            {/* Right-side floating controls */}
            <View
                pointerEvents="box-none"
                style={[
                    styles.controlsCol,
                    { bottom: tabBarHeight + (hasBottomCard ? 168 : 24) },
                ]}
            >
                <Pressable
                    style={({ pressed }) => [styles.controlBtn, pressed && styles.pressedOpacity]}
                    onPress={() => sendCommand({ type: 'zoomIn' })}
                    accessibilityLabel="Zoom in"
                >
                    <Ionicons name="add" size={20} color="#1F2937" />
                </Pressable>
                <Pressable
                    style={({ pressed }) => [styles.controlBtn, pressed && styles.pressedOpacity]}
                    onPress={() => sendCommand({ type: 'zoomOut' })}
                    accessibilityLabel="Zoom out"
                >
                    <Ionicons name="remove" size={20} color="#1F2937" />
                </Pressable>
                <Pressable
                    style={({ pressed }) => [styles.controlBtn, pressed && styles.pressedOpacity]}
                    onPress={() => void centerOnUser()}
                    accessibilityLabel="My location"
                >
                    {locating ? (
                        <ActivityIndicator size="small" color="#2D3748" />
                    ) : (
                        <Ionicons name="locate" size={18} color="#1F2937" />
                    )}
                </Pressable>
                {hasBottomCard && (
                    <Pressable
                        style={({ pressed }) => [styles.controlBtn, pressed && styles.pressedOpacity]}
                        onPress={clearSelection}
                        accessibilityLabel="Clear selection"
                    >
                        <Ionicons name="close" size={20} color="#1F2937" />
                    </Pressable>
                )}
            </View>

            {/* Bottom Sheet Card — Route Mode */}
            {activeRoute && (
                <View style={[styles.bottomCard, { bottom: tabBarHeight + 12 }]}>
                    <View style={styles.bottomCardTop}>
                        <View style={styles.routeBadge}>
                            <Text style={styles.routeBadgeText}>{activeRoute}</Text>
                        </View>
                        <View style={styles.livePill}>
                            <View
                                style={[
                                    styles.liveDot,
                                    { backgroundColor: liveVehicles.length > 0 ? '#10B981' : '#9CA3AF' },
                                ]}
                            />
                            <Text style={styles.livePillText}>
                                {routeLoading || liveLoading ? 'Checking…' : `${liveVehicles.length} live`}
                            </Text>
                        </View>
                        <Pressable
                            style={({ pressed }) => [styles.stopsBtn, pressed && styles.pressedOpacity]}
                            onPress={() => {
                                setModalHighlightStop(undefined);
                                setModalVisible(true);
                            }}
                        >
                            <Ionicons name="git-branch-outline" size={14} color="#FAF8F5" />
                            <Text style={styles.stopsBtnText}>Stops</Text>
                        </Pressable>
                    </View>

                    {routeInfo && (
                        <Text style={styles.bottomRouteSub} numberOfLines={1}>
                            {routeInfo.first} ⇄ {routeInfo.last}
                            {routeInfo.service ? ` • ${routeInfo.service}` : ''}
                        </Text>
                    )}

                    {hasUpDown && (
                        <View style={styles.dirRow}>
                            {(['BOTH', 'UP', 'DOWN'] as DirectionFilter[]).map((dir) => {
                                const active = directionFilter === dir;
                                return (
                                    <Pressable
                                        key={dir}
                                        style={[
                                            styles.dirChip,
                                            active &&
                                                (dir === 'DOWN'
                                                    ? styles.dirChipDown
                                                    : styles.dirChipActive),
                                        ]}
                                        onPress={() => handleDirectionChange(dir)}
                                    >
                                        <Text
                                            style={[
                                                styles.dirChipText,
                                                active && styles.dirChipTextActive,
                                            ]}
                                        >
                                            {dir === 'BOTH' ? 'Both' : dir === 'UP' ? 'UP ↑' : 'DOWN ↓'}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>
                    )}
                </View>
            )}

            {/* Bottom Sheet Card — Stop Mode */}
            {!activeRoute && selectedStop && (
                <View style={[styles.bottomCard, { bottom: tabBarHeight + 12 }]}>
                    <View style={styles.stopHeaderRow}>
                        <View style={styles.stopHeaderCopy}>
                            <Text style={[styles.stopTitle, { fontFamily: fontForText(stopPrimaryName(selectedStop.name, selectedStop.name_kn), 'bold') }]} numberOfLines={1}>
                                {stopPrimaryName(selectedStop.name, selectedStop.name_kn)}
                            </Text>
                            <Text style={[styles.bottomRouteSub, { fontFamily: fontForText(stopSecondaryName(selectedStop.name, selectedStop.name_kn), 'regular') }]} numberOfLines={1}>
                                {stopSecondaryName(selectedStop.name, selectedStop.name_kn)
                                    ? `${stopSecondaryName(selectedStop.name, selectedStop.name_kn)} • `
                                    : ''}
                                {selectedStop.route_count ?? selectedStop.route_list?.length ?? 0} routes
                            </Text>
                        </View>
                        <Pressable
                            style={({ pressed }) => [styles.stopsBtn, pressed && styles.pressedOpacity]}
                            onPress={() =>
                                router.push({
                                    pathname: '/stop-details',
                                    params: {
                                        id: selectedStop.stop_id || selectedStop.name,
                                        name: selectedStop.name,
                                    },
                                })
                            }
                        >
                            <Text style={styles.stopsBtnText}>Routes</Text>
                            <Ionicons name="chevron-forward" size={14} color="#FAF8F5" />
                        </Pressable>
                    </View>

                    {loadingStopCard ? (
                        <View style={styles.stopLoadingRow}>
                            <ActivityIndicator size="small" color="#2D3748" />
                            <Text style={styles.bottomRouteSub}>Loading routes &amp; ETAs…</Text>
                        </View>
                    ) : (
                        selectedStop.route_list &&
                        selectedStop.route_list.length > 0 && (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.stopRoutesRow}
                            >
                                {selectedStop.route_list.slice(0, 12).map((r) => {
                                    const eta = stopEtas[r];
                                    return (
                                        <Pressable
                                            key={r}
                                            style={({ pressed }) => [
                                                styles.stopRouteChip,
                                                eta && styles.stopRouteChipLive,
                                                pressed && styles.pressedOpacity,
                                            ]}
                                            onPress={() => void loadRouteOnMap(r)}
                                        >
                                            <Text style={styles.stopRouteChipText}>{r}</Text>
                                            {eta && (
                                                <Text style={styles.stopRouteEta}>
                                                    {eta.eta_minutes <= 0 ? 'Now' : `${eta.eta_minutes}m`}
                                                </Text>
                                            )}
                                        </Pressable>
                                    );
                                })}
                            </ScrollView>
                        )
                    )}
                </View>
            )}

            {activeRoute && (
                <RouteDetailsModal
                    visible={modalVisible}
                    routeId={activeRoute}
                    highlightStopName={modalHighlightStop}
                    onClose={() => setModalVisible(false)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F7F4EF',
    },
    nativeWebView: {
        flex: 1,
        backgroundColor: '#F7F4EF',
    },
    loadingOverlay: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 5,
    },
    loadingCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: '#FAF8F5',
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        paddingHorizontal: 18,
        paddingVertical: 12,
    },
    loadingText: {
        fontSize: 13,
        fontFamily: 'Poppins_600SemiBold',
        color: '#2D3748',
    },
    topOverlay: {
        position: 'absolute',
        left: 14,
        right: 14,
        gap: 8,
        zIndex: 20,
    },
    searchWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        paddingHorizontal: 14,
        height: 50,
        gap: 10,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
        elevation: 4,
    },
    searchIcon: {
        flexShrink: 0,
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        height: '100%',
        fontSize: 14.5,
        color: '#1F2937',
        fontFamily: 'Poppins_500Medium',
        ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null),
    },
    clearBtn: {
        width: 28,
        height: 28,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    quickChipsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    quickChip: {
        backgroundColor: '#FAF8F5',
        borderWidth: 2,
        borderColor: '#2D3748',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 4,
    },
    quickChipText: {
        fontSize: 12,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    zoomHintPill: {
        alignSelf: 'flex-start',
        backgroundColor: 'rgba(250, 248, 245, 0.92)',
        borderWidth: 1.5,
        borderColor: '#2D3748',
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 3,
    },
    zoomHintText: {
        fontSize: 11,
        fontFamily: 'Poppins_500Medium',
        color: '#374151',
    },
    dropdownCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        paddingVertical: 6,
        maxHeight: 280,
        overflow: 'hidden',
    },
    dropdownLoading: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        padding: 12,
    },
    dropdownSectionLabel: {
        fontSize: 11,
        fontFamily: 'Poppins_600SemiBold',
        color: '#6B7280',
        paddingHorizontal: 12,
        paddingTop: 6,
        paddingBottom: 2,
        textTransform: 'uppercase',
    },
    dropdownRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    dropdownBadge: {
        width: 28,
        height: 28,
        borderRadius: 8,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
    },
    dropdownCopy: {
        flex: 1,
        minWidth: 0,
    },
    dropdownTitle: {
        fontSize: 13.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    dropdownMeta: {
        fontSize: 11.5,
        fontFamily: 'Poppins_400Regular',
        color: '#6B7280',
    },
    controlsCol: {
        position: 'absolute',
        right: 14,
        gap: 8,
        zIndex: 15,
    },
    controlBtn: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: '#FAF8F5',
        borderWidth: 2,
        borderColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 6,
        elevation: 3,
    },
    bottomCard: {
        position: 'absolute',
        left: 14,
        right: 14,
        backgroundColor: '#FAF8F5',
        borderRadius: 20,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 14,
        gap: 8,
        zIndex: 20,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 5,
    },
    bottomCardTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    routeBadge: {
        backgroundColor: '#A8E5BC',
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#2D3748',
    },
    routeBadgeText: {
        fontSize: 14,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    livePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: '#ECFDF5',
        borderWidth: 1.5,
        borderColor: '#A7F3D0',
    },
    liveDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    livePillText: {
        fontSize: 11.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#065F46',
    },
    stopsBtn: {
        marginLeft: 'auto',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: '#2D3748',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
    },
    stopsBtnText: {
        fontSize: 12,
        fontFamily: 'Poppins_600SemiBold',
        color: '#FAF8F5',
    },
    bottomRouteSub: {
        fontSize: 12.5,
        fontFamily: 'Poppins_400Regular',
        color: '#4B5563',
    },
    dirRow: {
        flexDirection: 'row',
        gap: 6,
    },
    dirChip: {
        paddingHorizontal: 11,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        backgroundColor: '#FFFFFF',
    },
    dirChipActive: {
        backgroundColor: '#F43F5E',
        borderColor: '#F43F5E',
    },
    dirChipDown: {
        backgroundColor: '#2D3748',
        borderColor: '#2D3748',
    },
    dirChipText: {
        fontSize: 11.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    dirChipTextActive: {
        color: '#FAF8F5',
    },
    stopHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    stopHeaderCopy: {
        flex: 1,
        minWidth: 0,
    },
    stopTitle: {
        fontSize: 15,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    stopLoadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 4,
    },
    stopRoutesRow: {
        gap: 6,
        paddingVertical: 2,
    },
    stopRouteChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 9,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        backgroundColor: '#FFFFFF',
    },
    stopRouteChipLive: {
        backgroundColor: '#ECFDF5',
        borderColor: '#10B981',
    },
    stopRouteChipText: {
        fontSize: 12,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    stopRouteEta: {
        fontSize: 11,
        fontFamily: 'Poppins_700Bold',
        color: '#059669',
    },
    pressedRow: {
        backgroundColor: '#E5E7EB',
    },
    pressedOpacity: {
        opacity: 0.8,
    },
});
