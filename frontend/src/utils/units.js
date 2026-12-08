/**
 * Converts a raw Celsius temperature into the requested display unit (°C or °F) without premature rounding.
 * @param {number | null | undefined} celsius
 * @param {'C' | 'F' | string} [unit='C']
 * @returns {number | null}
 */
export function convertTemp(celsius, unit = 'C') {
  if (celsius === undefined || celsius === null || celsius === '') return null;
  const num = Number(celsius);
  if (!Number.isFinite(num)) return null;
  return unit === 'F' ? (num * 9) / 5 + 32 : num;
}

/**
 * Single rounding helper across the entire app: converts raw Celsius to target unit, then Math.round once.
 * @param {number | null | undefined} celsius
 * @param {'C' | 'F' | string} [unit='C']
 * @returns {number | string}
 */
export function formatTemp(celsius, unit = 'C') {
  const converted = convertTemp(celsius, unit);
  if (converted === null) return '--';
  const rounded = Math.round(converted);
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Converts a wind speed in km/h into the display unit (km/h or mph).
 * @param {number | null | undefined} kmh
 * @param {'C' | 'F' | string} [unit='C']
 * @returns {number | null}
 */
export function convertSpeed(kmh, unit = 'C') {
  if (kmh === undefined || kmh === null || kmh === '') return null;
  const num = Number(kmh);
  if (!Number.isFinite(num)) return null;
  return unit === 'F' ? num * 0.621371 : num;
}

export function formatSpeed(kmh, unit = 'C') {
  const converted = convertSpeed(kmh, unit);
  if (converted === null) return '--';
  return `${Math.round(converted)}`;
}

export function formatVisibility(km, unit = 'C') {
  if (km === undefined || km === null || km === '') return '--';
  const num = Number(km);
  if (!Number.isFinite(num)) return '--';
  if (unit === 'F') {
    return `${Math.round(num * 0.621371)} mi`;
  }
  return `${Math.round(num)} km`;
}

export function getWindCardinal(degree) {
  if (degree === undefined || degree === null || isNaN(degree)) return 'N';
  const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const index = Math.round((degree % 360) / 22.5) % 16;
  return directions[index];
}
