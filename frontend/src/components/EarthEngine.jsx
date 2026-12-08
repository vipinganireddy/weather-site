import React, { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Map as MapLibreMap, Marker, config, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getSolarAltitudeDeg, getSubsolarPoint, normalizeLon } from '../utils/solarTerminator';
import { registerDayNightProtocol } from '../utils/dayNightProtocol';
import { registerNightlightsProtocol } from '../utils/nightlightsProtocol';
import { resolveLandingCamera } from '../utils/flightProfile';
import {
  OPENFREEMAP_GLYPHS,
  OPENFREEMAP_SOURCE_URL,
  OPENFREEMAP_SOURCE_ID,
  FIRST_CARTOGRAPHY_LAYER_ID,
  buildVectorCartographyLayers,
  syncVectorCartographyVisibility,
} from '../utils/vectorCartography';

if (typeof window !== 'undefined') {
  try {
    if (maplibreWorkerUrl) {
      setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
    }
  } catch {
    // Ignore worker URL setup issues
  }
  config.MAX_PARALLEL_IMAGE_REQUESTS = 16;
  registerDayNightProtocol();
  registerNightlightsProtocol();
}

const HOME_ZOOM = 2.05;
const HOME_LAT = 16;
const HOME_PITCH = 0;

function getResponsiveHomeFraming(w, h) {
  const vw = typeof w === 'number' && w > 0 ? w : typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof h === 'number' && h > 0 ? h : typeof window !== 'undefined' ? window.innerHeight : 720;
  const isPortrait = vw < vh;
  if (vw < 400) {
    return { zoom: 1.4, lat: isPortrait ? 10 : 14, pitch: HOME_PITCH };
  }
  if (vw < 640) {
    return { zoom: 1.54, lat: isPortrait ? 11 : 14, pitch: HOME_PITCH };
  }
  if (vw < 1024) {
    return { zoom: vw < 780 ? 1.72 : 1.9, lat: isPortrait ? 12 : 16, pitch: HOME_PITCH };
  }
  return { zoom: HOME_ZOOM, lat: HOME_LAT, pitch: HOME_PITCH };
}

function getTerminatorHomeLon() {
  try {
    return normalizeLon(getSubsolarPoint().sunLon - 65);
  } catch {
    return 55.2708;
  }
}
const ORBIT_DEG_PER_SEC = 0.46;
const ORBIT_RAMP_SEC = 2.0;
const ORBIT_START_DELAY_MS = 350;
const ORBIT_SCROLL_RESUME_MS = 250;
const FLIGHT_HEAVY_DETAIL_LAYERS = [
  '3d-buildings',
  'border-district',
  'label-district',
  'label-town',
  'label-village',
  'label-neighborhood',
];

const ORBITAL_SAT_PAINT = {
  brightnessMin: 0.0,
  brightnessMax: 0.89,
  contrast: -0.09,
  saturation: -0.26,
};

const DAY_SAT_PAINT = {
  brightnessMin: 0.0,
  brightnessMax: 0.91,
  contrast: -0.08,
  saturation: -0.22,
};

const NIGHT_SAT_PAINT = {
  brightnessMin: 0.0,
  brightnessMax: 0.86,
  contrast: -0.08,
  saturation: -0.24,
};

/** @type {import('maplibre-gl').ExpressionSpecification} */
const BUILDING_HEIGHT_EXPR = ['coalesce', ['get', 'render_height'], ['get', 'height'], 12];
/** @type {import('maplibre-gl').ExpressionSpecification} */
const BUILDING_BASE_EXPR = ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0];

/** @type {import('maplibre-gl').DataDrivenPropertyValueSpecification<string>} */
const DAY_BUILDINGS_COLOR = [
  'interpolate',
  ['linear'],
  BUILDING_HEIGHT_EXPR,
  0,
  '#1e293b',
  40,
  '#475569',
  120,
  '#94a3b8',
  250,
  '#cbd5e1',
];

/** @type {import('maplibre-gl').DataDrivenPropertyValueSpecification<string>} */
const NIGHT_BUILDINGS_COLOR = [
  'interpolate',
  ['linear'],
  BUILDING_HEIGHT_EXPR,
  0,
  '#0f172a',
  60,
  '#1e293b',
  200,
  '#334155',
];

/** @type {import('maplibre-gl').LightSpecification} */
const DAY_LIGHT = {
  anchor: 'viewport',
  color: '#fffaf0',
  intensity: 0.45,
  position: [1.5, 225, 32],
};

/** @type {import('maplibre-gl').LightSpecification} */
const NIGHT_LIGHT = {
  anchor: 'viewport',
  color: '#93c5fd',
  intensity: 0.35,
  position: [1.5, 225, 35],
};

const SILKY_CUBIC_EASING = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function setMapInteractions(map, enabled) {
  if (!map) return;
  const toggleHandlers = [
    map.dragPan,
    map.scrollZoom,
    map.touchZoomRotate,
    map.touchPitch,
    map.boxZoom,
    map.keyboard,
  ];
  for (const h of toggleHandlers) {
    if (!h) continue;
    if (enabled) h.enable();
    else h.disable();
  }
  // Keep North-up orientation & disable native double-click zoom
  map.dragRotate?.disable();
  map.touchZoomRotate?.disableRotation?.();
  map.keyboard?.disableRotation?.();
  map.doubleClickZoom?.disable();
}

/**
 * @typedef {{
 *   initialLocation?: any,
 *   mode?: 'home' | 'dashboard' | 'satellite',
 *   isDiving?: boolean,
 *   lat?: number,
 *   lon?: number,
 *   locationType?: string,
 *   placeType?: string | null,
 *   targetZoom?: number | null,
 *   targetPitch?: number | null,
 *   isDay?: number | null,
 *   flightNonce?: number,
 *   flightDuration?: number,
 *   flightCurve?: number,
 *   flightDistKm?: number | null,
 *   radarVisible?: boolean,
 *   radarTileUrl?: string | null,
 *   labelsVisible?: boolean,
 *   buildingsVisible?: boolean,
 *   orbitActive?: boolean,
 *   inspectPoint?: { lat: number, lon: number } | null,
 *   onZoomChange?: (z: number) => void,
 *   onInspectPoint?: (pt: { lat: number, lon: number, x: number, y: number }) => void,
 *   onSatelliteInteract?: () => void,
 *   onFlightComplete?: (flightType: string) => void,
 * }} EarthEngineProps
 */

