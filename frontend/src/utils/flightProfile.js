const PLACE_CAMERA_TABLE = {
  poi: { zoom: 16.2, pitch: 52 },
  building: { zoom: 16.2, pitch: 52 },
  campus: { zoom: 16.2, pitch: 52 },
  address: { zoom: 16.2, pitch: 52 },
  street: { zoom: 16.2, pitch: 52 },
  coordinate: { zoom: 16.0, pitch: 52 },
  coordinates: { zoom: 16.0, pitch: 52 },
  gps: { zoom: 16.0, pitch: 52 },
  point: { zoom: 16.0, pitch: 52 },
  spot: { zoom: 16.0, pitch: 52 },
  neighborhood: { zoom: 14.6, pitch: 46 },
  neighbourhood: { zoom: 14.6, pitch: 46 },
  village: { zoom: 14.6, pitch: 46 },
  locality: { zoom: 14.6, pitch: 46 },
  postal: { zoom: 14.6, pitch: 46 },
  district: { zoom: 14.6, pitch: 46 },
  landmark: { zoom: 16.2, pitch: 52 },
  city: { zoom: 13.0, pitch: 42 },
  town: { zoom: 13.0, pitch: 42 },
  region: { zoom: 9.8, pitch: 30 },
  state: { zoom: 8.2, pitch: 30 },
  country: { zoom: 6.8, pitch: 30 },
  ocean: { zoom: 10.5, pitch: 30 },
};

function clampZoom(z, min = 1.85, max = 18.5) {
  return Math.min(Math.max(Number(z), min), max);
}

function zoomFromExtent(extent, fallbackZoom = 9.5) {
  if (!Array.isArray(extent) || extent.length !== 4) {
    return Math.round(clampZoom(fallbackZoom, 6.5, 11.2) * 10) / 10;
  }
  const nums = extent.map(Number);
  if (!nums.every(Number.isFinite)) {
    return Math.round(clampZoom(fallbackZoom, 6.5, 11.2) * 10) / 10;
  }
  const lonSpan = Math.abs(nums[2] - nums[0]);
  const latSpan = Math.abs(nums[3] - nums[1]);
  const span = Math.max(lonSpan, latSpan * 1.35, 0.01);
  const raw = Math.log2(360 / span) + 0.35;
  return Math.round(clampZoom(raw, 6.5, 11.2) * 10) / 10;
}

/**
 * Great-circle Haversine distance in kilometers between two [lon, lat] points.
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLon = toRad(Number(lon2) - Number(lon1));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(Number(lat1))) *
      Math.cos(toRad(Number(lat2))) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Distance-adaptive parabolic flight timing for silky-smooth Earth transitions.
 */
export function computeFlightProfile(fromCenter, toCenter, isFromHome = false) {
  if (isFromHome || !fromCenter || !toCenter) {
    return { duration: 3000, curve: 1.4, distKm: null };
  }

  const fromLat = Number(fromCenter.lat);
  const fromLon = Number(fromCenter.lon ?? fromCenter.lng);
  const toLat = Number(toCenter.lat);
  const toLon = Number(toCenter.lon ?? toCenter.lng);

  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLon) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLon)
  ) {
    return { duration: 3000, curve: 1.4, distKm: null };
  }

  const distKm = haversineKm(fromLat, fromLon, toLat, toLon);
  if (distKm < 80) {
    return { duration: 2400, curve: 1.25, distKm };
  }
  if (distKm <= 1800) {
    return { duration: 3000, curve: 1.5, distKm };
  }
  return { duration: 3600, curve: 1.75, distKm };
}

/**
 * Resolves exact pinpoint landing camera framing from location metadata (explicit targetZoom/targetPitch,
 * placeType, extent bbox, or legacy type string).
 */
export function resolveLandingCamera(locationOrType) {
  if (locationOrType && typeof locationOrType === 'object') {
    const pType = String(locationOrType.placeType || locationOrType.type || 'city')
      .trim()
      .toLowerCase();
    const base = PLACE_CAMERA_TABLE[pType] || PLACE_CAMERA_TABLE.city;

    const explicitZoom = Number(locationOrType.targetZoom);
    const explicitPitch = Number(locationOrType.targetPitch);
    const hasExtent = Array.isArray(locationOrType.extent) && locationOrType.extent.length === 4;

    const zoom = Number.isFinite(explicitZoom)
      ? clampZoom(explicitZoom)
      : ['region', 'state', 'country'].includes(pType) && hasExtent
      ? zoomFromExtent(locationOrType.extent, base.zoom)
      : base.zoom;

    const pitch = Number.isFinite(explicitPitch) ? explicitPitch : base.pitch;
    return { zoom, pitch };
  }

  const t = String(locationOrType || '').trim().toLowerCase();
  return PLACE_CAMERA_TABLE[t] || PLACE_CAMERA_TABLE.city;
}

/**
 * Normalizes any search result, favorite, URL deep-link, or map-inspect object without truncating coordinates.
 */
export function normalizeTargetLocation(loc) {
  if (!loc) return null;
  const lat = Number(loc.lat);
  const lon = Number(loc.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const rawType = String(loc.placeType || loc.type || 'city').trim().toLowerCase();
  const normalizedPlaceType = PLACE_CAMERA_TABLE[rawType] ? rawType : 'city';
  const camera = resolveLandingCamera({ ...loc, placeType: normalizedPlaceType });

  return {
    ...loc,
    lat,
    lon,
    placeType: loc.placeType || normalizedPlaceType,
    targetZoom: Number.isFinite(Number(loc.targetZoom)) ? Number(loc.targetZoom) : camera.zoom,
    targetPitch: Number.isFinite(Number(loc.targetPitch)) ? Number(loc.targetPitch) : camera.pitch,
  };
}
