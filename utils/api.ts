import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type {
    Stop,
    Route,
    RouteDetailDirection,
    RouteDetailsResult,
    LiveVehiclesResponse,
    LiveEtaResponse,
    BetweenStopsResponse,
    RouteLeg,
} from '../types/database';

const PROD_API_URL = 'https://bapi.jagath.work/api';

function resolveApiBaseUrl(): string {
    const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
    if (envUrl) return envUrl.replace(/\/+$/, '');

    if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
            const host = window.location.hostname;
            if (host === 'localhost' || host === '127.0.0.1') {
                return PROD_API_URL;
            }
        }
        return '/api';
    }

    return PROD_API_URL;
}

export const API_BASE_URL = resolveApiBaseUrl();

const apiClient = axios.create({
    baseURL: API_BASE_URL,
    timeout: 12000,
});

const ALL_STOPS_CACHE_KEY = 'all_stops_cache_v2';
const ROUTE_ENDPOINTS_CACHE_KEY = 'route_endpoints_cache_v2';
const STOPS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ROUTE_ENDPOINTS_TTL_MS = 24 * 60 * 60 * 1000;

const normalizeQuery = (query: string) => query.trim().toLowerCase();

type AllStopsCache = {
    updatedAt: number;
    stops: Stop[];
};

export type RouteEndpoints = {
    routeId: string;
    from: string;
    to: string;
    isCircular: boolean;
    stopCount: number;
    serviceType?: string;
};

type RouteEndpointsCache = {
    updatedAt: number;
    byRoute: Record<string, RouteEndpoints>;
};

let inMemoryStopsCache: AllStopsCache | null = null;
let inMemoryRouteEndpoints: RouteEndpointsCache | null = null;
const inMemoryRouteDetails = new Map<string, { updatedAt: number; data: RouteDetailsResult }>();
const ROUTE_DETAILS_MEMORY_TTL_MS = 5 * 60 * 1000;

const loadAllStopsCache = async (): Promise<AllStopsCache | null> => {
    try {
        if (inMemoryStopsCache && Date.now() - inMemoryStopsCache.updatedAt <= STOPS_CACHE_TTL_MS) {
            return inMemoryStopsCache;
        }

        const raw = await AsyncStorage.getItem(ALL_STOPS_CACHE_KEY);
        if (!raw) return null;

        const parsed = JSON.parse(raw) as AllStopsCache;
        if (!parsed || typeof parsed.updatedAt !== 'number' || !Array.isArray(parsed.stops)) {
            await AsyncStorage.removeItem(ALL_STOPS_CACHE_KEY);
            return null;
        }

        if (Date.now() - parsed.updatedAt > STOPS_CACHE_TTL_MS) {
            await AsyncStorage.removeItem(ALL_STOPS_CACHE_KEY);
            return null;
        }

        inMemoryStopsCache = parsed;
        return parsed;
    } catch {
        return null;
    }
};

