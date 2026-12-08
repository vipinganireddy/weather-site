const axios = require('axios');

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ERR_NETWORK',
  'ERR_CANCELED',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRetryDelayMs(err, attempt, baseBackoffMs) {
  const retryAfterRaw = err?.response?.headers?.['retry-after'];
  if (retryAfterRaw !== undefined) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(1800, Math.round(secs * 1000));
    }
  }
  const exp = baseBackoffMs * Math.pow(2, attempt);
  const jitter = Math.round(Math.random() * 120);
  return Math.min(2000, exp + jitter);
}

function isRetryableUpstreamError(err) {
  const status = err?.response?.status;
  if (typeof status === 'number') {
    return status === 408 || status === 429 || status >= 500;
  }
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
    return true;
  }
  const code = String(err?.code || '').toUpperCase();
  if (RETRYABLE_NETWORK_CODES.has(code)) {
    return true;
  }
  return !err?.response;
}

function formatUpstreamError(provider, err) {
  const status = err?.response?.status;
  const code = err?.code;
  const statusLabel = status !== undefined ? `HTTP ${status}` : code || err?.name || 'NETWORK_ERROR';
  const msg = err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || 'Unknown error';
  return `[Upstream:${provider}] (${statusLabel}) ${msg}`;
}

/**
 * Performs an HTTP GET against an upstream weather/geocoding provider with
 * deterministic timeout, jittered retries on network/429/5xx errors, and structured logging.
 * @param {string} url
 * @param {{
 *   provider?: string,
 *   timeoutMs?: number,
 *   retries?: number,
 *   backoffMs?: number,
 *   headers?: Record<string, string>,
 *   responseType?: import('axios').ResponseType,
 *   validateStatus?: (status: number) => boolean,
 * }} [options]
 */
async function fetchUpstream(
  url,
  {
    provider = 'Upstream',
    timeoutMs = 11000,
    retries = 2,
    backoffMs = 350,
    headers = undefined,
    responseType = undefined,
    validateStatus = undefined,
  } = {}
) {
  const maxAttempts = Math.max(1, Number(retries) + 1);
  let lastErr;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await axios.get(url, {
        timeout: timeoutMs,
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined,
        headers,
        responseType,
        validateStatus,
      });
      return res;
    } catch (err) {
      lastErr = err;
      const canRetry = attempt < maxAttempts - 1 && isRetryableUpstreamError(err);
      console.warn(
        `${formatUpstreamError(provider, err)} [attempt ${attempt + 1}/${maxAttempts}${
          canRetry ? ', retrying' : ', failed'
        }]`
      );
      if (canRetry) {
        await waitMs(getRetryDelayMs(err, attempt, backoffMs));
        continue;
      }
      throw err;
    }
  }

  throw lastErr;
}

/**
 * Coalesces identical concurrent async operations under a shared key so
 * React dev double-mounts or rapid clicks never multiply upstream calls.
 */
function coalesceInFlight(inFlightMap, key, factory) {
  if (inFlightMap.has(key)) {
    return inFlightMap.get(key);
  }
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      if (inFlightMap.get(key) === promise) {
        inFlightMap.delete(key);
      }
    });
  inFlightMap.set(key, promise);
  return promise;
}

/**
 * Stores an entry in a Map with LRU refresh and bounded maximum capacity.
 */
function setBoundedCache(cacheMap, key, value, maxEntries = 300) {
  if (cacheMap.has(key)) {
    cacheMap.delete(key);
  }
  cacheMap.set(key, value);
  while (cacheMap.size > maxEntries) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey === undefined) break;
    cacheMap.delete(oldestKey);
  }
}

module.exports = {
  fetchUpstream,
  coalesceInFlight,
  setBoundedCache,
  formatUpstreamError,
};
