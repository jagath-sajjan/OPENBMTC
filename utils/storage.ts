import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'openbmtc_saved_v1';
const HOME_SNAPSHOT_KEY = 'openbmtc_home_snapshot_v1';

export interface RoutinePlace {
    label: 'home' | 'college';
    stopId: string;
    stopName: string;
    stopNameKn?: string | null;
    routeId: string;
    destination: string;
    walkMinutes: number;
    scheduledTimes: string[];
    lastBusTime?: string;
}

export interface ActiveTrip {
    routeId: string;
    stopId?: string;
    stopName?: string;
    destination?: string;
    startedAt: number;
}

export interface CachedHomeSnapshot {
    updatedAt: number;
    routineKey?: 'home' | 'college';
    heroEta?: {
        routeId: string;
        stopId: string;
        stopName: string;
        destination: string;
        etaMinutes: number;
        vehicleNo?: string;
        capturedAt: number;
    } | null;
    nearestStop?: {
        id: string;
        name: string;
        nameKn?: string | null;
        distanceMeters: number;
        lat?: number;
        lng?: number;
        buses: Array<{
            routeId: string;
            destination: string;
            etaMinutes: number | null;
            serviceType?: string;
        }>;
    } | null;
}

export interface SavedStop {
    id: string;
    name: string;
    name_kn?: string | null;
    route_count?: number;
}

export interface SavedRoute {
    routeId: string;
}

export interface SavedCommute {
    key: string; // `${stopId}::${routeId}`
    stopId: string;
    stopName: string;
    routeId: string;
}

export interface RecentItem {
    kind: 'route' | 'stop';
    id: string;
    name: string;
    sub?: string;
    timestamp: number;
}

export interface SavedStore {
    stops: SavedStop[];
    routes: SavedRoute[];
    commutes: SavedCommute[];
    recents: RecentItem[];
    routines: {
        home?: RoutinePlace;
        college?: RoutinePlace;
    };
    activeTrip?: ActiveTrip | null;
}

const EMPTY_STORE: SavedStore = {
    stops: [],
    routes: [],
    commutes: [],
    recents: [],
    routines: {},
    activeTrip: null,
};

const ACTIVE_TRIP_TTL_MS = 3 * 60 * 60 * 1000;

let memoryStore: SavedStore | null = null;

export async function loadSavedStore(): Promise<SavedStore> {
    if (memoryStore) return memoryStore;
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) {
            memoryStore = { ...EMPTY_STORE };
            return memoryStore;
        }
        const parsed = JSON.parse(raw) as Partial<SavedStore>;
        const rawTrip =
            parsed.activeTrip &&
            typeof parsed.activeTrip === 'object' &&
            typeof parsed.activeTrip.startedAt === 'number' &&
            Date.now() - parsed.activeTrip.startedAt < ACTIVE_TRIP_TTL_MS
                ? parsed.activeTrip
                : null;
        memoryStore = {
            stops: Array.isArray(parsed.stops) ? parsed.stops : [],
            routes: Array.isArray(parsed.routes) ? parsed.routes : [],
            commutes: Array.isArray(parsed.commutes) ? parsed.commutes : [],
            recents: Array.isArray(parsed.recents) ? parsed.recents : [],
            routines:
                parsed.routines && typeof parsed.routines === 'object'
                    ? parsed.routines
                    : {},
            activeTrip: rawTrip,
        };
        return memoryStore;
    } catch {
        memoryStore = { ...EMPTY_STORE };
        return memoryStore;
    }
}

async function persist(next: SavedStore): Promise<SavedStore> {
    memoryStore = next;
    try {
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage write errors
    }
    return next;
}

export async function toggleSavedStop(stop: SavedStop): Promise<boolean> {
    const store = await loadSavedStore();
    const exists = store.stops.some(
        (s) => s.name.toLowerCase() === stop.name.toLowerCase()
    );
    const stops = exists
        ? store.stops.filter((s) => s.name.toLowerCase() !== stop.name.toLowerCase())
        : [stop, ...store.stops].slice(0, 20);
    await persist({ ...store, stops });
    return !exists;
}