const saveAllStopsCache = async (cache: AllStopsCache) => {
    try {
        inMemoryStopsCache = cache;
        await AsyncStorage.setItem(ALL_STOPS_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Ignore storage quota errors on web
    }
};

const loadRouteEndpointsCache = async (): Promise<RouteEndpointsCache | null> => {
    try {
        if (inMemoryRouteEndpoints && Date.now() - inMemoryRouteEndpoints.updatedAt <= ROUTE_ENDPOINTS_TTL_MS) {
            return inMemoryRouteEndpoints;
        }

        const raw = await AsyncStorage.getItem(ROUTE_ENDPOINTS_CACHE_KEY);
        if (!raw) return null;

        const parsed = JSON.parse(raw) as RouteEndpointsCache;
        if (!parsed || typeof parsed.updatedAt !== 'number' || !parsed.byRoute) {
            await AsyncStorage.removeItem(ROUTE_ENDPOINTS_CACHE_KEY);
            return null;
        }

        if (Date.now() - parsed.updatedAt > ROUTE_ENDPOINTS_TTL_MS) {
            await AsyncStorage.removeItem(ROUTE_ENDPOINTS_CACHE_KEY);
            return null;
        }

        inMemoryRouteEndpoints = parsed;
        return parsed;
    } catch {
        return null;
    }
};

const saveRouteEndpointsCache = async (cache: RouteEndpointsCache) => {
    try {
        inMemoryRouteEndpoints = cache;
        await AsyncStorage.setItem(ROUTE_ENDPOINTS_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Ignore storage quota errors
    }
};

const mapFeatureToStop = (feature: any): Stop => {
    const props = feature?.properties || {};
    const stopIds = Array.isArray(props.stop_ids) ? props.stop_ids : undefined;
    const primaryId = props.id || props.chalo_stop_id || stopIds?.[0] || props.name || '';
    return {
        _id: String(primaryId),
        id: String(primaryId),
        chalo_stop_id: props.chalo_stop_id ?? stopIds?.[0] ?? null,
        stop_ids: stopIds,
        name: props.name || 'Unknown Stop',
        name_kn: props.name_kn ?? null,
        trip_count: props.trip_count || 0,
        trip_list: [],
        route_count: props.route_count || 0,
        route_list: Array.isArray(props.route_list) ? props.route_list : [],
        variant_count: props.variant_count || 0,
        distance_meters: typeof props.distance_meters === 'number' ? props.distance_meters : undefined,
        geometry: feature?.geometry,
        location: feature?.geometry,
    };
};

const mapSearchStop = (raw: any): Stop => {
    const stopIds: string[] = Array.isArray(raw?.stop_ids) ? raw.stop_ids : [];
    const primaryId = stopIds[0] || raw?.name || '';
    const coords = Array.isArray(raw?.coordinates) ? raw.coordinates : undefined;
    const geometry = coords ? { type: 'Point' as const, coordinates: coords } : undefined;
    return {
        _id: String(primaryId),
        id: String(primaryId),
        chalo_stop_id: stopIds[0] ?? null,
        stop_ids: stopIds,
        name: raw?.name || 'Unknown Stop',
        name_kn: raw?.name_kn ?? null,
        trip_count: 0,
        trip_list: [],
        route_count: raw?.route_count || 0,
        route_list: [],
        geometry,
        location: geometry,
    };
};

const mapSearchRoute = (raw: any): Route => {
    const routeName = raw?.route || '';
    return {
        _id: routeName,
        id: routeName,
        name: routeName,
        chalo_route_ids: Array.isArray(raw?.chalo_route_ids) ? raw.chalo_route_ids : [],
        full_name: raw?.sample_full_name || `Route ${routeName}`,
        service_type: Array.isArray(raw?.service_types) ? raw.service_types[0] : undefined,
        service_types: Array.isArray(raw?.service_types) ? raw.service_types : [],
        is_airport: Boolean(raw?.is_airport),
        variant_count: raw?.variant_count || 1,
        trip_count: 0,
        trip_list: [],
        stop_count: 0,
        stop_list: [],
        direction_id: 0,
    };
};

export async function getAllStops(): Promise<Stop[]> {
    const cached = await loadAllStopsCache();
    if (cached) return cached.stops;

    const response = await apiClient.get('/bmtc/aggregated', {
        params: { limit: 6000 },
        timeout: 20000,
    });

    const features = response.data?.features || [];
    const stops: Stop[] = Array.isArray(features)
        ? features.map(mapFeatureToStop).filter((s: Stop) => s.name)
        : [];

    if (stops.length > 0) {
        await saveAllStopsCache({ updatedAt: Date.now(), stops });
    }
    return stops;
}

/**
 * Find nearby stops using the server's MongoDB $geoNear index.
 */
export async function getNearbyStopsAPI(
    latitude: number,
    longitude: number,
    maxDistance: number = 1000,
    limit: number = 50,
    aggregated: boolean = true
): Promise<{ stops: Stop[]; total: number; location: { latitude: number; longitude: number }; maxDistance: number }> {
    const radius = Math.min(Math.max(Math.round(maxDistance), 50), 10000);
    const response = await apiClient.get('/bmtc/nearby', {
        params: {
            lat: latitude,
            lng: longitude,
            radius,
            limit: Math.min(Math.max(limit, 1), 100),
            aggregated: aggregated ? 'true' : 'false',
        },
    });

    const features = response.data?.features || [];
    const stops: Stop[] = Array.isArray(features)
        ? features.map(mapFeatureToStop)
        : [];

    return {
        stops,
        total: stops.length,
        location: { latitude, longitude },
        maxDistance: radius,
    };
}

/**
 * Lookup a stop by exact name via indexed /bmtc/aggregated?q=...
 */
export async function getStopByName(stopName: string): Promise<Stop | null> {
    const trimmed = stopName.trim();
    if (!trimmed) return null;
    const normalized = normalizeQuery(trimmed);

    const aggRes = await apiClient.get('/bmtc/aggregated', {
        params: { q: trimmed, limit: 25 },
    });
    const aggFeatures = Array.isArray(aggRes.data?.features) ? aggRes.data.features : [];
    const aggStops: Stop[] = aggFeatures.map(mapFeatureToStop);
    const exactAgg = aggStops.find((s) => normalizeQuery(s.name) === normalized);
    if (exactAgg) return exactAgg;

    const stopRes = await apiClient.get('/bmtc/stops', {
        params: { q: trimmed, limit: 25 },
    });
    const stopFeatures = Array.isArray(stopRes.data?.features) ? stopRes.data.features : [];
    const individualStops: Stop[] = stopFeatures.map(mapFeatureToStop);
    const exactIndividual = individualStops.find((s) => normalizeQuery(s.name) === normalized);
    if (exactIndividual) return exactIndividual;

    return aggStops[0] || individualStops[0] || null;
}

/**
 * Lookup a stop by id/chalo_stop_id (or fallback to stop name if provided).
 */
export async function getStopById(stopId: string, fallbackName?: string): Promise<Stop | null> {
    if (fallbackName && fallbackName.trim()) {
        const byName = await getStopByName(fallbackName);
        if (byName) return byName;
    }

    const trimmedId = stopId.trim();
    if (!trimmedId) return null;

    const cached = await loadAllStopsCache();
    if (cached) {
        const hit = cached.stops.find(
            (s) =>
                s.id === trimmedId ||
                s.chalo_stop_id === trimmedId ||
                (s.stop_ids || []).includes(trimmedId)
        );
        if (hit) return hit;
    }

    return null;
}

/**
 * Fast cached endpoint lookup for a route's start/end stops and stop count.
 */
export async function getRouteEndpoints(routeId: string): Promise<RouteEndpoints> {
    const trimmedRouteId = routeId.trim();
    const cached = await loadRouteEndpointsCache();
    const cachedEntry = cached?.byRoute?.[trimmedRouteId];
    if (cachedEntry) return cachedEntry;

    const response = await apiClient.get('/bmtc/routes', {
        params: { routeId: trimmedRouteId, limit: 4 },
    });

    const features = Array.isArray(response.data?.features) ? response.data.features : [];
    if (features.length === 0) {
        throw new Error('Route not found');
    }

    const best = features.reduce((acc: any, cur: any) => {
        const accCount = acc?.properties?.stop_count ?? 0;
        const curCount = cur?.properties?.stop_count ?? 0;
        return curCount > accCount ? cur : acc;
    }, features[0]);

    const props = best?.properties || {};
    const from = props.first_stop || '';
    const to = props.last_stop || '';
    const result: RouteEndpoints = {
        routeId: trimmedRouteId,
        from,
        to,
        isCircular: from !== '' && from === to,
        stopCount: props.stop_count || 0,
        serviceType: props.service_type || undefined,
    };

    const nextCache: RouteEndpointsCache = {
        updatedAt: Date.now(),
        byRoute: {
            ...(cached?.byRoute || {}),
            [trimmedRouteId]: result,
        },
    };
    await saveRouteEndpointsCache(nextCache);

    return result;
}

/**
 * Fast combined search across routes and stops in one HTTP request.
 */
export async function searchAll(query: string, limit: number = 10) {
    const trimmed = query.trim();
    if (!trimmed) {
        return { stops: [] as Stop[], routes: [] as Route[], totalStops: 0, totalRoutes: 0 };
    }

    const response = await apiClient.get('/bmtc/search', {
        params: { q: trimmed, limit: Math.min(Math.max(limit, 1), 50) },
    });

    const routes: Route[] = Array.isArray(response.data?.routes)
        ? response.data.routes.map(mapSearchRoute)
        : [];
    const stops: Stop[] = Array.isArray(response.data?.stops)
        ? response.data.stops.map(mapSearchStop)
        : [];

    return {
        stops,
        routes,
        totalStops: stops.length,
        totalRoutes: routes.length,
    };
}

/**
 * Search for bus routes via /bmtc/search.
 */
export async function searchRoutesAPI(query: string, limit: number = 10) {
    const result = await searchAll(query, limit);
    return {
        routes: result.routes,
        total: result.totalRoutes,
    };
}

/**
 * Search for bus stops via /bmtc/search (supports English & Kannada names).
 */
export async function searchStopsAPI(query: string, limit: number = 10) {
    const result = await searchAll(query, limit);
    return {
        stops: result.stops,
        total: result.totalStops,
    };
}

/**
 * Fetch exact ordered stop sequences, directions, service types, and simplified geometry for a route.
 */
export async function getRouteDetailsAPI(routeId: string): Promise<RouteDetailsResult> {
    const trimmed = routeId.trim();
    const cached = inMemoryRouteDetails.get(trimmed);
    if (cached && Date.now() - cached.updatedAt <= ROUTE_DETAILS_MEMORY_TTL_MS) {
        return cached.data;
    }

    const response = await apiClient.get('/bmtc/routes', {
        params: {
            routeId: trimmed,
            includeStops: 1,
            simplify: 0.0005,
            limit: 12,
        },
    });

    const features = Array.isArray(response.data?.features) ? response.data.features : [];
    if (features.length === 0) {
        throw new Error('Route details not found');
    }

    const directions: RouteDetailDirection[] = features.map((f: any) => {
        const props = f?.properties || {};
        const stopList: string[] = Array.isArray(props.stop_list) ? props.stop_list : [];
        const stopIds: string[] = Array.isArray(props.stop_ids) ? props.stop_ids : [];
        return {
            chalo_route_id: props.chalo_route_id || '',
            id: props.id || props.name || trimmed,
            name: props.name || trimmed,
            full_name: props.full_name || `${props.first_stop || ''} → ${props.last_stop || ''}`,
            first_stop: props.first_stop || stopList[0] || '',
            last_stop: props.last_stop || stopList[stopList.length - 1] || '',
            direction: props.direction || (props.direction_id === 1 ? 'DOWN' : 'UP'),
            direction_id: props.direction_id ?? 0,
            service_type: props.service_type || 'Ordinary',
            service_category: props.service_category || 'OD',
            is_airport: Boolean(props.is_airport),
            is_premium: Boolean(props.is_premium),
            stop_count: props.stop_count || stopList.length,
            stops: stopList.map((name, idx) => ({
                name,
                stop_id: stopIds[idx] ?? null,
                stop_sequence: idx + 1,
            })),
            geometry: f?.geometry,
        };
    });

    // Prefer exact base-name match first, then longest stop count
    directions.sort((a, b) => {
        const aExact = a.id.toUpperCase() === trimmed.toUpperCase() ? 1 : 0;
        const bExact = b.id.toUpperCase() === trimmed.toUpperCase() ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        if (a.direction_id !== b.direction_id) return a.direction_id - b.direction_id;
        return b.stop_count - a.stop_count;
    });

    // Keep one representative variant per direction first, retaining others if distinct
    const seenDir = new Set<string>();
    const deduped: RouteDetailDirection[] = [];
    for (const d of directions) {
        const key = `${d.first_stop}→${d.last_stop}`;
        if (!seenDir.has(key)) {
            seenDir.add(key);
            deduped.push(d);
        }
    }

    const result: RouteDetailsResult = {
        routeId: trimmed,
        directions: deduped.length > 0 ? deduped : directions,
    };

    inMemoryRouteDetails.set(trimmed, { updatedAt: Date.now(), data: result });
    return result;
}

/**
 * Fetch real-time live bus positions for a route.
 */
export async function getLiveVehiclesAPI(
    routeId: string,
    maxAgeSeconds: number = 300
): Promise<LiveVehiclesResponse> {
    const response = await apiClient.get('/bmtc/live', {
        params: {
            routeId: routeId.trim(),
            maxAge: maxAgeSeconds,
        },
        timeout: 10000,
    });
    return response.data as LiveVehiclesResponse;
}

/**
 * Fetch real-time arrival ETAs for a specific stop and route.
 */
export async function getLiveEtaAPI(
    stopId: string,
    routeId: string,
    maxAgeSeconds: number = 300
): Promise<LiveEtaResponse> {
    const response = await apiClient.get('/bmtc/eta', {
        params: {
            stopId: stopId.trim(),
            routeId: routeId.trim(),
            maxAge: maxAgeSeconds,
        },
        timeout: 10000,
    });
    return response.data as LiveEtaResponse;
}

/**
 * Fetch aggregated stops inside a bounding box for map viewport rendering.
 */
export async function getStopsInBboxAPI(
    bbox: string,
    limit: number = 250
): Promise<Stop[]> {
    const response = await apiClient.get('/bmtc/aggregated', {
        params: { bbox, limit: Math.min(Math.max(limit, 1), 500) },
    });
    const features = Array.isArray(response.data?.features) ? response.data.features : [];
    return features.map(mapFeatureToStop);
}

/**
 * Fetch road-snapped route LineString GeoJSON features for map display.
 */
export async function getRouteMapFeaturesAPI(routeId: string) {
    const response = await apiClient.get('/bmtc/routes', {
        params: {
            routeId: routeId.trim(),
            simplify: 0.0002,
            includeStops: 1,
            limit: 12,
        },
    });
    return Array.isArray(response.data?.features) ? response.data.features : [];
}

/**
 * Fetch exact stop GeoJSON features serving a route for accurate map pins.
 */
export async function getRouteStopFeaturesAPI(routeId: string) {
    const response = await apiClient.get('/bmtc/stops', {
        params: {
            routeId: routeId.trim(),
            limit: 400,
        },
    });
    return Array.isArray(response.data?.features) ? response.data.features : [];
}

/**
 * Find direct and 1-transfer BMTC routes between two stops.
 * Uses /bmtc/between when deployed, falling back to client-side matching if the server returns 404.
 */
export async function findRoutesBetweenStopsAPI(
    from: string,
    to: string,
    limit: number = 20
): Promise<BetweenStopsResponse> {
    try {
        const response = await apiClient.get('/bmtc/between', {
            params: { from: from.trim(), to: to.trim(), limit },
            timeout: 15000,
        });
        return response.data as BetweenStopsResponse;
    } catch (err: any) {
        if (err?.response?.status !== 404) {
            throw err;
        }
        // Seamless fallback while bapi.jagath.work is awaiting deploy of /api/bmtc/between
        const [fromStop, toStop] = await Promise.all([getStopByName(from), getStopByName(to)]);
        if (!fromStop || !toStop) {
            throw new Error(!fromStop ? `Origin stop not found: ${from}` : `Destination stop not found: ${to}`);
        }
        const fromSet = new Set(fromStop.stop_ids || (fromStop.chalo_stop_id ? [fromStop.chalo_stop_id] : []));
        const toSet = new Set(toStop.stop_ids || (toStop.chalo_stop_id ? [toStop.chalo_stop_id] : []));
        const fromRoutes = new Set(fromStop.route_list || []);
        const shared = (toStop.route_list || []).filter((r) => fromRoutes.has(r)).slice(0, 12);

        const detailResults = await Promise.all(
            shared.map((r) => getRouteDetailsAPI(r).catch(() => null))
        );

        const direct: RouteLeg[] = [];
        detailResults.forEach((res) => {
            if (!res) return;
            for (const dir of res.directions) {
                let fromIdx = -1;
                let toIdx = -1;
                for (let i = 0; i < dir.stops.length; i++) {
                    const st = dir.stops[i];
                    const matchFrom =
                        (st.stop_id && fromSet.has(st.stop_id)) ||
                        st.name.toLowerCase() === fromStop.name.toLowerCase();
                    const matchTo =
                        (st.stop_id && toSet.has(st.stop_id)) ||
                        st.name.toLowerCase() === toStop.name.toLowerCase();
                    if (fromIdx === -1 && matchFrom) fromIdx = i;
                    else if (fromIdx !== -1 && matchTo) {
                        toIdx = i;
                        break;
                    }
                }
                if (fromIdx !== -1 && toIdx > fromIdx) {
                    direct.push({
                        route: dir.name,
                        id: dir.id,
                        chalo_route_id: dir.chalo_route_id,
                        service_type: dir.service_type,
                        service_category: dir.service_category,
                        is_airport: dir.is_airport,
                        from_stop: dir.stops[fromIdx].name,
                        from_stop_id: dir.stops[fromIdx].stop_id || '',
                        to_stop: dir.stops[toIdx].name,
                        to_stop_id: dir.stops[toIdx].stop_id || '',
                        stops_between: toIdx - fromIdx,
                        direction: dir.direction,
                        first_stop: dir.first_stop,
                        last_stop: dir.last_stop,
                    });
                    break;
                }
            }
        });

        direct.sort((a, b) => a.stops_between - b.stops_between);
        return {
            from: { name: fromStop.name, name_kn: fromStop.name_kn ?? null, stop_ids: Array.from(fromSet) },
            to: { name: toStop.name, name_kn: toStop.name_kn ?? null, stop_ids: Array.from(toSet) },
            direct_count: direct.length,
            direct,
            transfers: [],
        };
    }
}

/**
 * Get API health status
 */
export async function getAPIHealth() {
    const response = await apiClient.get('/health', { timeout: 8000 });
    return response.data;
}

/**
 * Get API metadata
 */
export async function getAPIMeta() {
    const response = await apiClient.get('/meta', { timeout: 8000 });
    return response.data;
}
