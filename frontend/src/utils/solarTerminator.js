/**
 * Zero-dependency real-time astronomical solar terminator & hemisphere generator.
 * Produces smooth GeoJSON polygons across [-180, 180] with zero antimeridian tearing.
 */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const POLE_BOUND = 89.95;

export function normalizeLon(lon) {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * Compute live subsolar point (lat, lon in degrees) for any JS Date.
 */
export function getSubsolarPoint(date = new Date()) {
  const d = (date.getTime() - 946728000000) / 86400000; // Days since J2000.0
  const g = ((357.529 + 0.98560028 * d) % 360) * DEG2RAD;
  const q = (280.459 + 0.98564736 * d) % 360;
  const eclipticLon = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG2RAD;
  const obliquity = (23.439 - 0.00000036 * d) * DEG2RAD;

  const sinLat = Math.sin(obliquity) * Math.sin(eclipticLon);
  const sunLat = Math.asin(Math.max(-1, Math.min(1, sinLat))) * RAD2DEG;

  const raRad = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLon), Math.cos(eclipticLon));
  const gmstDeg = (280.46061837 + 360.98564736629 * d) % 360;
  const sunLon = normalizeLon(raRad * RAD2DEG - gmstDeg);

  return { sunLat, sunLon };
}

/**
 * Compute current solar altitude angle (degrees) at (lat, lon) for instant day/night estimation.
 */
export function getSolarAltitudeDeg(lat, lon, date = new Date()) {
  const { sunLat, sunLon } = getSubsolarPoint(date);
  const phi = lat * DEG2RAD;
  const dec = sunLat * DEG2RAD;
  const dLon = (lon - sunLon) * DEG2RAD;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(dLon);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD2DEG;
}

/**
 * Solve boundary latitude phi(lon) for a solar altitude threshold altDeg across longitudes [-180, 180].
 * Valid whenever only ONE pole sits inside the shaded hemisphere (|sunLat| > |altDeg| + epsilon).
 */
function buildPoleWrappedNightPolygon(sunLat, sunLon, altDeg, steps = 120) {
  const dec = sunLat * DEG2RAD;
  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);
  const sinAlt = Math.sin(altDeg * DEG2RAD);
  const poleLat = sunLat <= 0 ? POLE_BOUND : -POLE_BOUND;

  const boundaryCoords = [];
  for (let i = 0; i <= steps; i++) {
    const lon = -180 + (360 * i) / steps;
    const cosH = Math.cos((lon - sunLon) * DEG2RAD);
    const b = cosDec * cosH;
    const r = Math.hypot(sinDec, b);

    let phiDeg;
    if (r < 1e-9 || Math.abs(sinAlt) >= r) {
      phiDeg = poleLat;
    } else {
      const psi = Math.atan2(b, sinDec);
      const u = Math.asin(Math.max(-1, Math.min(1, sinAlt / r)));
      // Only angles directly in [-90, 90] (mod 360, NO reflection across poles) lie on meridian `lon`
      const candidates = [u - psi, Math.PI - u - psi]
        .map((a) => Math.atan2(Math.sin(a), Math.cos(a)) * RAD2DEG)
        .filter((deg) => deg >= -90.001 && deg <= 90.001)
        .map((deg) => Math.max(-90, Math.min(90, deg)));

      if (candidates.length === 1) {
        phiDeg = candidates[0];
      } else if (candidates.length >= 2) {
        const altErr = (c) => {
          const val = Math.sin((c + 0.01 * Math.sign(poleLat)) * DEG2RAD) * sinDec +
            Math.cos((c + 0.01 * Math.sign(poleLat)) * DEG2RAD) * b;
          return val <= sinAlt ? 0 : 1;
        };
        phiDeg = altErr(candidates[0]) === 0 ? candidates[0] : candidates[1];
      } else {
        phiDeg = poleLat;
      }
    }

    boundaryCoords.push([lon, Math.max(-POLE_BOUND, Math.min(POLE_BOUND, phiDeg))]);
  }

  // Build valid closed polygon stretching cleanly from terminator curve to shaded pole
  const ring =
    poleLat > 0
      ? [...boundaryCoords, [180, poleLat], [-180, poleLat], boundaryCoords[0]]
      : [[boundaryCoords[0][0], poleLat], [180, poleLat], ...boundaryCoords.slice().reverse(), [boundaryCoords[0][0], poleLat]];

  return {
    lineCoords: boundaryCoords,
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  };
}

/**
 * Fallback near equinox (when |sunLat| <= |altDeg|): BOTH poles lie in the night hemisphere.
 * Compute the closed sunlit circle (radius = 90 + altDeg < 90°, never containing either pole)
 * clipped cleanly against [-180, 180], and cut it as hole(s) out of the world rectangle.
 */
