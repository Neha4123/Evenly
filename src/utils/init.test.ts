import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_INIT_TIMEOUT_MS,
  formatInitErrorMessage,
  isTransientInitFailure,
  LOADING_BRAND_TEXT,
  nextInitState,
} from './init';

test('initialization state machine transitions cleanly without re-showing full loader after ready', () => {
  assert.equal(LOADING_BRAND_TEXT, 'Getting everything even...');
  assert.ok(DEFAULT_INIT_TIMEOUT_MS >= 30_000, 'timeout should accommodate Render cold starts');

  assert.equal(nextInitState('loading', 'boot_success'), 'ready');
  assert.equal(nextInitState('loading', 'boot_error'), 'error');
  assert.equal(nextInitState('error', 'retry'), 'loading');

  // Once ready, background navigation/auth refreshes must never flash the full-screen loader or error
  assert.equal(nextInitState('ready', 'boot_start'), 'ready');
  assert.equal(nextInitState('ready', 'boot_error'), 'ready');
});

test('isTransientInitFailure identifies offline, timeouts, 5xx, and network errors while ignoring missing optional migrations', () => {
  assert.equal(isTransientInitFailure(null, false), true);
  assert.equal(isTransientInitFailure({ status: 503, message: 'Service Unavailable' }), true);
  assert.equal(isTransientInitFailure({ status: 502 }), true);
  assert.equal(isTransientInitFailure({ status: 500 }), true);
  assert.equal(isTransientInitFailure({ name: 'TimeoutError', message: 'timeout' }), true);
  assert.equal(isTransientInitFailure(new TypeError('Failed to fetch')), true);
  assert.equal(isTransientInitFailure({ message: 'Load failed' }), true);

  assert.equal(isTransientInitFailure({ code: 'PGRST205', status: 404 }), false);
  assert.equal(isTransientInitFailure({ code: '42P01', message: 'relation does not exist' }), false);
});

test('formatInitErrorMessage produces safe user-facing copy for offline, cold-start timeout, and generic failures', () => {
  assert.match(formatInitErrorMessage(null, false), /offline/i);
  assert.match(formatInitErrorMessage({ name: 'TimeoutError', message: 'timeout' }, true), /wake up/i);
  assert.match(formatInitErrorMessage({ status: 503, message: '503' }, true), /wake up/i);
  assert.match(formatInitErrorMessage(new Error('boom'), true), /Retry/i);
});
