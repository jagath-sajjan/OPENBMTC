import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { LiveVehicle } from '../types/database';

const MAPLIBRE_JS = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
const MAPLIBRE_CSS = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';
const LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const EMPTY_FC = { type: 'FeatureCollection', features: [] as any[] };

const CARTO_FALLBACK_STYLE = {
    version: 8,
    sources: {
        carto: {
            type: 'raster',
            tiles: [
                'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
                'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
                'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
            ],
            tileSize: 256,
            attribution: '© OpenStreetMap © CARTO',
        },
    },
    layers: [
        {
            id: 'carto-voyager',
            type: 'raster',
            source: 'carto',
            minzoom: 0,
            maxzoom: 19,
        },
    ],
};

let loaderPromise: Promise<any> | null = null;

function ensureMapLibreAssets(): Promise<any> {
    if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
    const win = window as any;
    if (win.maplibregl) return Promise.resolve(win.maplibregl);
    if (loaderPromise) return loaderPromise;

    loaderPromise = new Promise((resolve, reject) => {
        if (!document.querySelector('link[data-openbmtc-maplibre-css]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = MAPLIBRE_CSS;
            link.setAttribute('data-openbmtc-maplibre-css', '1');
            document.head.appendChild(link);
        }

        if (!document.querySelector('style[data-openbmtc-map-styles]')) {
            const style = document.createElement('style');
            style.setAttribute('data-openbmtc-map-styles', '1');
            style.textContent = `
                .openbmtc-bus-marker {
                    position: absolute;
                    width: 30px;
                    height: 30px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    user-select: none;
                    z-index: 6;
                }
                .openbmtc-bus-pulse {
                    position: absolute;
                    width: 34px;
                    height: 34px;
                    border-radius: 17px;
                    background: rgba(16, 185, 129, 0.28);
                    animation: openbmtcPulse 1.8s ease-out infinite;
                    pointer-events: none;
                }
                @keyframes openbmtcPulse {
                    0% { transform: scale(0.75); opacity: 0.9; }
                    100% { transform: scale(1.35); opacity: 0; }
                }
                .openbmtc-bus-body {
                    width: 24px;
                    height: 24px;
                    border-radius: 12px;
                    border: 2.5px solid #2D3748;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    box-shadow: 0 2px 6px rgba(0,0,0,0.22);
                    position: relative;
                    z-index: 2;
                }
                .openbmtc-bus-body.moving { background: #10B981; }
                .openbmtc-bus-body.halted { background: #F59E0B; }
                .openbmtc-bus-arrow {
                    position: absolute;
                    top: -5px;
                    left: 50%;
                    transform: translateX(-50%);
                    width: 0;
                    height: 0;
                    border-left: 5px solid transparent;
                    border-right: 5px solid transparent;
                    border-bottom: 7px solid #2D3748;
                    z-index: 1;
                }
                .openbmtc-bus-label {
                    position: absolute;
                    top: 30px;
                    left: 50%;
                    transform: translateX(-50%);
                    background: #2D3748;
                    color: #FAF8F5;
                    font-size: 9.5px;
                    font-weight: 700;
                    padding: 1px 5px;
                    border-radius: 5px;
                    white-space: nowrap;
                    pointer-events: none;
                }
                .openbmtc-user-dot-wrap {
                    width: 22px;
                    height: 22px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    pointer-events: none;
                }
                .openbmtc-user-dot-halo {
                    position: absolute;
                    width: 22px;
                    height: 22px;
                    border-radius: 11px;
                    background: rgba(37, 99, 235, 0.22);
                }
                .openbmtc-user-dot-core {
                    width: 12px;
                    height: 12px;
                    border-radius: 6px;
                    background: #2563EB;
                    border: 2.5px solid #FFFFFF;
                    box-shadow: 0 1px 4px rgba(0,0,0,0.3);
                    position: relative;
                    z-index: 2;
                }
                .openbmtc-stop-pin {
                    width: 28px;
                    height: 36px;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    pointer-events: none;
                    filter: drop-shadow(0 2px 4px rgba(0,0,0,0.28));
                }
                .openbmtc-stop-pin-head {
                    width: 24px;
                    height: 24px;
                    border-radius: 12px;
                    background: #C7ADEB;
                    border: 2.5px solid #2D3748;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .openbmtc-stop-pin-stem {
                    width: 0;
                    height: 0;
                    margin-top: -2px;
                    border-left: 6px solid transparent;
                    border-right: 6px solid transparent;
                    border-top: 10px solid #2D3748;
                }
                .maplibregl-ctrl-bottom-left {
                    left: 10px !important;
                    bottom: var(--openbmtc-attrib-bottom, 76px) !important;
                }
                .maplibregl-ctrl-attrib {
                    font-size: 9.5px !important;
                    background: rgba(250, 248, 245, 0.85) !important;
                    border-radius: 6px !important;
                }
            `;
            document.head.appendChild(style);
        }

        const existingScript = document.querySelector(
            'script[data-openbmtc-maplibre-js]'
        ) as HTMLScriptElement | null;
        if (existingScript) {
            existingScript.addEventListener('load', () => resolve(win.maplibregl));
            existingScript.addEventListener('error', reject);
            return;
        }

        const script = document.createElement('script');
        script.src = MAPLIBRE_JS;
        script.async = true;
        script.setAttribute('data-openbmtc-maplibre-js', '1');
        script.onload = () => {
            if (win.maplibregl) {
                resolve(win.maplibregl);
            } else {
                loaderPromise = null;
                reject(new Error('MapLibre global missing'));
            }
        };
        script.onerror = (err) => {
            loaderPromise = null;
            reject(err);
        };
        document.head.appendChild(script);
    });

    return loaderPromise;
}

export interface WebTransitMapHandle {
    sendCommand: (cmd: Record<string, any>) => void;
}

interface WebTransitMapProps {
    initialCenter?: [number, number];
    initialZoom?: number;
    attributionBottom?: number;
    fitPadding?: { top: number; bottom: number; left: number; right: number };
    onEvent: (event: Record<string, any>) => void;
}

export const WebTransitMap = forwardRef<WebTransitMapHandle, WebTransitMapProps>(
    function WebTransitMap(
        {
            initialCenter = [77.5714, 12.9775],
            initialZoom = 13.5,
            attributionBottom = 76,
            fitPadding = { top: 120, bottom: 200, left: 40, right: 64 },
            onEvent,
        },
        ref
    ) {
        const containerRef = useRef<HTMLDivElement | null>(null);
        const onEventRef = useRef(onEvent);
        onEventRef.current = onEvent;

        const handlerRef = useRef<(cmd: Record<string, any>) => void>(() => {});

        useImperativeHandle(ref, () => ({
            sendCommand: (cmd) => handlerRef.current(cmd),
        }));

        useEffect(() => {
            let disposed = false;
            let map: any = null;
            let maplibreglRef: any = null;
            let ready = false;
            let pending: Record<string, any>[] = [];
            let busMarkers: any[] = [];
            let userMarker: any = null;
            let stopPinMarker: any = null;
            let hasActiveRoute = false;
            let fellBackToRaster = false;
            let vectorLoadedAnyTile = false;
            let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

            // Keep latest GeoJSON state so style fallback preserves overlays
            let lastStops: any = EMPTY_FC;
            let lastUp: any[] = [];
            let lastDown: any[] = [];
            let lastRouteStops: any[] = [];
            let lastDirection: string = 'BOTH';
            let lastSelectedStop: { lng: number; lat: number } | null = null;
            let lastWalkPath: any = EMPTY_FC;

            const ensureLayers = () => {
                if (!map) return;
                if (!map.getSource('bbox-stops')) {
                    map.addSource('bbox-stops', { type: 'geojson', data: lastStops });
                }
                if (!map.getSource('route-down')) {
                    map.addSource('route-down', {
                        type: 'geojson',
                        data: { type: 'FeatureCollection', features: lastDown },
                    });
                }
                if (!map.getSource('route-up')) {
                    map.addSource('route-up', {
                        type: 'geojson',
                        data: { type: 'FeatureCollection', features: lastUp },
                    });
                }
                if (!map.getSource('route-stops')) {
                    map.addSource('route-stops', {
                        type: 'geojson',
                        data: { type: 'FeatureCollection', features: lastRouteStops },
                    });
                }
                if (!map.getSource('selected-stop')) {
                    map.addSource('selected-stop', {
                        type: 'geojson',
                        data: lastSelectedStop
                            ? {
                                  type: 'FeatureCollection',
                                  features: [
                                      {
                                          type: 'Feature',
                                          geometry: {
                                              type: 'Point',
                                              coordinates: [lastSelectedStop.lng, lastSelectedStop.lat],
                                          },
                                          properties: {},
                                      },
                                  ],
                              }
                            : EMPTY_FC,
                    });
                }

                if (!map.getSource('walk-path')) {
                    map.addSource('walk-path', { type: 'geojson', data: lastWalkPath });
                }
                if (!map.getLayer('walk-path-casing')) {
                    map.addLayer({
                        id: 'walk-path-casing',
                        type: 'line',
                        source: 'walk-path',
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': '#FFFFFF', 'line-width': 6, 'line-opacity': 0.9 },
                    });
                }
                if (!map.getLayer('walk-path-line')) {
                    map.addLayer({
                        id: 'walk-path-line',
                        type: 'line',
                        source: 'walk-path',
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: {
                            'line-color': '#2563EB',
                            'line-width': 3.5,
                            'line-dasharray': [1.6, 1.8],
                        },
                    });
                }
                if (!map.getLayer('route-down-casing')) {
                    map.addLayer({
                        id: 'route-down-casing',
                        type: 'line',
                        source: 'route-down',
                        layout: {
                            'line-join': 'round',
                            'line-cap': 'round',
                            visibility: lastDirection === 'UP' ? 'none' : 'visible',
                        },
                        paint: { 'line-color': '#FFFFFF', 'line-width': 6.5, 'line-opacity': 0.9 },
                    });
                }
                if (!map.getLayer('route-down-line')) {
                    map.addLayer({
                        id: 'route-down-line',
                        type: 'line',
                        source: 'route-down',
                        layout: {
                            'line-join': 'round',
                            'line-cap': 'round',
                            visibility: lastDirection === 'UP' ? 'none' : 'visible',
                        },
                        paint: { 'line-color': '#2D3748', 'line-width': 3.5, 'line-opacity': 0.9 },
                    });
                }
                if (!map.getLayer('route-up-casing')) {
                    map.addLayer({
                        id: 'route-up-casing',
                        type: 'line',
                        source: 'route-up',
                        layout: {
                            'line-join': 'round',
                            'line-cap': 'round',
                            visibility: lastDirection === 'DOWN' ? 'none' : 'visible',
                        },
                        paint: { 'line-color': '#FFFFFF', 'line-width': 7, 'line-opacity': 0.95 },
                    });
                }
                if (!map.getLayer('route-up-line')) {
                    map.addLayer({
                        id: 'route-up-line',
                        type: 'line',
                        source: 'route-up',
                        layout: {
                            'line-join': 'round',
                            'line-cap': 'round',
                            visibility: lastDirection === 'DOWN' ? 'none' : 'visible',
                        },
                        paint: { 'line-color': '#F43F5E', 'line-width': 4, 'line-opacity': 0.95 },
                    });
                }
                if (!map.getLayer('bbox-stops-glow')) {
                    map.addLayer({
                        id: 'bbox-stops-glow',
                        type: 'circle',
                        source: 'bbox-stops',
                        layout: { visibility: hasActiveRoute ? 'none' : 'visible' },
                        paint: {
                            'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3.5, 12, 6, 15, 10, 17, 13],
                            'circle-color': '#FF1744',
                            'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.25, 14, 0.4],
                            'circle-blur': 0.8,
                        },
                    });
                }
                if (!map.getLayer('bbox-stops-circle')) {
                    map.addLayer({
                        id: 'bbox-stops-circle',
                        type: 'circle',
                        source: 'bbox-stops',
                        layout: { visibility: hasActiveRoute ? 'none' : 'visible' },
                        paint: {
                            'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2, 12, 3.2, 15, 5.5, 17, 7],
                            'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.75, 12, 0.95, 14, 1],
                            'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 12, 0.9, 14, 1],
                            'circle-color': '#FF1744',
                            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 13, 1.5, 16, 2],
                            'circle-stroke-color': '#FFFFFF',
                        },
                    });
                }
                if (!map.getLayer('route-stops-circle')) {
                    map.addLayer({
                        id: 'route-stops-circle',
                        type: 'circle',
                        source: 'route-stops',
                        paint: {
                            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 0, 12.5, 2.2, 14, 3.2, 16, 4.5],
                            'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.5, 0.95],
                            'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.5, 1],
                            'circle-color': '#FFFFFF',
                            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 15, 1.8],
                            'circle-stroke-color': '#F43F5E',
                        },
                    });
                }
                if (!map.getLayer('selected-stop-ring')) {
                    map.addLayer({
                        id: 'selected-stop-ring',
                        type: 'circle',
                        source: 'selected-stop',
                        paint: {
                            'circle-radius': 10,
                            'circle-color': '#F43F5E',
                            'circle-opacity': 0.2,
                            'circle-stroke-width': 3,
                            'circle-stroke-color': '#F43F5E',
                        },
                    });
                }
            };

            const emitBbox = () => {
                if (!map) return;
                const b = map.getBounds();
                const bbox = [
                    b.getWest().toFixed(4),
                    b.getSouth().toFixed(4),
                    b.getEast().toFixed(4),
                    b.getNorth().toFixed(4),
                ].join(',');
                onEventRef.current({ type: 'bbox', zoom: map.getZoom(), bbox });
            };

            const clearBusMarkers = () => {
                busMarkers.forEach((m) => m.remove());
                busMarkers = [];
            };

            const fitFeatures = (features: any[]) => {
                let minLng = Infinity,
                    minLat = Infinity,
                    maxLng = -Infinity,
                    maxLat = -Infinity;
                features.forEach((f) => {
                    const g = f?.geometry;
                    if (!g) return;
                    const pts =
                        g.type === 'LineString'
                            ? g.coordinates
                            : g.type === 'Point'
                              ? [g.coordinates]
                              : [];
                    pts.forEach((pt: number[]) => {
                        if (!Array.isArray(pt) || pt.length < 2) return;
                        if (pt[0] < minLng) minLng = pt[0];
                        if (pt[0] > maxLng) maxLng = pt[0];
                        if (pt[1] < minLat) minLat = pt[1];
                        if (pt[1] > maxLat) maxLat = pt[1];
                    });
                });
                if (Number.isFinite(minLng)) {
                    map.fitBounds(
                        [
                            [minLng, minLat],
                            [maxLng, maxLat],
                        ],
                        { padding: fitPadding, maxZoom: 14.5, duration: 550 }
                    );
                }
            };

            const runCommand = (cmd: Record<string, any>) => {
                if (!cmd?.type) return;
                if (!ready || !map || !maplibreglRef) {
                    pending.push(cmd);
                    return;
                }
                ensureLayers();

                switch (cmd.type) {
                    case 'setStops':
                        lastStops = cmd.data || EMPTY_FC;
                        map.getSource('bbox-stops')?.setData(lastStops);
                        break;
                    case 'setRoute':
                        hasActiveRoute = true;
                        lastUp = cmd.upFeatures || [];
                        lastDown = cmd.downFeatures || [];
                        lastRouteStops = cmd.stopFeatures || [];
                        lastDirection = cmd.direction || 'BOTH';
                        map.getSource('route-up')?.setData({ type: 'FeatureCollection', features: lastUp });
                        map.getSource('route-down')?.setData({ type: 'FeatureCollection', features: lastDown });
                        map.getSource('route-stops')?.setData({
                            type: 'FeatureCollection',
                            features: lastRouteStops,
                        });
                        if (map.getLayer('bbox-stops-circle')) {
                            map.setLayoutProperty('bbox-stops-circle', 'visibility', 'none');
                        }
                        if (map.getLayer('bbox-stops-glow')) {
                            map.setLayoutProperty('bbox-stops-glow', 'visibility', 'none');
                        }
                        ['route-up-line', 'route-up-casing'].forEach((id) => {
                            if (map.getLayer(id)) {
                                map.setLayoutProperty(id, 'visibility', lastDirection === 'DOWN' ? 'none' : 'visible');
                            }
                        });
                        ['route-down-line', 'route-down-casing'].forEach((id) => {
                            if (map.getLayer(id)) {
                                map.setLayoutProperty(id, 'visibility', lastDirection === 'UP' ? 'none' : 'visible');
                            }
                        });
                        if (cmd.fit !== false) {
                            fitFeatures(lastUp.concat(lastDown));
                        }
                        break;
                    case 'setDirection':
                        lastDirection = cmd.direction || 'BOTH';
                        ['route-up-line', 'route-up-casing'].forEach((id) => {
                            if (map.getLayer(id)) {
                                map.setLayoutProperty(id, 'visibility', lastDirection === 'DOWN' ? 'none' : 'visible');
                            }
                        });
                        ['route-down-line', 'route-down-casing'].forEach((id) => {
                            if (map.getLayer(id)) {
                                map.setLayoutProperty(id, 'visibility', lastDirection === 'UP' ? 'none' : 'visible');
                            }
                        });
                        break;
                    case 'setLiveBuses': {
                        clearBusMarkers();
                        const buses: LiveVehicle[] = Array.isArray(cmd.buses) ? cmd.buses : [];
                        buses.forEach((b) => {
                            if (!Number.isFinite(b.longitude) || !Number.isFinite(b.latitude)) return;
                            const el = document.createElement('div');
                            el.className = 'openbmtc-bus-marker';

                            if (!b.halted) {
                                const pulse = document.createElement('div');
                                pulse.className = 'openbmtc-bus-pulse';
                                el.appendChild(pulse);
                            }

                            const rotor = document.createElement('div');
                            rotor.style.position = 'relative';
                            rotor.style.transform = `rotate(${Number.isFinite(b.bearing) ? b.bearing : 0}deg)`;

                            const arrow = document.createElement('div');
                            arrow.className = 'openbmtc-bus-arrow';
                            rotor.appendChild(arrow);

                            const body = document.createElement('div');
                            body.className = `openbmtc-bus-body ${b.halted ? 'halted' : 'moving'}`;
                            body.innerHTML =
                                '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="15" rx="2"/><path d="M4 11h16"/><path d="M8 18v3"/><path d="M16 18v3"/></svg>';
                            rotor.appendChild(body);
                            el.appendChild(rotor);

                            const label = document.createElement('div');
                            label.className = 'openbmtc-bus-label';
                            label.textContent = b.vehicle_no || '';
                            el.appendChild(label);

                            el.addEventListener('click', (e) => {
                                e.stopPropagation();
                                onEventRef.current({ type: 'busClick', vehicle: b });
                            });

                            const marker = new maplibreglRef.Marker({ element: el, anchor: 'center' })
                                .setLngLat([b.longitude, b.latitude])
                                .addTo(map);
                            busMarkers.push(marker);
                        });
                        break;
                    }
                    case 'setSelectedStop':
                        if (cmd.stop && Number.isFinite(cmd.stop.lng) && Number.isFinite(cmd.stop.lat)) {
                            lastSelectedStop = { lng: cmd.stop.lng, lat: cmd.stop.lat };
                            map.getSource('selected-stop')?.setData({
                                type: 'FeatureCollection',
                                features: [
                                    {
                                        type: 'Feature',
                                        geometry: {
                                            type: 'Point',
                                            coordinates: [lastSelectedStop.lng, lastSelectedStop.lat],
                                        },
                                        properties: {},
                                    },
                                ],
                            });
                            if (cmd.fly !== false) {
                                map.flyTo({
                                    center: [lastSelectedStop.lng, lastSelectedStop.lat],
                                    zoom: Math.max(map.getZoom(), 15),
                                    duration: 500,
                                });
                            }
                        } else {
                            lastSelectedStop = null;
                            map.getSource('selected-stop')?.setData(EMPTY_FC);
                        }
                        break;
                    case 'clearRoute':
                        hasActiveRoute = false;
                        lastUp = [];
                        lastDown = [];
                        lastRouteStops = [];
                        map.getSource('route-up')?.setData(EMPTY_FC);
                        map.getSource('route-down')?.setData(EMPTY_FC);
                        map.getSource('route-stops')?.setData(EMPTY_FC);
                        if (map.getLayer('bbox-stops-circle')) {
                            map.setLayoutProperty('bbox-stops-circle', 'visibility', 'visible');
                        }
                        if (map.getLayer('bbox-stops-glow')) {
                            map.setLayoutProperty('bbox-stops-glow', 'visibility', 'visible');
                        }
                        clearBusMarkers();
                        emitBbox();
                        break;
                    case 'setUserLocation':
                        if (Number.isFinite(cmd.lng) && Number.isFinite(cmd.lat)) {
                            if (!userMarker) {
                                const el = document.createElement('div');
                                el.className = 'openbmtc-user-dot-wrap';
                                el.innerHTML =
                                    '<div class="openbmtc-user-dot-halo"></div><div class="openbmtc-user-dot-core"></div>';
                                userMarker = new maplibreglRef.Marker({ element: el, anchor: 'center' })
                                    .setLngLat([cmd.lng, cmd.lat])
                                    .addTo(map);
                            } else {
                                userMarker.setLngLat([cmd.lng, cmd.lat]);
                            }
                            if (cmd.fly) {
                                map.flyTo({ center: [cmd.lng, cmd.lat], zoom: 15, duration: 550 });
                            }
                        }
                        break;
                    case 'setWalkContext': {
                        const user = cmd.user;
                        const stop = cmd.stop;
                        if (
                            user &&
                            stop &&
                            Number.isFinite(user.lng) &&
                            Number.isFinite(user.lat) &&
                            Number.isFinite(stop.lng) &&
                            Number.isFinite(stop.lat)
                        ) {
                            if (!userMarker) {
                                const el = document.createElement('div');
                                el.className = 'openbmtc-user-dot-wrap';
                                el.innerHTML =
                                    '<div class="openbmtc-user-dot-halo"></div><div class="openbmtc-user-dot-core"></div>';
                                userMarker = new maplibreglRef.Marker({ element: el, anchor: 'center' })
                                    .setLngLat([user.lng, user.lat])
                                    .addTo(map);
                            } else {
                                userMarker.setLngLat([user.lng, user.lat]);
                            }

                            if (!stopPinMarker) {
                                const pin = document.createElement('div');
                                pin.className = 'openbmtc-stop-pin';
                                pin.innerHTML =
                                    '<div class="openbmtc-stop-pin-head"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1F2937" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="15" rx="2"/><path d="M4 11h16"/><path d="M8 18v3"/><path d="M16 18v3"/></svg></div><div class="openbmtc-stop-pin-stem"></div>';
                                stopPinMarker = new maplibreglRef.Marker({
                                    element: pin,
                                    anchor: 'bottom',
                                })
                                    .setLngLat([stop.lng, stop.lat])
                                    .addTo(map);
                            } else {
                                stopPinMarker.setLngLat([stop.lng, stop.lat]);
                            }

                            const coords: [number, number][] =
                                Array.isArray(cmd.path) && cmd.path.length >= 2
                                    ? cmd.path
                                    : [
                                          [user.lng, user.lat],
                                          [stop.lng, stop.lat],
                                      ];
                            lastWalkPath = {
                                type: 'FeatureCollection',
                                features: [
                                    {
                                        type: 'Feature',
                                        geometry: { type: 'LineString', coordinates: coords },
                                        properties: {},
                                    },
                                ],
                            };
                            map.getSource('walk-path')?.setData(lastWalkPath);

                            if (cmd.fit !== false) {
                                let minLng = Infinity;
                                let maxLng = -Infinity;
                                let minLat = Infinity;
                                let maxLat = -Infinity;
                                coords.concat([[user.lng, user.lat], [stop.lng, stop.lat]]).forEach((pt) => {
                                    if (pt[0] < minLng) minLng = pt[0];
                                    if (pt[0] > maxLng) maxLng = pt[0];
                                    if (pt[1] < minLat) minLat = pt[1];
                                    if (pt[1] > maxLat) maxLat = pt[1];
                                });
                                if (Number.isFinite(minLng)) {
                                    map.fitBounds(
                                        [
                                            [minLng, minLat],
                                            [maxLng, maxLat],
                                        ],
                                        { padding: fitPadding, maxZoom: 16.5, duration: 550 }
                                    );
                                }
                            }
                        }
                        break;
                    }
                    case 'clearWalkContext':
                        lastWalkPath = EMPTY_FC;
                        map.getSource('walk-path')?.setData(EMPTY_FC);
                        if (stopPinMarker) {
                            stopPinMarker.remove();
                            stopPinMarker = null;
                        }
                        break;
                    case 'zoomIn':
                        map.zoomIn({ duration: 250 });
                        break;
                    case 'zoomOut':
                        map.zoomOut({ duration: 250 });
                        break;
                }
            };

            handlerRef.current = runCommand;

            ensureMapLibreAssets()
                .then((maplibregl) => {
                    if (disposed || !containerRef.current) return;
                    maplibreglRef = maplibregl;

                    map = new maplibregl.Map({
                        container: containerRef.current,
                        style: LIBERTY_STYLE,
                        center: initialCenter,
                        zoom: initialZoom,
                        attributionControl: false,
                    });

                    map.addControl(
                        new maplibregl.AttributionControl({ compact: true }),
                        'bottom-left'
                    );

                    const onInit = () => {
                        if (ready || disposed) return;
                        ready = true;
                        ensureLayers();
                        onEventRef.current({ type: 'ready' });
                        emitBbox();
                        const queue = pending;
                        pending = [];
                        queue.forEach(runCommand);
                    };

                    map.on('style.load', () => {
                        if (!ready) {
                            onInit();
                        } else {
                            // Re-attach custom layers after raster style fallback
                            ensureLayers();
                        }
                    });
                    map.on('load', onInit);

                    map.on('data', (e: any) => {
                        if (e?.dataType === 'source' && e?.sourceId === 'openmaptiles' && e?.isSourceLoaded) {
                            vectorLoadedAnyTile = true;
                            if (fallbackTimer) {
                                clearTimeout(fallbackTimer);
                                fallbackTimer = null;
                            }
                        }
                    });

                    // Automatic fallback to Carto Voyager raster tiles if vector tiles/workers are blocked (e.g. strict browser privacy)
                    fallbackTimer = setTimeout(() => {
                        if (!disposed && map && !vectorLoadedAnyTile && !fellBackToRaster) {
                            fellBackToRaster = true;
                            map.setStyle(CARTO_FALLBACK_STYLE);
                        }
                    }, 4500);

                    map.on('error', (e: any) => {
                        const msg = String(e?.error?.message || '');
                        if (
                            !fellBackToRaster &&
                            /worker|openfreemap|style|pbf|fetch/i.test(msg)
                        ) {
                            fellBackToRaster = true;
                            map.setStyle(CARTO_FALLBACK_STYLE);
                        }
                    });

                    ['bbox-stops-circle', 'route-stops-circle'].forEach((layerId) => {
                        map.on('mouseenter', layerId, () => {
                            map.getCanvas().style.cursor = 'pointer';
                        });
                        map.on('mouseleave', layerId, () => {
                            map.getCanvas().style.cursor = '';
                        });
                        map.on('click', layerId, (e: any) => {
                            const f = e?.features?.[0];
                            if (!f) return;
                            const coords = f.geometry?.coordinates;
                            onEventRef.current({
                                type: 'stopClick',
                                stop: {
                                    ...f.properties,
                                    lng: coords ? coords[0] : null,
                                    lat: coords ? coords[1] : null,
                                },
                            });
                        });
                    });

                    map.on('click', (e: any) => {
                        if (!map.getLayer('bbox-stops-circle') && !map.getLayer('route-stops-circle')) {
                            onEventRef.current({ type: 'mapClick' });
                            return;
                        }
                        const layers = ['bbox-stops-circle', 'route-stops-circle'].filter((id) =>
                            map.getLayer(id)
                        );
                        const hits = map.queryRenderedFeatures(e.point, { layers });
                        if (!hits || hits.length === 0) {
                            onEventRef.current({ type: 'mapClick' });
                        }
                    });

                    map.on('moveend', () => {
                        if (!hasActiveRoute) emitBbox();
                    });
                })
                .catch((err) => {
                    console.error('Failed to load MapLibre:', err);
                    onEventRef.current({ type: 'error', message: 'Failed to load map library' });
                });

            return () => {
                disposed = true;
                if (fallbackTimer) clearTimeout(fallbackTimer);
                clearBusMarkers();
                if (userMarker) userMarker.remove();
                if (stopPinMarker) stopPinMarker.remove();
                if (map) map.remove();
            };
        }, []);

        return (
            <div
                ref={containerRef}
                style={{
                    width: '100%',
                    height: '100%',
                    backgroundColor: '#F7F4EF',
                    ['--openbmtc-attrib-bottom' as any]: `${attributionBottom}px`,
                }}
            />
        );
    }
);