function clipRingToWestEastBounds(ring, minLon = -180, maxLon = 180) {
  const clipHalfPlane = (poly, isMin, bound) => {
    if (!poly.length) return [];
    const out = [];
    const inside = (pt) => (isMin ? pt[0] >= bound : pt[0] <= bound);
    const intersect = (a, b) => {
      const dx = b[0] - a[0];
      if (Math.abs(dx) < 1e-12) return [bound, a[1]];
      const t = (bound - a[0]) / dx;
      return [bound, a[1] + t * (b[1] - a[1])];
    };
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i];
      const prev = poly[(i + poly.length - 1) % poly.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
    }
    return out;
  };

  let res = clipHalfPlane(ring, true, minLon);
  res = clipHalfPlane(res, false, maxLon);
  if (res.length < 3) return null;
  res.push([res[0][0], res[0][1]]);
  return res;
}

function buildEquinoxHoleNightPolygon(sunLat, sunLon, altDeg, steps = 120) {
  const dec = sunLat * DEG2RAD;
  const radiusRad = Math.max(0.01, (90 + altDeg) * DEG2RAD);
  const sinD = Math.sin(dec);
  const cosD = Math.cos(dec);
  const cosR = Math.cos(radiusRad);
  const sinR = Math.sin(radiusRad);

  const rawPts = [];
  for (let i = 0; i < steps; i++) {
    const beta = (i * 2 * Math.PI) / steps;
    const phi = Math.asin(Math.max(-1, Math.min(1, sinD * cosR + cosD * sinR * Math.cos(beta))));
    const dLon = Math.atan2(Math.sin(beta) * sinR * cosD, cosR - sinD * Math.sin(phi));
    rawPts.push([sunLon + dLon * RAD2DEG, Math.max(-POLE_BOUND, Math.min(POLE_BOUND, phi * RAD2DEG))]);
  }

  // Unwrap around sunLon and clip copies shifted by 0, -360, +360 to [-180, 180]
  const holes = [];
  for (const shift of [0, -360, 360]) {
    const shifted = rawPts.map(([lx, ly]) => [lx + shift, ly]);
    const xs = shifted.map((p) => p[0]);
    if (Math.max(...xs) < -180 || Math.min(...xs) > 180) continue;
    const clipped = clipRingToWestEastBounds(shifted, -180, 180);
    if (clipped) {
      // Holes must wind clockwise relative to CCW outer world box
      holes.push(clipped.slice().reverse());
    }
  }

  // Continuous MultiLineString segments (splitting cleanly at antimeridian jumps > 90 deg)
  const lineSegments = [];
  let currentSeg = [];
  for (let i = 0; i <= steps; i++) {
    const raw = rawPts[i % steps];
    const norm = [normalizeLon(raw[0]), raw[1]];
    if (currentSeg.length > 0 && Math.abs(norm[0] - currentSeg[currentSeg.length - 1][0]) > 90) {
      if (currentSeg.length >= 2) lineSegments.push(currentSeg);
      currentSeg = [norm];
    } else {
      currentSeg.push(norm);
    }
  }
  if (currentSeg.length >= 2) lineSegments.push(currentSeg);

  const worldOuter = [
    [-180, -POLE_BOUND],
    [180, -POLE_BOUND],
    [180, POLE_BOUND],
    [-180, POLE_BOUND],
    [-180, -POLE_BOUND],
  ];

  return {
    lineGeometry: {
      type: 'MultiLineString',
      coordinates: lineSegments,
    },
    geometry: {
      type: 'Polygon',
      coordinates: [worldOuter, ...holes],
    },
  };
}

function buildNightBand(sunLat, sunLon, altDeg, steps = 120) {
  if (Math.abs(sunLat) > Math.abs(altDeg) + 0.35) {
    const res = buildPoleWrappedNightPolygon(sunLat, sunLon, altDeg, steps);
    return {
      geometry: res.geometry,
      lineGeometry: {
        type: 'MultiLineString',
        coordinates: [res.lineCoords],
      },
    };
  }
  return buildEquinoxHoleNightPolygon(sunLat, sunLon, altDeg, steps);
}

/**
 * Generates GeoJSON FeatureCollections for all 3 astronomical twilight/night bands
 * plus the subtle solar horizon terminator glow line.
 */
export function buildSolarTerminatorGeoJSON(date = new Date()) {
  const { sunLat, sunLon } = getSubsolarPoint(date);

  const civil = buildNightBand(sunLat, sunLon, -0.833, 120);
  const nautical = buildNightBand(sunLat, sunLon, -6.0, 120);
  const astro = buildNightBand(sunLat, sunLon, -12.0, 120);

  return {
    sunLat,
    sunLon,
    bandsGeoJson: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { band: 'civil' }, geometry: civil.geometry },
        { type: 'Feature', properties: { band: 'nautical' }, geometry: nautical.geometry },
        { type: 'Feature', properties: { band: 'astro' }, geometry: astro.geometry },
      ],
    },
    glowLineGeoJson: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { band: 'terminator-edge' },
          geometry: civil.lineGeometry,
        },
      ],
    },
  };
}
