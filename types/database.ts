// API Document Types (compatible with Open BMTC API v2)

export interface Geometry {
    type: 'Point' | 'LineString';
    coordinates: number[] | number[][];
}

export interface Stop {
    _id: string;
    id: string;
    chalo_stop_id?: string | null;
    stop_ids?: string[];
    name: string;
    name_kn?: string | null;
    trip_count: number;
    trip_list: string[];
    route_count: number;
    route_list: string[];
    variant_count?: number;
    distance_meters?: number;
    geometry?: Geometry;
    location?: Geometry;
}

export interface Route {
    _id: string;
    id: string;
    chalo_route_id?: string;
    chalo_route_ids?: string[];
    name: string;
    full_name: string;
    first_stop?: string;
    last_stop?: string;
    direction?: string;
    direction_id: number;
    service_type?: string;
    service_types?: string[];
    service_category?: string;
    is_airport?: boolean;
    is_premium?: boolean;
    variant_count?: number;
    trip_count: number;
    trip_list: string[];
    stop_count: number;
    stop_list: string[];
    stop_ids?: string[];
    geometry?: Geometry;
}

export interface AggregatedStop {
    _id: string;
    name: string;
    name_kn?: string | null;
    stop_ids?: string[];
    trip_count: number;
    trip_list: string[];
    route_count: number;
    route_list: string[];
    variant_count?: number;
    geometry?: Geometry;
}

export interface RouteDetailDirection {
    chalo_route_id: string;
    id: string;
    name: string;
    full_name: string;
    first_stop: string;
    last_stop: string;
    direction: string;
    direction_id: number;
    service_type: string;
    service_category: string;
    is_airport: boolean;
    is_premium: boolean;
    stop_count: number;
    stops: {
        name: string;
        stop_id: string | null;
        stop_sequence: number;
    }[];
    geometry?: Geometry;
}

export interface RouteDetailsResult {
    routeId: string;
    directions: RouteDetailDirection[];
    fallback?: boolean;
}

export interface LiveVehicle {
    vehicle_no: string;
    route_id: string;
    route_name: string | null;
    base_route: string | null;
    route_full_name: string | null;
    service_type: string | null;
    direction: string | null;
    latitude: number;
    longitude: number;
    bearing: number | null;
    halted: boolean;
    next_stop_id: string | null;
    next_stop_name: string | null;
    prev_stop_id: string | null;
    prev_stop_name: string | null;
    last_stop_id: string | null;
    last_stop_name: string | null;
    eta_seconds: number | null;
    timestamp_ms: number;
    age_seconds: number;
}

export interface LiveVehiclesResponse {
    routeId: string;
    count: number;
    max_age_seconds: number;
    fetched_at: string;
    vehicles: LiveVehicle[];
}

export interface LiveEta {
    vehicle_no: string;
    route_id: string;
    route_name: string | null;
    destination: string | null;
    stop_id: string;
    eta_seconds: number;
    eta_minutes: number;
    distance_meters: number | null;
    halted: boolean;
    timestamp_ms: number;
    age_seconds: number;
}

export interface LiveEtaResponse {
    stop: {
        id: string;
        chalo_stop_id: string;
        name: string | null;
        name_kn: string | null;
    };
    routeId: string;
    count: number;
    max_age_seconds: number;
    fetched_at: string;
    arrivals: LiveEta[];
}

export interface RouteLeg {
    route: string;
    id: string;
    chalo_route_id: string;
    service_type: string;
    service_category: string;
    is_airport: boolean;
    from_stop: string;
    from_stop_id: string;
    to_stop: string;
    to_stop_id: string;
    stops_between: number;
    direction: string;
    first_stop: string;
    last_stop: string;
}

export interface TransferOption {
    via_stop: string;
    via_stop_kn: string | null;
    total_stops: number;
    leg1: RouteLeg;
    leg2: RouteLeg;
}

export interface BetweenStopsResponse {
    from: { name: string; name_kn: string | null; stop_ids: string[] };
    to: { name: string; name_kn: string | null; stop_ids: string[] };
    direct_count: number;
    direct: RouteLeg[];
    transfers: TransferOption[];
}

// API Response Types

export interface SearchStopsResponse {
    stops: Stop[];
    total: number;
}

export interface SearchRoutesResponse {
    routes: Route[];
    total: number;
}

export interface RouteDetailsResponse {
    route: Route;
    stops: Stop[];
}

export interface StopDetailsResponse {
    stop: Stop;
    routes: Route[];
}
