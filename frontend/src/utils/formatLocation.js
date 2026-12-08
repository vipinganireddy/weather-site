/**
 * Shared frontend location formatting and cache-key utilities.
 * Ensures consistent key lookup across Home Favorites, Top Pills, and Dashboard,
 * and collapses repetitive administrative region strings.
 */

export function getWeatherStoreKey(lat, lon) {
  const nLat = Number(lat);
  const nLon = Number(lon);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) return '';
  return `${nLat.toFixed(3)},${nLon.toFixed(3)}`;
}

function normalizeAdminRoot(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\b(emirate of|emirate|governorate|province|state|region|municipality|district|county|mandal|metropolis)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function abbreviateCountrySegment(segment, hasMultipleParts) {
  if (!hasMultipleParts) return segment;
  const lower = segment.toLowerCase();
  if (lower === 'united arab emirates') return 'UAE';
  if (lower === 'united states' || lower === 'united states of america') return 'USA';
  if (lower === 'united kingdom' || lower === 'united kingdom of great britain and northern ireland') return 'UK';
  return segment;
}

/**
 * Formats a cleanly deduplicated region subtitle (e.g., collapses
 * "Academic City, Dubai, Dubai Emirate, United Arab Emirates" -> "Academic City, Dubai, UAE").
 * @param {any} location
 * @param {number} [maxSegments=3]
 */
export function formatRegionSubtitle(location, maxSegments = 3) {
  if (!location) return '';
  const rawSources = [
    location.subtitle,
    location.district,
    location.state,
    location.country,
  ];

  const seen = new Set();
  const seenRoots = new Set();
  const titleClean = String(location.name || '').trim();
  if (titleClean) {
    seen.add(titleClean.toLowerCase());
    const tRoot = normalizeAdminRoot(titleClean);
    if (tRoot) seenRoots.add(tRoot);
  }

  const tokens = [];
  for (const src of rawSources) {
    if (!src || typeof src !== 'string') continue;
    for (const part of src.split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      const root = normalizeAdminRoot(cleaned);
      if (seen.has(lower)) continue;
      if (root && seenRoots.has(root)) continue;
      seen.add(lower);
      if (root) seenRoots.add(root);
      tokens.push(cleaned);
    }
  }

  if (tokens.length === 0) {
    return location.country || '';
  }

  const hasMultiple = tokens.length > 1;
  const formatted = tokens.map((seg, idx) =>
    idx === tokens.length - 1 ? abbreviateCountrySegment(seg, hasMultiple) : seg
  );

  if (formatted.length > maxSegments) {
    if (maxSegments === 2) {
      return [formatted[0], formatted[formatted.length - 1]].join(', ');
    }
    return [formatted[0], formatted[formatted.length - 2], formatted[formatted.length - 1]].join(', ');
  }
  return formatted.join(', ');
}
