export type InitStatus = 'loading' | 'ready' | 'error';

export type InitEvent = 'boot_start' | 'boot_success' | 'boot_error' | 'retry';

export const LOADING_BRAND_TEXT = 'Getting everything even...';

/**
 * Generous timeout (55s) so a sleeping Render free-tier web service has
 * enough time to wake up on first request without failing prematurely.
 */
export const DEFAULT_INIT_TIMEOUT_MS = 55_000;

export function nextInitState(current: InitStatus, event: InitEvent): InitStatus {
  switch (event) {
    case 'boot_start':
      return current === 'ready' ? 'ready' : 'loading';
    case 'boot_success':
      return 'ready';
    case 'boot_error':
      return current === 'ready' ? 'ready' : 'error';
    case 'retry':
      return 'loading';
    default:
      return current;
  }
}

export function isTransientInitFailure(err: unknown, isOnline = true): boolean {
  if (!isOnline) return true;
  if (!err) return false;

  if (typeof err === 'object') {
    const obj = err as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      name?: unknown;
      message?: unknown;
    };
    const status = Number(obj.status ?? obj.statusCode ?? NaN);
    if (Number.isFinite(status)) {
      if (status === 0 || status === 408 || status === 429 || status >= 500) return true;
    }
    const name = String(obj.name || '');
    if (name === 'TimeoutError' || name === 'AbortError' || name === 'TypeError') {
      return true;
    }
    const code = String(obj.code || '').toUpperCase();
    // Schema migration gaps (missing optional table/column) shouldn't brick login/boot
    if (code === 'PGRST205' || code === 'PGRST204' || code === '42P01' || code === '42703') {
      return false;
    }
  }

  const msg = String(
    typeof err === 'object' && err && 'message' in err
      ? (err as { message?: unknown }).message
      : err
  ).toLowerCase();

  if (!msg) return false;
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('offline') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('500') ||
    msg.includes('econn') ||
    msg.includes('fetch')
  );
}

export function formatInitErrorMessage(err: unknown, isOnline = true): string {
  if (!isOnline) {
    return 'You appear to be offline. Check your internet connection and tap Retry.';
  }
  const msg = String(
    typeof err === 'object' && err && 'message' in err
      ? (err as { message?: unknown }).message
      : err || ''
  ).toLowerCase();

  if (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('wake')
  ) {
    return 'The server is taking longer than expected to wake up. Please tap Retry.';
  }
  return 'Could not connect and load your data right now. Please tap Retry.';
}