export async function isStopSaved(stopName: string): Promise<boolean> {
    const store = await loadSavedStore();
    return store.stops.some((s) => s.name.toLowerCase() === stopName.toLowerCase());
}

export async function toggleSavedRoute(routeId: string): Promise<boolean> {
    const clean = routeId.trim().toUpperCase();
    const store = await loadSavedStore();
    const exists = store.routes.some((r) => r.routeId.toUpperCase() === clean);
    const routes = exists
        ? store.routes.filter((r) => r.routeId.toUpperCase() !== clean)
        : [{ routeId: clean }, ...store.routes].slice(0, 20);
    await persist({ ...store, routes });
    return !exists;
}

export async function isRouteSaved(routeId: string): Promise<boolean> {
    const clean = routeId.trim().toUpperCase();
    const store = await loadSavedStore();
    return store.routes.some((r) => r.routeId.toUpperCase() === clean);
}

export function makeCommuteKey(stopId: string, routeId: string): string {
    return `${stopId.trim()}::${routeId.trim().toUpperCase()}`;
}

export async function toggleSavedCommute(item: {
    stopId: string;
    stopName: string;
    routeId: string;
}): Promise<boolean> {
    const routeId = item.routeId.trim().toUpperCase();
    const key = makeCommuteKey(item.stopId, routeId);
    const store = await loadSavedStore();
    const exists = store.commutes.some((c) => c.key === key);
    const commutes = exists
        ? store.commutes.filter((c) => c.key !== key)
        : [{ key, stopId: item.stopId, stopName: item.stopName, routeId }, ...store.commutes].slice(0, 12);
    await persist({ ...store, commutes });
    return !exists;
}

export async function addRecentSearch(item: Omit<RecentItem, 'timestamp'>): Promise<void> {
    const store = await loadSavedStore();
    const key = `${item.kind}:${item.name.toLowerCase()}`;
    const filtered = store.recents.filter(
        (r) => `${r.kind}:${r.name.toLowerCase()}` !== key
    );
    const recents = [{ ...item, timestamp: Date.now() }, ...filtered].slice(0, 6);
    await persist({ ...store, recents });
}

export async function clearRecentSearches(): Promise<void> {
    const store = await loadSavedStore();
    await persist({ ...store, recents: [] });
}

export async function saveRoutine(place: RoutinePlace): Promise<SavedStore> {
    const store = await loadSavedStore();
    const routines = {
        ...store.routines,
        [place.label]: place,
    };
    return persist({ ...store, routines });
}

export async function removeRoutine(label: 'home' | 'college'): Promise<SavedStore> {
    const store = await loadSavedStore();
    const routines = { ...store.routines };
    delete routines[label];
    return persist({ ...store, routines });
}

export async function startActiveTrip(trip: Omit<ActiveTrip, 'startedAt'>): Promise<SavedStore> {
    const store = await loadSavedStore();
    return persist({
        ...store,
        activeTrip: {
            ...trip,
            startedAt: Date.now(),
        },
    });
}

export async function clearActiveTrip(): Promise<SavedStore> {
    const store = await loadSavedStore();
    return persist({ ...store, activeTrip: null });
}

export async function loadHomeSnapshot(): Promise<CachedHomeSnapshot | null> {
    try {
        const raw = await AsyncStorage.getItem(HOME_SNAPSHOT_KEY);
        if (!raw) return null;
        return JSON.parse(raw) as CachedHomeSnapshot;
    } catch {
        return null;
    }
}

export async function saveHomeSnapshot(snapshot: CachedHomeSnapshot): Promise<void> {
    try {
        await AsyncStorage.setItem(HOME_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
        // Ignore storage write errors
    }
}
