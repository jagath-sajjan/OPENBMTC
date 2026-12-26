export function buildTransitMapHtml(initialCenter: [number, number] = [77.5714, 12.9775]): string {
  const [lng, lat] = initialCenter;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #F7F4EF;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .maplibregl-ctrl-bottom-left {
      left: 10px;
      bottom: 76px;
    }
    .maplibregl-ctrl-attrib {
      font-size: 9px !important;
      background: rgba(250, 248, 245, 0.85) !important;
      border-radius: 6px !important;
    }
    .bus-marker {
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
    .bus-pulse {
      position: absolute;
      width: 34px;
      height: 34px;
      border-radius: 17px;
      background: rgba(16, 185, 129, 0.28);
      animation: busPulse 1.8s ease-out infinite;
      pointer-events: none;
    }
    @keyframes busPulse {
      0% { transform: scale(0.75); opacity: 0.9; }
      100% { transform: scale(1.35); opacity: 0; }
    }
    .bus-body {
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
    .bus-body.moving { background: #10B981; }
    .bus-body.halted { background: #F59E0B; }
    .bus-arrow {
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
    .bus-label {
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
      letter-spacing: 0.2px;
    }
    .user-dot-wrap {
      width: 22px;
      height: 22px;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }
    .user-dot-halo {
      position: absolute;
      width: 22px;
      height: 22px;
      border-radius: 11px;
      background: rgba(37, 99, 235, 0.22);
    }
    .user-dot-core {
      width: 12px;
      height: 12px;
      border-radius: 6px;
      background: #2563EB;
      border: 2.5px solid #FFFFFF;
      box-shadow: 0 1px 4px rgba(0,0,0,0.3);
      position: relative;
      z-index: 2;
    }
    .stop-popup {
      font-size: 12px;
      font-weight: 600;
      color: #1F2937;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    (function () {
      const CHANNEL = 'openbmtc-map';
      const emptyFC = { type: 'FeatureCollection', features: [] };

      function postToHost(payload) {
        const msg = JSON.stringify(Object.assign({ channel: CHANNEL }, payload));
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(msg);
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage(msg, '*');
        }
      }

      const map = new maplibregl.Map({
        container: 'map',
        style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [${lng}, ${lat}],
        zoom: 13.5,
        attributionControl: false,
      });
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

      let mapReady = false;
      let pendingCommands = [];
      let busMarkers = [];
      let userMarker = null;
      let selectedStopCoord = null;
      let hasActiveRoute = false;

      function ensureSourcesAndLayers() {
        if (!map.getSource('bbox-stops')) {
          map.addSource('bbox-stops', { type: 'geojson', data: emptyFC });
        }
        if (!map.getSource('route-down')) {
          map.addSource('route-down', { type: 'geojson', data: emptyFC });
        }
        if (!map.getSource('route-up')) {
          map.addSource('route-up', { type: 'geojson', data: emptyFC });
        }
        if (!map.getSource('route-stops')) {
          map.addSource('route-stops', { type: 'geojson', data: emptyFC });
        }
        if (!map.getSource('selected-stop')) {
          map.addSource('selected-stop', { type: 'geojson', data: emptyFC });
        }

        if (!map.getLayer('route-down-casing')) {
          map.addLayer({
            id: 'route-down-casing',
            type: 'line',
            source: 'route-down',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#FFFFFF', 'line-width': 6.5, 'line-opacity': 0.9 },
          });
        }
        if (!map.getLayer('route-down-line')) {
          map.addLayer({
            id: 'route-down-line',
            type: 'line',
            source: 'route-down',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#2D3748', 'line-width': 3.5, 'line-opacity': 0.9 },
          });
        }
        if (!map.getLayer('route-up-casing')) {
          map.addLayer({
            id: 'route-up-casing',
            type: 'line',
            source: 'route-up',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#FFFFFF', 'line-width': 7, 'line-opacity': 0.95 },
          });
        }
        if (!map.getLayer('route-up-line')) {
          map.addLayer({
            id: 'route-up-line',
            type: 'line',
            source: 'route-up',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#F43F5E', 'line-width': 4, 'line-opacity': 0.95 },
          });
        }
        if (!map.getLayer('bbox-stops-glow')) {
          map.addLayer({
            id: 'bbox-stops-glow',
            type: 'circle',
            source: 'bbox-stops',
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
      }

      function emitBbox() {
        const b = map.getBounds();
        const bbox = [
          b.getWest().toFixed(4),
          b.getSouth().toFixed(4),
          b.getEast().toFixed(4),
          b.getNorth().toFixed(4),
        ].join(',');
        postToHost({ type: 'bbox', zoom: map.getZoom(), bbox: bbox });
      }

      function clearBusMarkers() {
        busMarkers.forEach((m) => m.remove());
        busMarkers = [];
      }

      function fitFeaturesBounds(features) {
        let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
        features.forEach((f) => {
          const geom = f && f.geometry;
          if (!geom) return;
          const pts = geom.type === 'LineString' ? geom.coordinates : geom.type === 'Point' ? [geom.coordinates] : [];
          pts.forEach((pt) => {
            if (!Array.isArray(pt) || pt.length < 2) return;
            if (pt[0] < minLng) minLng = pt[0];
            if (pt[0] > maxLng) maxLng = pt[0];
            if (pt[1] < minLat) minLat = pt[1];
            if (pt[1] > maxLat) maxLat = pt[1];
          });
        });
        if (Number.isFinite(minLng)) {
          map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
            padding: { top: 120, bottom: 210, left: 40, right: 64 },
            maxZoom: 14.5,
            duration: 600,
          });
        }
      }

      function handleCommand(cmd) {
        if (!cmd || !cmd.type) return;
        if (!mapReady) {
          pendingCommands.push(cmd);
          return;
        }
        ensureSourcesAndLayers();

        switch (cmd.type) {
          case 'setStops': {
            const src = map.getSource('bbox-stops');
            if (src) src.setData(cmd.data || emptyFC);
            break;
          }
          case 'setRoute': {
            hasActiveRoute = true;
            const upFeatures = cmd.upFeatures || [];
            const downFeatures = cmd.downFeatures || [];
            const stopFeatures = cmd.stopFeatures || [];
            map.getSource('route-up').setData({ type: 'FeatureCollection', features: upFeatures });
            map.getSource('route-down').setData({ type: 'FeatureCollection', features: downFeatures });
            map.getSource('route-stops').setData({ type: 'FeatureCollection', features: stopFeatures });
            map.setLayoutProperty('bbox-stops-circle', 'visibility', 'none');
            if (map.getLayer('bbox-stops-glow')) {
              map.setLayoutProperty('bbox-stops-glow', 'visibility', 'none');
            }
            const dir = cmd.direction || 'BOTH';
            ['route-up-line', 'route-up-casing'].forEach((id) => {
              if (map.getLayer(id)) {
                map.setLayoutProperty(id, 'visibility', dir === 'DOWN' ? 'none' : 'visible');
              }
            });
            ['route-down-line', 'route-down-casing'].forEach((id) => {
              if (map.getLayer(id)) {
                map.setLayoutProperty(id, 'visibility', dir === 'UP' ? 'none' : 'visible');
              }
            });
            if (cmd.fit !== false) {
              fitFeaturesBounds(upFeatures.concat(downFeatures));
            }
            break;
          }
          case 'setDirection': {
            const dir = cmd.direction || 'BOTH';
            ['route-up-line', 'route-up-casing'].forEach((id) => {
              if (map.getLayer(id)) {
                map.setLayoutProperty(id, 'visibility', dir === 'DOWN' ? 'none' : 'visible');
              }
            });
            ['route-down-line', 'route-down-casing'].forEach((id) => {
              if (map.getLayer(id)) {
                map.setLayoutProperty(id, 'visibility', dir === 'UP' ? 'none' : 'visible');
              }
            });
            break;
          }
          case 'setLiveBuses': {
            clearBusMarkers();
            const buses = Array.isArray(cmd.buses) ? cmd.buses : [];
            buses.forEach((b) => {
              if (!Number.isFinite(b.longitude) || !Number.isFinite(b.latitude)) return;
              const el = document.createElement('div');
              el.className = 'bus-marker';

              if (!b.halted) {
                const pulse = document.createElement('div');
                pulse.className = 'bus-pulse';
                el.appendChild(pulse);
              }

              const rotor = document.createElement('div');
              rotor.style.position = 'relative';
              rotor.style.transform = 'rotate(' + (Number.isFinite(b.bearing) ? b.bearing : 0) + 'deg)';

              const arrow = document.createElement('div');
              arrow.className = 'bus-arrow';
              rotor.appendChild(arrow);

              const body = document.createElement('div');
              body.className = 'bus-body ' + (b.halted ? 'halted' : 'moving');
              body.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="15" rx="2"/><path d="M4 11h16"/><path d="M8 18v3"/><path d="M16 18v3"/></svg>';
              rotor.appendChild(body);
              el.appendChild(rotor);

              const label = document.createElement('div');
              label.className = 'bus-label';
              label.textContent = b.vehicle_no || '';
              el.appendChild(label);

              el.addEventListener('click', (e) => {
                e.stopPropagation();
                postToHost({ type: 'busClick', vehicle: b });
              });

              const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
                .setLngLat([b.longitude, b.latitude])
                .addTo(map);
              busMarkers.push(marker);
            });
            break;
          }
          case 'setSelectedStop': {
            if (cmd.stop && Number.isFinite(cmd.stop.lng) && Number.isFinite(cmd.stop.lat)) {
              selectedStopCoord = [cmd.stop.lng, cmd.stop.lat];
              map.getSource('selected-stop').setData({
                type: 'FeatureCollection',
                features: [{
                  type: 'Feature',
                  geometry: { type: 'Point', coordinates: selectedStopCoord },
                  properties: {},
                }],
              });
              if (cmd.fly !== false) {
                map.flyTo({ center: selectedStopCoord, zoom: Math.max(map.getZoom(), 15), duration: 500 });
              }
            } else {
              selectedStopCoord = null;
              map.getSource('selected-stop').setData(emptyFC);
            }
            break;
          }
          case 'clearRoute': {
            hasActiveRoute = false;
            map.getSource('route-up').setData(emptyFC);
            map.getSource('route-down').setData(emptyFC);
            map.getSource('route-stops').setData(emptyFC);
            map.setLayoutProperty('bbox-stops-circle', 'visibility', 'visible');
            if (map.getLayer('bbox-stops-glow')) {
              map.setLayoutProperty('bbox-stops-glow', 'visibility', 'visible');
            }
            clearBusMarkers();
            emitBbox();
            break;
          }
          case 'setUserLocation': {
            if (cmd.lng !== undefined && cmd.lat !== undefined) {
              if (!userMarker) {
                const el = document.createElement('div');
                el.className = 'user-dot-wrap';
                el.innerHTML = '<div class="user-dot-halo"></div><div class="user-dot-core"></div>';
                userMarker = new maplibregl.Marker({ element: el, anchor: 'center' })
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
          }
          case 'flyTo': {
            if (Number.isFinite(cmd.lng) && Number.isFinite(cmd.lat)) {
              map.flyTo({ center: [cmd.lng, cmd.lat], zoom: cmd.zoom || 14.5, duration: 500 });
            }
            break;
          }
          case 'zoomIn': map.zoomIn({ duration: 250 }); break;
          case 'zoomOut': map.zoomOut({ duration: 250 }); break;
        }
      }

      function initMap() {
        if (mapReady) return;
        mapReady = true;
        ensureSourcesAndLayers();

        ['bbox-stops-circle', 'route-stops-circle'].forEach((layerId) => {
          map.on('mouseenter', layerId, () => { map.getCanvas().style.cursor = 'pointer'; });
          map.on('mouseleave', layerId, () => { map.getCanvas().style.cursor = ''; });
          map.on('click', layerId, (e) => {
            const f = e.features && e.features[0];
            if (!f) return;
            const coords = f.geometry && f.geometry.coordinates;
            postToHost({
              type: 'stopClick',
              stop: Object.assign({}, f.properties, {
                lng: coords ? coords[0] : null,
                lat: coords ? coords[1] : null,
              }),
            });
          });
        });

        map.on('click', (e) => {
          const hits = map.queryRenderedFeatures(e.point, {
            layers: ['bbox-stops-circle', 'route-stops-circle'],
          });
          if (!hits || hits.length === 0) {
            postToHost({ type: 'mapClick' });
          }
        });

        map.on('moveend', () => {
          if (!hasActiveRoute) emitBbox();
        });

        postToHost({ type: 'ready' });
        emitBbox();
        pendingCommands.forEach(handleCommand);
        pendingCommands = [];
      }

      map.on('style.load', initMap);
      map.on('load', initMap);
      map.on('idle', initMap);
      map.on('error', (e) => {
        if (e && e.error) {
          postToHost({ type: 'error', message: String(e.error.message || e.error) });
        }
      });

      function onMessageEvent(event) {
        try {
          const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
          if (data && data.channel === CHANNEL) {
            handleCommand(data);
          }
        } catch (e) {}
      }

      window.addEventListener('message', onMessageEvent);
      document.addEventListener('message', onMessageEvent);
    })();
  </script>
</body>
</html>`;
}
