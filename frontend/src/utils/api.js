export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

/**
 * Builds an environment-safe backend API URL:
 * uses relative paths in local dev (Vite proxy) and VITE_API_URL in production builds.
 */
export function apiUrl(path) {
  const cleanPath = String(path || '').startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${cleanPath}` : cleanPath;
}

function sleepAbortable(ms, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(!signal?.aborted);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createAbortError(message = 'Aborted') {
  try {
    return new DOMException(message, 'AbortError');
  } catch {
    return Object.assign(new Error(message), { name: 'AbortError' });
  }
}

/**
 * Fetches JSON with per-attempt timeout (15-20s), strict caller AbortSignal isolation,
 * and silent automatic retries on transient network, timeout, or 5xx/429 responses.
 * @param {string} url
 * @param {{ signal?: AbortSignal, timeoutMs?: number, retryDelays?: number[] }} [options]
 */
export async function fetchJsonWithResilience(
  url,
  { signal = undefined, timeoutMs = 18000, retryDelays = [700, 1200] } = {}
) {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const maxAttempts = 1 + retryDelays.length;
  let lastError;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    const attemptController = new AbortController();
    let timedOut = false;
    const onParentAbort = () => attemptController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    const timeoutId = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, timeoutMs);

    try {
      const res = await fetch(url, { signal: attemptController.signal });
      if (signal?.aborted) {
        throw createAbortError();
      }
      if (!res.ok) {
        const err = Object.assign(new Error(`Request failed (${res.status})`), {
          status: res.status,
          isTransient: res.status === 408 || res.status === 429 || res.status >= 500,
        });
        throw err;
      }
      const data = await res.json();
      if (signal?.aborted) {
        throw createAbortError();
      }
      return data;
    } catch (err) {
      if (signal?.aborted || (!timedOut && err?.name === 'AbortError')) {
        throw createAbortError();
      }

      const isTransient = timedOut || err?.isTransient !== false;
      if (timedOut) {
        lastError = Object.assign(new Error(`Request timed out after ${timeoutMs}ms`), {
          isTransient: true,
          isTimeout: true,
        });
      } else {
        lastError = err;
      }

      const hasMoreRetries = attempt < maxAttempts - 1 && isTransient;
      if (!hasMoreRetries) {
        throw lastError;
      }

      const okToContinue = await sleepAbortable(retryDelays[attempt], signal);
      if (!okToContinue) {
        throw createAbortError();
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError || new Error('Request failed');
}