/** @type {import('react').ForwardRefExoticComponent<EarthEngineProps & import('react').RefAttributes<any>>} */
const EarthEngineInner = forwardRef(function EarthEngineInner(
  {
    initialLocation = null,
    mode = 'home', // 'home' | 'dashboard' | 'satellite'
    isDiving = false,
    lat = HOME_LAT,
    lon = 55.2708,
    locationType = 'City',
    placeType = null,
    targetZoom = null,
    targetPitch = null,
    isDay = null,
    flightNonce = 0,
    flightDuration = 2800,
    flightCurve = 1.35,
    flightDistKm = null,
    radarVisible = false,
    radarTileUrl = null,
    labelsVisible = true,
    buildingsVisible = true,
    orbitActive = true,
    inspectPoint = null,
    onZoomChange = undefined,
    onInspectPoint = undefined,
    onSatelliteInteract = undefined,
    onFlightComplete = undefined,
  },
  ref
) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const mapReadyRef = useRef(false);
  const orbitActiveRef = useRef(orbitActive);
  const pendingFlightRef = useRef(null);

  const [isGlobeReady, setIsGlobeReady] = useState(false);

  // Strict camera mutex: 'orbit' | 'flying' | 'aerial' | 'satellite'
  const cameraStateRef = useRef(initialLocation ? 'aerial' : 'orbit');
  const spinRafRef = useRef(null);
  const aerialRafRef = useRef(null);
  const orbitDelayTimerRef = useRef(null);
  const scrollResumeTimerRef = useRef(null);
  const isScrollingRef = useRef(false);
  const terrainActiveRef = useRef(false);
  const aerialStateRef = useRef({
    bearing: 0,
    elapsedSec: 0,
  });
  const flightIdRef = useRef(0);
  const flightFallbackTimerRef = useRef(null);
  const flightRestoreTimerRef = useRef(null);
  const modeRef = useRef(mode);
  const isDivingRef = useRef(isDiving);
  const initialHomeFrame = getResponsiveHomeFraming();
  const homeFrameRef = useRef(initialHomeFrame);
  const coordsRef = useRef({ lat: Number(lat), lon: Number(lon) });
  const initialCamera = resolveLandingCamera(
    initialLocation || { placeType: placeType || locationType, type: locationType, targetZoom, targetPitch }
  );
  const landingRef = useRef({
    lat: Number(initialLocation ? initialLocation.lat : lat),
    lon: Number(initialLocation ? initialLocation.lon : lon),
    zoom: initialCamera.zoom,
    pitch: initialCamera.pitch,
  });
  const locTypeRef = useRef(placeType || locationType);
  const targetCamRef = useRef({ targetZoom, targetPitch });
  const isDayRef = useRef(isDay);
  const radarVisibleRef = useRef(radarVisible);
  const labelsVisibleRef = useRef(labelsVisible);
  const buildingsVisibleRef = useRef(buildingsVisible);
  const prevBuildingsVisibleRef = useRef(buildingsVisible);
  const prevRadarVisibleRef = useRef(radarVisible);
  const initialLocationRef = useRef(initialLocation);
  const prevTargetRef = useRef({
    mode: initialLocation ? 'dashboard' : 'home',
    isDiving: false,
    lat: initialLocation ? Number(initialLocation.lat) : HOME_LAT,
    lon: initialLocation ? Number(initialLocation.lon) : Number(lon),
    flightNonce: 0,
  });

  // Double-buffered RainViewer raster swap state
  const radarSwapRef = useRef({
    activeSlot: 'a',
    activeUrl: null,
    swapSeq: 0,
    fallbackTimer: null,
    sourceDataHandler: null,
  });

  const onZoomChangeRef = useRef(onZoomChange);
  const onInspectPointRef = useRef(onInspectPoint);
  const onSatelliteInteractRef = useRef(onSatelliteInteract);
  const onFlightCompleteRef = useRef(onFlightComplete);
  const inspectMarkerRef = useRef(null);
  const lastDblClickMsRef = useRef(0);
  const singleClickDismissTimerRef = useRef(null);

  useEffect(() => {
    modeRef.current = mode;
    isDivingRef.current = isDiving;
    coordsRef.current = { lat: Number(lat), lon: Number(lon) };
    locTypeRef.current = placeType || locationType;
    targetCamRef.current = { targetZoom, targetPitch };
    const resolvedLandingNow = resolveLandingCamera({
      placeType: placeType || locationType,
      type: locationType,
      targetZoom,
      targetPitch,
    });
    landingRef.current = {
      lat: Number(lat),
      lon: Number(lon),
      zoom: resolvedLandingNow.zoom,
      pitch: resolvedLandingNow.pitch,
    };
    isDayRef.current = isDay;
    radarVisibleRef.current = radarVisible;
    labelsVisibleRef.current = labelsVisible;
    buildingsVisibleRef.current = buildingsVisible;
    orbitActiveRef.current = orbitActive;
    onZoomChangeRef.current = onZoomChange;
    onInspectPointRef.current = onInspectPoint;
    onSatelliteInteractRef.current = onSatelliteInteract;
    onFlightCompleteRef.current = onFlightComplete;
  }, [
    mode,
    isDiving,
    lat,
    lon,
    placeType,
    locationType,
    targetZoom,
    targetPitch,
    isDay,
    radarVisible,
    labelsVisible,
    buildingsVisible,
    orbitActive,
    onZoomChange,
    onInspectPoint,
    onSatelliteInteract,
    onFlightComplete,
  ]);

  const stopSpin = useCallback(() => {
    if (spinRafRef.current !== null) {
      cancelAnimationFrame(spinRafRef.current);
      spinRafRef.current = null;
    }
  }, []);

  const stopAerialOrbit = useCallback(() => {
    if (orbitDelayTimerRef.current !== null) {
      clearTimeout(orbitDelayTimerRef.current);
      orbitDelayTimerRef.current = null;
    }
    if (aerialRafRef.current !== null) {
      cancelAnimationFrame(aerialRafRef.current);
      aerialRafRef.current = null;
    }
  }, []);

  const startSpin = useCallback(() => {
    if (
      spinRafRef.current !== null ||
      !mapReadyRef.current ||
      cameraStateRef.current !== 'orbit' ||
      modeRef.current !== 'home' ||
      !mapRef.current
    ) {
      return;
    }

    let lastTime = performance.now();
    const tick = (now) => {
      if (
        cameraStateRef.current !== 'orbit' ||
        modeRef.current !== 'home' ||
        !mapReadyRef.current ||
        !mapRef.current ||
        document.hidden
      ) {
        spinRafRef.current = null;
        return;
      }

      const dt = Math.min(Math.max(now - lastTime, 1), 50);
      lastTime = now;

      const cur = mapRef.current.getCenter();
      let nextLng = cur.lng + dt * 0.0042;
      if (nextLng > 180) nextLng -= 360;
      const hf = homeFrameRef.current;
      mapRef.current.jumpTo({
        center: [nextLng, hf.lat],
        pitch: hf.pitch,
        bearing: 0,
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      spinRafRef.current = requestAnimationFrame(tick);
    };

    spinRafRef.current = requestAnimationFrame(tick);
  }, []);

  const startAerialOrbit = useCallback(() => {
    if (
      aerialRafRef.current !== null ||
      !mapReadyRef.current ||
      !mapRef.current ||
      modeRef.current !== 'dashboard' ||
      isDivingRef.current ||
      isScrollingRef.current ||
      !orbitActiveRef.current ||
      cameraStateRef.current !== 'aerial' ||
      document.hidden
    ) {
      return;
    }

    let lastTime = performance.now();
    const tick = (now) => {
      if (
        !mapReadyRef.current ||
        !mapRef.current ||
        modeRef.current !== 'dashboard' ||
        isDivingRef.current ||
        isScrollingRef.current ||
        !orbitActiveRef.current ||
        cameraStateRef.current !== 'aerial' ||
        document.hidden
      ) {
        aerialRafRef.current = null;
        return;
      }

      const dtSec = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.05);
      lastTime = now;

      const st = aerialStateRef.current;
      st.elapsedSec += dtSec;
      const ramp = Math.min(1, st.elapsedSec / ORBIT_RAMP_SEC);
      const smoothRamp = ramp * ramp * (3 - 2 * ramp);
      const speed = ORBIT_DEG_PER_SEC * smoothRamp;

      st.bearing = (st.bearing + speed * dtSec) % 360;
      mapRef.current.setBearing(st.bearing);

      aerialRafRef.current = requestAnimationFrame(tick);
    };

    aerialRafRef.current = requestAnimationFrame(tick);
  }, []);

  const scheduleAerialOrbit = useCallback(() => {
    if (
      aerialRafRef.current !== null ||
      orbitDelayTimerRef.current !== null ||
      !mapReadyRef.current ||
      !mapRef.current ||
      modeRef.current !== 'dashboard' ||
      isDivingRef.current ||
      isScrollingRef.current ||
      !orbitActiveRef.current ||
      cameraStateRef.current !== 'aerial' ||
      document.hidden
    ) {
      return;
    }
    orbitDelayTimerRef.current = setTimeout(() => {
      orbitDelayTimerRef.current = null;
      startAerialOrbit();
    }, ORBIT_START_DELAY_MS);
  }, [startAerialOrbit]);

  const pauseHeavyDetailLayers = useCallback(() => {
    const map = mapRef.current;
    if (flightRestoreTimerRef.current) {
      clearTimeout(flightRestoreTimerRef.current);
      flightRestoreTimerRef.current = null;
    }
    if (!map || !mapReadyRef.current) return;
    try {
      for (const id of FLIGHT_HEAVY_DETAIL_LAYERS) {
        if (map.getLayer(id)) {
          map.setLayoutProperty(id, 'visibility', 'none');
        }
      }
    } catch {
      // Ignore transient style teardown states
    }
  }, []);

  const setHeavyDetailLayersVisible = useCallback(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const showBuildings =
      modeRef.current === 'satellite' ? buildingsVisibleRef.current : modeRef.current !== 'home';
    try {
      for (const id of FLIGHT_HEAVY_DETAIL_LAYERS) {
        if (map.getLayer(id)) {
          const vis = id === '3d-buildings' ? (showBuildings ? 'visible' : 'none') : 'visible';
          map.setLayoutProperty(id, 'visibility', vis);
        }
      }
    } catch {
      // Ignore transient style teardown states
    }
  }, []);

  const scheduleRestoreHeavyDetailLayers = useCallback(
    (fid) => {
      if (flightRestoreTimerRef.current) {
        clearTimeout(flightRestoreTimerRef.current);
      }
      flightRestoreTimerRef.current = setTimeout(() => {
        flightRestoreTimerRef.current = null;
        if (flightIdRef.current !== fid || cameraStateRef.current === 'flying') return;
        setHeavyDetailLayersVisible();
      }, 200);
    },
    [setHeavyDetailLayersVisible]
  );

  const syncTerrainForZoom = useCallback((z) => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    // Enable 3D terrain drape ONLY in interactive Satellite View at zoom >= 7.5 (never during Home, flights, or Dashboard orbit)
    try {
      if (cameraStateRef.current === 'flying' || modeRef.current !== 'satellite') {
        if (terrainActiveRef.current || map.getTerrain()) {
          terrainActiveRef.current = false;
          if (map.getTerrain()) map.setTerrain(null);
        }
        return;
      }
      // Hysteresis (>= 7.5 ON, < 5.5 OFF) eliminates rapid terrain thrashing across zoom boundaries
      if (!terrainActiveRef.current && z >= 7.5) {
        terrainActiveRef.current = true;
        if (!map.getTerrain()) {
          map.setTerrain({ source: 'terrain-dem', exaggeration: 1.25 });
        }
      } else if (terrainActiveRef.current && z < 5.5) {
        terrainActiveRef.current = false;
        if (map.getTerrain()) {
          map.setTerrain(null);
        }
      }
    } catch {
      // Ignore transient style teardown or StrictMode remounts
    }
  }, []);

  const syncLocalDayNightLighting = useCallback(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const z = map.getZoom();
    const zoomedCityView = modeRef.current !== 'home' && z >= 7;
    const astronomicalDay =
      getSolarAltitudeDeg(coordsRef.current.lat, coordsRef.current.lon) >= -0.833 ? 1 : 0;
    const effectiveIsDay =
      isDayRef.current !== null && isDayRef.current !== undefined
        ? Number(isDayRef.current)
        : astronomicalDay;

    const nightModeActive = zoomedCityView && effectiveIsDay === 0;
    const sat =
      z < 6
        ? ORBITAL_SAT_PAINT
        : nightModeActive
        ? NIGHT_SAT_PAINT
        : DAY_SAT_PAINT;

    try {
      for (const layerId of ['earth-detail-hires', 'earth-base-lowres']) {
        if (map.getLayer(layerId)) {
          map.setPaintProperty(layerId, 'raster-brightness-min', sat.brightnessMin);
          map.setPaintProperty(layerId, 'raster-brightness-max', sat.brightnessMax);
          map.setPaintProperty(layerId, 'raster-contrast', sat.contrast);
          map.setPaintProperty(layerId, 'raster-saturation', sat.saturation);
        }
      }

      if (typeof map.setLight === 'function') {
        map.setLight(nightModeActive ? NIGHT_LIGHT : DAY_LIGHT);
      }
      if (map.getLayer('3d-buildings')) {
        map.setPaintProperty(
          '3d-buildings',
          'fill-extrusion-color',
          nightModeActive ? NIGHT_BUILDINGS_COLOR : DAY_BUILDINGS_COLOR
        );
      }

      if (typeof map.setSky === 'function') {
        map.setSky({
          'sky-color': zoomedCityView
            ? nightModeActive
              ? 'rgba(15, 23, 42, 0.56)'
              : 'rgba(56, 132, 224, 0.52)'
            : 'rgba(0, 0, 0, 0)',
          'horizon-color': zoomedCityView
            ? nightModeActive
              ? 'rgba(96, 165, 250, 0.48)'
              : 'rgba(186, 230, 253, 0.72)'
            : 'rgba(115, 175, 245, 0.35)',
          'fog-color': zoomedCityView
            ? nightModeActive
              ? 'rgba(15, 23, 42, 0.36)'
              : 'rgba(186, 230, 253, 0.34)'
            : 'rgba(0, 0, 0, 0)',
          'atmosphere-blend': [
            'interpolate',
            ['linear'],
            ['zoom'],
            0,
            0.42,
            4.5,
            0.22,
            6.5,
            0,
          ],
        });
      }
    } catch {
      // Ignore transient style teardown states
    }
  }, []);

  const executeCameraFlight = useCallback(
    (options) => {
      const map = mapRef.current;
      if (!map || !mapReadyRef.current) {
        pendingFlightRef.current = options;
        return;
      }

      pendingFlightRef.current = null;
      const fid = ++flightIdRef.current;
      cameraStateRef.current = 'flying';
      stopSpin();
      stopAerialOrbit();
      map.stop();
      map.resize();

      // Disable 3D terrain drape and heavy vector/3D building layers mid-flight for single-pass 60fps zoom
      terrainActiveRef.current = false;
      try {
        if (map.getTerrain()) map.setTerrain(null);
      } catch {
        // Ignore
      }
      pauseHeavyDetailLayers();

      if (flightFallbackTimerRef.current) {
        clearTimeout(flightFallbackTimerRef.current);
        flightFallbackTimerRef.current = null;
      }

      setMapInteractions(map, false);

      const finishFlight = () => {
        if (flightIdRef.current !== fid) return;
        if (flightFallbackTimerRef.current) {
          clearTimeout(flightFallbackTimerRef.current);
          flightFallbackTimerRef.current = null;
        }

        if (options.type === 'home') {
          cameraStateRef.current = 'orbit';
          syncTerrainForZoom(map.getZoom());
          if (modeRef.current === 'home') {
            startSpin();
          }
        } else {
          // Lock dead-center geometric target in 1 single pass
          map.jumpTo({
            center: options.center,
            zoom: options.zoom,
            pitch: options.pitch,
            bearing: 0,
            padding: { top: 0, bottom: 0, left: 0, right: 0 },
          });

          if (modeRef.current === 'satellite') {
            cameraStateRef.current = 'satellite';
            syncTerrainForZoom(options.zoom);
            map.jumpTo({
              center: options.center,
              zoom: options.zoom,
              pitch: options.pitch,
              bearing: 0,
              padding: { top: 0, bottom: 0, left: 0, right: 0 },
            });
            setMapInteractions(map, true);
          } else {
            aerialStateRef.current.bearing = 0;
            aerialStateRef.current.elapsedSec = 0;
            cameraStateRef.current = 'aerial';
            syncTerrainForZoom(options.zoom);
            map.jumpTo({
              center: options.center,
              zoom: options.zoom,
              pitch: options.pitch,
              bearing: 0,
              padding: { top: 0, bottom: 0, left: 0, right: 0 },
            });
            setMapInteractions(map, false);
            if (!isDivingRef.current && modeRef.current === 'dashboard') {
              scheduleAerialOrbit();
            }
          }
        }
        scheduleRestoreHeavyDetailLayers(fid);
        const curZ = map.getZoom();
        onZoomChangeRef.current?.(curZ);
        syncLocalDayNightLighting();
        onFlightCompleteRef.current?.(options.type);
      };

      map.flyTo({
        center: options.center,
        zoom: options.zoom,
        pitch: options.pitch,
        bearing: 0,
        offset: [0, 0],
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
        duration: options.duration,
        curve: options.curve,
        easing: options.easing || SILKY_CUBIC_EASING,
        essential: true,
      });

      map.once('moveend', finishFlight);
      flightFallbackTimerRef.current = setTimeout(
        finishFlight,
        options.fallbackDuration ?? options.duration + 180
      );
    },
    [
      stopSpin,
      stopAerialOrbit,
      pauseHeavyDetailLayers,
      syncTerrainForZoom,
      startSpin,
      scheduleAerialOrbit,
      scheduleRestoreHeavyDetailLayers,
      syncLocalDayNightLighting,
    ]
  );

  const removeRadarNow = useCallback((map) => {
    if (!map) return;
    const swapState = radarSwapRef.current;
    swapState.swapSeq++;
    if (swapState.fallbackTimer) {
      clearTimeout(swapState.fallbackTimer);
      swapState.fallbackTimer = null;
    }
    if (swapState.sourceDataHandler) {
      map.off('sourcedata', swapState.sourceDataHandler);
      swapState.sourceDataHandler = null;
    }
    swapState.activeUrl = null;
    swapState.activeSlot = 'a';
    try {
      for (const slot of ['a', 'b']) {
        const layerId = `rain-radar-layer-${slot}`;
        const srcId = `rain-radar-${slot}`;
        if (map.getLayer(layerId)) {
          map.removeLayer(layerId);
        }
        if (map.getSource(srcId)) {
          map.removeSource(srcId);
        }
      }
    } catch {
      // Ignore transient style teardown
    }
  }, []);

  const clearInspectOverlayNow = useCallback(() => {
    if (inspectMarkerRef.current) {
      inspectMarkerRef.current.remove();
      inspectMarkerRef.current = null;
    }
    if (mapContainerRef.current) {
      const popups = mapContainerRef.current.querySelectorAll('.maplibregl-popup');
      popups.forEach((node) => node.remove());
    }
  }, []);

  useImperativeHandle(ref, () => ({
    getCenter: () => mapRef.current?.getCenter?.() || null,
    getCameraState: () => ({
      center: mapRef.current?.getCenter?.() || null,
      zoom: mapRef.current?.getZoom?.() ?? null,
      pitch: mapRef.current?.getPitch?.() ?? null,
      bearing: mapRef.current?.getBearing?.() ?? null,
    }),
    clearInspectOverlay: () => {
      clearInspectOverlayNow();
    },
    clearRadarLayers: () => {
      removeRadarNow(mapRef.current);
    },
    zoomIn: () => {
      onSatelliteInteractRef.current?.();
      mapRef.current?.zoomIn({ duration: 350 });
    },
    zoomOut: () => {
      onSatelliteInteractRef.current?.();
      mapRef.current?.zoomOut({ duration: 350 });
    },
    reset3D: () => {
      onSatelliteInteractRef.current?.();
      const target = landingRef.current;
      executeCameraFlight({
        type: 'city',
        center: [target.lon, target.lat],
        zoom: target.zoom,
        pitch: target.pitch,
        clearTerrain: true,
        duration: 1600,
        curve: 1.25,
        easing: SILKY_CUBIC_EASING,
      });
    },
  }));

  // Single persistent 4K Retina WebGL MapLibre 3D Earth + Hillshade + 3D Buildings
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    registerDayNightProtocol();
    registerNightlightsProtocol();

    const initLoc = initialLocationRef.current;
    const initLanding = resolveLandingCamera(
      initLoc || {
        placeType: locTypeRef.current,
        targetZoom: targetCamRef.current.targetZoom,
        targetPitch: targetCamRef.current.targetPitch,
      }
    );
    const rect = container.getBoundingClientRect();
    const initialFrame = getResponsiveHomeFraming(rect.width || window.innerWidth, rect.height || window.innerHeight);
    homeFrameRef.current = initialFrame;

    /** @type {[number, number]} */
    const initCenter = initLoc
      ? [Number(initLoc.lon), Number(initLoc.lat)]
      : [getTerminatorHomeLon(), initialFrame.lat];
    const initZoom = initLoc ? initLanding.zoom : initialFrame.zoom;
    const initPitch = initLoc ? initLanding.pitch : initialFrame.pitch;
    const initialSatPaint = initZoom < 6 ? ORBITAL_SAT_PAINT : DAY_SAT_PAINT;

    onZoomChangeRef.current?.(initZoom);

    const initialLabelsVisible =
      modeRef.current === 'satellite' ? labelsVisibleRef.current : modeRef.current !== 'home';
    const initialBuildingsVisible =
      modeRef.current === 'satellite' ? buildingsVisibleRef.current : modeRef.current !== 'home';

    const map = new MapLibreMap({
      container,
      center: initCenter,
      zoom: initZoom,
      pitch: initPitch,
      bearing: 0,
      minZoom: 1.2,
      maxZoom: 19,
      maxPitch: 68,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      maxTileCacheSize: 900,
      maxTileCacheZoomLevels: 8,
      fadeDuration: 0,
      collectResourceTiming: false,
      cancelPendingTileRequestsWhileZooming: false,
      refreshExpiredTiles: false,
      trackResize: true,
      interactive: true,
      dragPan: false,
      scrollZoom: false,
      dragRotate: false,
      touchZoomRotate: false,
      touchPitch: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      attributionControl: false,
      canvasContextAttributes: {
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      },
      style: /** @type {import('maplibre-gl').StyleSpecification} */ ({
        version: 8,
        light: DAY_LIGHT,
        glyphs: OPENFREEMAP_GLYPHS,
        sources: {
          'earth-base-lowres': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            minzoom: 0,
            maxzoom: 5,
            tileSize: 256,
          },
          'earth-detail-hires': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            minzoom: 4,
            maxzoom: 16,
            tileSize: 256,
          },
          'terrain-dem': {
            type: 'raster-dem',
            tiles: [
              'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            maxzoom: 12,
            encoding: 'terrarium',
          },
          daynight: {
            type: 'raster',
            tiles: ['daynight://{z}/{x}/{y}'],
            minzoom: 0,
            maxzoom: 4,
            tileSize: 128,
          },
          nightlights: {
            type: 'raster',
            tiles: ['nightlights://{z}/{x}/{y}'],
            minzoom: 0,
            maxzoom: 5,
            tileSize: 256,
          },
          [OPENFREEMAP_SOURCE_ID]: {
            type: 'vector',
            url: OPENFREEMAP_SOURCE_URL,
          },
        },
        layers: [
          {
            id: 'earth-base-lowres',
            type: 'raster',
            source: 'earth-base-lowres',
            layout: {
              visibility: 'visible',
            },
            paint: {
              'raster-opacity': 1,
              'raster-fade-duration': 0,
              'raster-brightness-min': initialSatPaint.brightnessMin,
              'raster-brightness-max': initialSatPaint.brightnessMax,
              'raster-contrast': initialSatPaint.contrast,
              'raster-saturation': initialSatPaint.saturation,
              'raster-brightness-max-transition': { duration: 750 },
              'raster-contrast-transition': { duration: 750 },
              'raster-saturation-transition': { duration: 750 },
            },
          },
          {
            id: 'earth-detail-hires',
            type: 'raster',
            source: 'earth-detail-hires',
            minzoom: 4,
            layout: {
              visibility: 'visible',
            },
            paint: {
              'raster-opacity': 1,
              'raster-fade-duration': 0,
              'raster-brightness-min': initialSatPaint.brightnessMin,
              'raster-brightness-max': initialSatPaint.brightnessMax,
              'raster-contrast': initialSatPaint.contrast,
              'raster-saturation': initialSatPaint.saturation,
              'raster-brightness-max-transition': { duration: 750 },
              'raster-contrast-transition': { duration: 750 },
              'raster-saturation-transition': { duration: 750 },
            },
          },
          {
            id: 'daynight-layer',
            type: 'raster',
            source: 'daynight',
            paint: {
              'raster-resampling': 'linear',
              'raster-fade-duration': 0,
              'raster-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                0,
                1,
                5.2,
                1,
                6.8,
                0,
              ],
            },
          },
          {
            id: 'nightlights-layer',
            type: 'raster',
            source: 'nightlights',
            paint: {
              'raster-resampling': 'linear',
              'raster-fade-duration': 0,
              'raster-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                0,
                1,
                5.0,
                1,
                6.6,
                0,
              ],
            },
          },
          {
            id: '3d-buildings',
            type: 'fill-extrusion',
            source: OPENFREEMAP_SOURCE_ID,
            'source-layer': 'building',
            minzoom: 12.2,
            filter: ['!=', ['get', 'hide_3d'], true],
            layout: {
              visibility: initialBuildingsVisible ? 'visible' : 'none',
            },
            paint: {
              'fill-extrusion-color': DAY_BUILDINGS_COLOR,
              'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                12.2,
                0,
                12.9,
                BUILDING_HEIGHT_EXPR,
              ],
              'fill-extrusion-base': [
                'interpolate',
                ['linear'],
                ['zoom'],
                12.2,
                0,
                12.9,
                BUILDING_BASE_EXPR,
              ],
              'fill-extrusion-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                12.2,
                0,
                13.5,
                0.5,
              ],
              'fill-extrusion-vertical-gradient': true,
            },
          },
          ...buildVectorCartographyLayers(initialLabelsVisible),
        ],
      }),
    });

    mapRef.current = map;

    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.doubleClickZoom.disable();

    // Silence non-fatal vector/rural/glyph tile misses cleanly without noisy console errors
    const onMapError = (e) => {
      const msg = String(e?.error?.message || '');
      if (
        e?.sourceId === OPENFREEMAP_SOURCE_ID ||
        e?.sourceId === 'openfreemap-buildings' ||
        e?.sourceId === 'terrain-dem' ||
        msg.includes('Failed to fetch') ||
        msg.includes('AJAXError')
      ) {
        return;
      }
      if (e?.error) {
        console.warn('MapLibre non-fatal error:', msg);
      }
    };
    map.on('error', onMapError);

    // Update live Day/Night terminator & Night City Lights mask once per minute from space
    const terminatorInterval = setInterval(() => {
      const m = mapRef.current;
      if (!m || !mapReadyRef.current || m.getZoom() >= 7.5) return;
      const dnSrc = m.getSource('daynight');
      if (dnSrc && typeof dnSrc.setTiles === 'function') {
        dnSrc.setTiles(['daynight://{z}/{x}/{y}']);
      }
      const nlSrc = m.getSource('nightlights');
      if (nlSrc && typeof nlSrc.setTiles === 'function') {
        nlSrc.setTiles(['nightlights://{z}/{x}/{y}']);
      }
      syncLocalDayNightLighting();
    }, 60 * 1000);

    let revealed = false;
    const markReady = () => {
      if (revealed) return;
      revealed = true;
      setIsGlobeReady(true);
    };
    const fallbackTimer = setTimeout(markReady, 900);

    map.on('style.load', () => {
      map.setProjection({ type: 'globe' });
      mapReadyRef.current = true;
      const z = map.getZoom();
      syncTerrainForZoom(z);
      syncLocalDayNightLighting();
      const showLabels = modeRef.current === 'satellite' ? labelsVisibleRef.current : modeRef.current !== 'home';
      syncVectorCartographyVisibility(map, showLabels);
      onZoomChangeRef.current?.(z);

      if (pendingFlightRef.current) {
        const queued = pendingFlightRef.current;
        pendingFlightRef.current = null;
        executeCameraFlight(queued);
      } else if (cameraStateRef.current === 'orbit' && modeRef.current === 'home') {
        startSpin();
      } else if (
        cameraStateRef.current === 'aerial' &&
        modeRef.current === 'dashboard' &&
        !isDivingRef.current
      ) {
        const target = landingRef.current;
        map.jumpTo({
          center: [target.lon, target.lat],
          zoom: target.zoom,
          pitch: target.pitch,
          bearing: 0,
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
        scheduleAerialOrbit();
      }
    });

    const onZoom = () => {
      if (!mapReadyRef.current) return;
      const z = map.getZoom();
      onZoomChangeRef.current?.(z);
      syncTerrainForZoom(z);
      syncLocalDayNightLighting();

      if (cameraStateRef.current !== 'flying') {
        if (z < 5) {
          const factor = Math.max(0, Math.min(1, (z - 3.5) / 1.5));
          const maxAllowedPitch = factor * 44;
          if (map.getPitch() > maxAllowedPitch + 0.5) {
            map.setPitch(maxAllowedPitch);
          }
          const cur = map.getCenter();
          if (cur.lat > 60 || cur.lat < -60) {
            map.setCenter([cur.lng, Math.max(-60, Math.min(60, cur.lat))]);
          }
        }
        if (cameraStateRef.current === 'orbit' && Math.abs(map.getBearing()) > 0.05) {
          map.setBearing(0);
        }
      }
    };

    const onMoveEnd = () => {
      if (!mapReadyRef.current) return;
      if (cameraStateRef.current !== 'aerial') {
        const z = map.getZoom();
        onZoomChangeRef.current?.(z);
        if (cameraStateRef.current !== 'flying' && z < 5) {
          const cur = map.getCenter();
          if (cur.lat > 60 || cur.lat < -60) {
            map.setCenter([cur.lng, Math.max(-60, Math.min(60, cur.lat))]);
          }
        }
      }
    };

    const onDblClick = (e) => {
      if (modeRef.current !== 'satellite') return;
      e.preventDefault?.();
      if (singleClickDismissTimerRef.current) {
        clearTimeout(singleClickDismissTimerRef.current);
        singleClickDismissTimerRef.current = null;
      }
      lastDblClickMsRef.current = performance.now();
      const { lng, lat: clickedLat } = e.lngLat;
      const { x, y } = e.point;
      onInspectPointRef.current?.({
        lat: Math.max(-85, Math.min(85, clickedLat)),
        lon: normalizeLon(lng),
        x,
        y,
      });
    };

    const onMapClick = (e) => {
      if (modeRef.current !== 'satellite') return;
      if (e?.originalEvent?.detail >= 2) return;
      if (performance.now() - lastDblClickMsRef.current < 320) return;
      if (singleClickDismissTimerRef.current) {
        clearTimeout(singleClickDismissTimerRef.current);
      }
      singleClickDismissTimerRef.current = setTimeout(() => {
        singleClickDismissTimerRef.current = null;
        if (performance.now() - lastDblClickMsRef.current >= 260) {
          onSatelliteInteractRef.current?.();
        }
      }, 220);
    };

    const onInteractDismiss = () => {
      if (modeRef.current !== 'satellite') return;
      if (performance.now() - lastDblClickMsRef.current < 160) return;
      onSatelliteInteractRef.current?.();
    };

    map.on('zoom', onZoom);
    map.on('moveend', onMoveEnd);
    map.on('dblclick', onDblClick);
    map.on('click', onMapClick);
    map.on('dragstart', onInteractDismiss);
    map.on('pitchstart', onInteractDismiss);
    map.on('touchstart', onInteractDismiss);
    map.on('wheel', onInteractDismiss);
    map.on('zoomstart', onInteractDismiss);

    const onBaseSourceData = (e) => {
      if (e.sourceId === 'earth-base-lowres' && map.isSourceLoaded('earth-base-lowres')) {
        markReady();
        map.off('sourcedata', onBaseSourceData);
      }
    };
    map.on('sourcedata', onBaseSourceData);
    map.once('idle', markReady);

    const onUserScrollActivity = () => {
      if (modeRef.current !== 'dashboard') return;
      isScrollingRef.current = true;
      stopAerialOrbit();
      if (scrollResumeTimerRef.current) {
        clearTimeout(scrollResumeTimerRef.current);
      }
      scrollResumeTimerRef.current = setTimeout(() => {
        scrollResumeTimerRef.current = null;
        isScrollingRef.current = false;
        if (
          !document.hidden &&
          cameraStateRef.current === 'aerial' &&
          modeRef.current === 'dashboard' &&
          !isDivingRef.current &&
          orbitActiveRef.current
        ) {
          scheduleAerialOrbit();
        }
      }, ORBIT_SCROLL_RESUME_MS);
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopSpin();
        stopAerialOrbit();
      } else if (cameraStateRef.current === 'orbit' && modeRef.current === 'home') {
        startSpin();
      } else if (
        cameraStateRef.current === 'aerial' &&
        modeRef.current === 'dashboard' &&
        !isDivingRef.current &&
        !isScrollingRef.current
      ) {
        const target = landingRef.current;
        map.jumpTo({
          center: [target.lon, target.lat],
          zoom: target.zoom,
          pitch: target.pitch,
          bearing: aerialStateRef.current.bearing,
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
        startAerialOrbit();
      }
    };
    window.addEventListener('scroll', onUserScrollActivity, { passive: true });
    window.addEventListener('wheel', onUserScrollActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    let resizeTimer = null;
    const handleViewportResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        const m = mapRef.current;
        if (!m || !mapReadyRef.current) return;
        const cRect = container.getBoundingClientRect();
        const nextFrame = getResponsiveHomeFraming(
          cRect.width || window.innerWidth,
          cRect.height || window.innerHeight
        );
        homeFrameRef.current = nextFrame;
        m.resize();
        if (cameraStateRef.current === 'orbit' && modeRef.current === 'home') {
          const curCenter = m.getCenter();
          m.easeTo({
            center: [curCenter.lng, nextFrame.lat],
            zoom: nextFrame.zoom,
            pitch: nextFrame.pitch,
            duration: 320,
            essential: true,
          });
          onZoomChangeRef.current?.(nextFrame.zoom);
        }
        syncLocalDayNightLighting();
      }, 110);
    };

    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(handleViewportResize);
      ro.observe(container);
    }
    window.addEventListener('resize', handleViewportResize, { passive: true });
    window.addEventListener('orientationchange', handleViewportResize, { passive: true });

    const radarSwap = radarSwapRef.current;

    return () => {
      clearTimeout(fallbackTimer);
      clearInterval(terminatorInterval);
      if (resizeTimer) clearTimeout(resizeTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('orientationchange', handleViewportResize);
      if (flightFallbackTimerRef.current) clearTimeout(flightFallbackTimerRef.current);
      if (flightRestoreTimerRef.current) clearTimeout(flightRestoreTimerRef.current);
      if (scrollResumeTimerRef.current) clearTimeout(scrollResumeTimerRef.current);
      if (singleClickDismissTimerRef.current) clearTimeout(singleClickDismissTimerRef.current);
      if (inspectMarkerRef.current) {
        inspectMarkerRef.current.remove();
        inspectMarkerRef.current = null;
      }
      if (radarSwap.fallbackTimer) clearTimeout(radarSwap.fallbackTimer);
      if (radarSwap.sourceDataHandler) {
        map.off('sourcedata', radarSwap.sourceDataHandler);
      }
      stopSpin();
      stopAerialOrbit();
      mapReadyRef.current = false;
      pendingFlightRef.current = null;
      window.removeEventListener('scroll', onUserScrollActivity);
      window.removeEventListener('wheel', onUserScrollActivity);
      document.removeEventListener('visibilitychange', onVisibility);
      map.off('error', onMapError);
      map.off('zoom', onZoom);
      map.off('moveend', onMoveEnd);
      map.off('dblclick', onDblClick);
      map.off('click', onMapClick);
      map.off('dragstart', onInteractDismiss);
      map.off('pitchstart', onInteractDismiss);
      map.off('touchstart', onInteractDismiss);
      map.off('wheel', onInteractDismiss);
      map.off('zoomstart', onInteractDismiss);
      map.off('sourcedata', onBaseSourceData);
      map.remove();
      mapRef.current = null;
    };
  }, [
    executeCameraFlight,
    scheduleAerialOrbit,
    startAerialOrbit,
    startSpin,
    stopAerialOrbit,
    stopSpin,
    syncLocalDayNightLighting,
    syncTerrainForZoom,
  ]);

  // Re-sync local day/night brightness when weather isDay arrives or changes
  useEffect(() => {
    syncLocalDayNightLighting();
  }, [isDay, mode, lat, lon, syncLocalDayNightLighting]);

  // Pause gentle aerial orbit during 2-phase tile exit transitions; resume after entrance completes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    if (!orbitActive) {
      stopAerialOrbit();
    } else if (
      cameraStateRef.current === 'aerial' &&
      modeRef.current === 'dashboard' &&
      !isDivingRef.current
    ) {
      scheduleAerialOrbit();
    }
  }, [orbitActive, scheduleAerialOrbit, stopAerialOrbit]);

  // Ease out gently when user enables Rain Radar from zoomed street level (zoom > 8.5 -> 7.4, pitch 20)
  useEffect(() => {
    const wasVisible = prevRadarVisibleRef.current;
    prevRadarVisibleRef.current = radarVisible;
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    if (!wasVisible && radarVisible && mode === 'satellite') {
      if (map.getZoom() > 8.5) {
        map.easeTo({
          zoom: 7.4,
          pitch: 20,
          bearing: 0,
          offset: [0, 0],
          padding: 0,
          duration: 900,
          essential: true,
        });
      }
    }
  }, [radarVisible, mode]);

  // Immediate teardown of both inspect marker/popups and radar layers the instant mode leaves Satellite
  useEffect(() => {
    if (mode !== 'satellite') {
      clearInspectOverlayNow();
      removeRadarNow(mapRef.current);
    }
  }, [mode, clearInspectOverlayNow, removeRadarNow]);

  // Manage animated MapLibre Marker for Satellite double-click inspect; guaranteed .remove() on dismiss or mode exit
  useEffect(() => {
    const map = mapRef.current;
    clearInspectOverlayNow();

    if (!map || !mapReadyRef.current || mode !== 'satellite' || !inspectPoint) {
      return undefined;
    }

    const pinLat = Number(inspectPoint.lat);
    const pinLon = Number(inspectPoint.lon);
    if (!Number.isFinite(pinLat) || !Number.isFinite(pinLon)) {
      return undefined;
    }

    const el = document.createElement('div');
    el.className = 'atmos-inspect-marker pointer-events-none relative flex items-center justify-center w-7 h-7';
    el.innerHTML =
      '<span class="atmos-pin-ring absolute inset-0 rounded-full bg-sky-400/50"></span>' +
      '<span class="relative w-3 h-3 rounded-full bg-white border-2 border-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.95)]"></span>';

    const marker = new Marker({ element: el, anchor: 'center' })
      .setLngLat([normalizeLon(pinLon), pinLat])
      .addTo(map);
    inspectMarkerRef.current = marker;

    return () => {
      marker.remove();
      if (inspectMarkerRef.current === marker) {
        inspectMarkerRef.current = null;
      }
      clearInspectOverlayNow();
    };
  }, [inspectPoint, mode, clearInspectOverlayNow]);

  // Live-first RainViewer 2026 radar (512px retina tiles, maxzoom 7 overzoomed linearly, strict layer/source teardown when off)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const swapState = radarSwapRef.current;
    const cleanupSwapListeners = () => {
      if (swapState.fallbackTimer) {
        clearTimeout(swapState.fallbackTimer);
        swapState.fallbackTimer = null;
      }
      if (swapState.sourceDataHandler) {
        map.off('sourcedata', swapState.sourceDataHandler);
        swapState.sourceDataHandler = null;
      }
    };

    const shouldShow = mode === 'satellite' && radarVisible && Boolean(radarTileUrl);
    if (!shouldShow) {
      removeRadarNow(map);
      return;
    }

    const srcA = map.getSource('rain-radar-a');
    const srcB = map.getSource('rain-radar-b');

    if (!srcA || !srcB) {
      const beforeId = map.getLayer('3d-buildings')
        ? '3d-buildings'
        : map.getLayer(FIRST_CARTOGRAPHY_LAYER_ID)
        ? FIRST_CARTOGRAPHY_LAYER_ID
        : undefined;

      for (const slot of ['a', 'b']) {
        const srcId = `rain-radar-${slot}`;
        const layerId = `rain-radar-layer-${slot}`;
        if (!map.getSource(srcId)) {
          map.addSource(srcId, {
            type: 'raster',
            tiles: [radarTileUrl],
            tileSize: 512,
            maxzoom: 7,
          });
        }
        if (!map.getLayer(layerId)) {
          map.addLayer(
            {
              id: layerId,
              type: 'raster',
              source: srcId,
              layout: {
                visibility: 'visible',
              },
              paint: {
                'raster-opacity': slot === 'a' ? 0.72 : 0,
                'raster-resampling': 'linear',
                'raster-fade-duration': 0,
              },
            },
            beforeId
          );
        }
      }

      swapState.activeSlot = 'a';
      swapState.activeUrl = radarTileUrl;
      return;
    }

    for (const slot of ['a', 'b']) {
      const layerId = `rain-radar-layer-${slot}`;
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', 'visible');
      }
    }

    const frontSlot = swapState.activeSlot;
    const backSlot = frontSlot === 'a' ? 'b' : 'a';

    if (swapState.activeUrl === radarTileUrl) {
      map.setPaintProperty(`rain-radar-layer-${frontSlot}`, 'raster-opacity', 0.72);
      map.setPaintProperty(`rain-radar-layer-${backSlot}`, 'raster-opacity', 0);
      return;
    }

    cleanupSwapListeners();
    const seq = ++swapState.swapSeq;
    const backSourceId = `rain-radar-${backSlot}`;
    const backSource = map.getSource(backSourceId);
    if (!backSource || typeof backSource.setTiles !== 'function') return;

    map.setPaintProperty(`rain-radar-layer-${backSlot}`, 'raster-opacity', 0);
    map.setPaintProperty(`rain-radar-layer-${frontSlot}`, 'raster-opacity', 0.72);
    backSource.setTiles([radarTileUrl]);

    const commitSwap = () => {
      if (
        swapState.swapSeq !== seq ||
        !mapReadyRef.current ||
        modeRef.current !== 'satellite' ||
        !radarVisibleRef.current
      ) {
        return;
      }
      cleanupSwapListeners();
      try {
        map.setPaintProperty(`rain-radar-layer-${backSlot}`, 'raster-opacity', 0.72);
        map.setPaintProperty(`rain-radar-layer-${frontSlot}`, 'raster-opacity', 0);
        swapState.activeSlot = backSlot;
        swapState.activeUrl = radarTileUrl;
      } catch {
        // Ignore transient style teardown
      }
    };

    const onBackSourceLoaded = (e) => {
      if (e.sourceId === backSourceId && map.isSourceLoaded(backSourceId)) {
        commitSwap();
      }
    };
    swapState.sourceDataHandler = onBackSourceLoaded;
    map.on('sourcedata', onBackSourceLoaded);
    swapState.fallbackTimer = setTimeout(commitSwap, 850);

    return () => {
      cleanupSwapListeners();
    };
  }, [radarTileUrl, radarVisible, mode, removeRadarNow]);

  // Smoothly toggle 5-tier vector borders & labels opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const showLabels = mode === 'satellite' ? labelsVisible : mode !== 'home';
    syncVectorCartographyVisibility(map, showLabels);
  }, [labelsVisible, mode]);

  // Toggle solid 3D architectural buildings visibility and smooth Satellite pitch tilt (54° <-> 0°)
  useEffect(() => {
    const wasVisible = prevBuildingsVisibleRef.current;
    prevBuildingsVisibleRef.current = buildingsVisible;
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const showBuildings = mode === 'satellite' ? buildingsVisible : mode !== 'home';
    try {
      if (cameraStateRef.current !== 'flying' && map.getLayer('3d-buildings')) {
        map.setLayoutProperty('3d-buildings', 'visibility', showBuildings ? 'visible' : 'none');
      }
      if (
        mode === 'satellite' &&
        wasVisible !== buildingsVisible &&
        cameraStateRef.current !== 'flying'
      ) {
        if (buildingsVisible) {
          if (map.getPitch() < 20 && map.getZoom() >= 5) {
            map.easeTo({
              pitch: 54,
              duration: 650,
              essential: true,
            });
          }
        } else {
          map.easeTo({
            pitch: 0,
            duration: 650,
            essential: true,
          });
        }
      }
    } catch {
      // Ignore transient style teardown states
    }
  }, [buildingsVisible, mode]);

  // Distance-adaptive parabolic 3D flight pipeline + pinpoint target + smooth 0.65°/s concentric orbit
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const exactLat = Number(lat);
    const exactLon = Number(lon);
    const prev = prevTargetRef.current;
    const startedDive =
      mode === 'dashboard' &&
      isDiving &&
      (!prev.isDiving || prev.flightNonce !== flightNonce || prev.mode !== 'dashboard');
    const finishedDive =
      mode === 'dashboard' && prev.mode === 'dashboard' && prev.isDiving && !isDiving;
    const returnedHome = mode === 'home' && prev.mode !== 'home';
    const enteredSatellite = mode === 'satellite' && prev.mode !== 'satellite';
    const returnedFromSatelliteToDashboard =
      prev.mode === 'satellite' && mode === 'dashboard' && !isDiving;

    prevTargetRef.current = { mode, isDiving, lat: exactLat, lon: exactLon, flightNonce };
    const landing = resolveLandingCamera({
      placeType: placeType || locationType,
      type: locationType,
      targetZoom,
      targetPitch,
    });
    landingRef.current = {
      lat: exactLat,
      lon: exactLon,
      zoom: landing.zoom,
      pitch: landing.pitch,
    };

    if (startedDive) {
      executeCameraFlight({
        type: 'city',
        center: [exactLon, exactLat],
        zoom: landing.zoom,
        pitch: landing.pitch,
        distKm: flightDistKm,
        clearTerrain: flightDistKm === null || flightDistKm > 50,
        duration: flightDuration || 2800,
        curve: flightCurve || 1.35,
        easing: SILKY_CUBIC_EASING,
      });
    } else if (returnedHome) {
      const currentLng = Number.isFinite(map.getCenter?.().lng)
        ? normalizeLon(map.getCenter().lng)
        : exactLon;
      const hf = homeFrameRef.current;
      executeCameraFlight({
        type: 'home',
        center: [prev.mode === 'satellite' ? currentLng : getTerminatorHomeLon(), hf.lat],
        zoom: hf.zoom,
        pitch: hf.pitch,
        clearTerrain: true,
        duration: prev.mode === 'satellite' ? 1850 : 2200,
        curve: 1.35,
        easing: SILKY_CUBIC_EASING,
      });
    } else if (enteredSatellite) {
      stopSpin();
      stopAerialOrbit();
      cameraStateRef.current = 'satellite';
      setHeavyDetailLayersVisible();
      syncTerrainForZoom(map.getZoom());
      setMapInteractions(map, true);
      if (prev.mode === 'dashboard' && Math.abs(map.getBearing()) > 0.05) {
        map.easeTo({
          bearing: 0,
          offset: [0, 0],
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
          duration: 600,
          essential: true,
        });
      }
    } else if (returnedFromSatelliteToDashboard) {
      executeCameraFlight({
        type: 'city',
        center: [exactLon, exactLat],
        zoom: landing.zoom,
        pitch: landing.pitch,
        clearTerrain: true,
        duration: 1600,
        curve: 1.25,
        easing: SILKY_CUBIC_EASING,
      });
    } else if (finishedDive) {
      if (cameraStateRef.current === 'flying') {
        const fid = ++flightIdRef.current;
        if (flightFallbackTimerRef.current) {
          clearTimeout(flightFallbackTimerRef.current);
          flightFallbackTimerRef.current = null;
        }
        map.stop();
        map.jumpTo({
          center: [exactLon, exactLat],
          zoom: landing.zoom,
          pitch: landing.pitch,
          bearing: 0,
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
        scheduleRestoreHeavyDetailLayers(fid);
      }
      aerialStateRef.current.bearing = 0;
      aerialStateRef.current.elapsedSec = 0;
      cameraStateRef.current = 'aerial';
      syncTerrainForZoom(landing.zoom);
      map.jumpTo({
        center: [exactLon, exactLat],
        zoom: landing.zoom,
        pitch: landing.pitch,
        bearing: 0,
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
      });
      setMapInteractions(map, false);
      onZoomChangeRef.current?.(map.getZoom());
      scheduleAerialOrbit();
    }
  }, [
    mode,
    isDiving,
    lat,
    lon,
    locationType,
    placeType,
    targetZoom,
    targetPitch,
    flightNonce,
    flightDuration,
    flightCurve,
    flightDistKm,
    executeCameraFlight,
    scheduleAerialOrbit,
    scheduleRestoreHeavyDetailLayers,
    setHeavyDetailLayersVisible,
    stopAerialOrbit,
    stopSpin,
    syncTerrainForZoom,
  ]);

  // Permanent z-[1] Earth container; interactive ONLY when mode === 'satellite'
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    setMapInteractions(map, mode === 'satellite');
  }, [mode]);

  return (
    <div
      ref={mapContainerRef}
      className={`fixed inset-0 z-[1] atmos-globe-container transition-opacity duration-500 ${
        isGlobeReady ? 'opacity-100' : 'opacity-0'
      } ${mode === 'satellite' ? 'pointer-events-auto' : 'pointer-events-none'}`}
    />
  );
});

export default React.memo(EarthEngineInner);
