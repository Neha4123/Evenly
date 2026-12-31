import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { upiUrl } from './format';
import { payableUpi, reminderPayLine, TEST_MODE } from './testing';

test('while testing, no payment link, UPI ID or request for money can come out', () => {
  assert.equal(TEST_MODE, true);
  assert.equal(upiUrl('asha@bank', 'Asha', 125000, 'Goa'), '');
  assert.equal(payableUpi('asha@bank'), '');
  assert.match(reminderPayLine('asha@bank'), /don’t send real money/);
  assert.doesNotMatch(reminderPayLine('asha@bank'), /asha@bank/);
});

test('switching back later restores the normal payment details', () => {
  assert.equal(payableUpi(' asha@bank ', false), 'asha@bank');
  assert.equal(reminderPayLine('asha@bank', false), ' You can send it to asha@bank.');
  assert.equal(reminderPayLine('', false), '');
});

test('no payment app or gateway address is written anywhere else in the app or server', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? files(join(dir, f.name)) : /\.(ts|tsx)$/.test(f.name) && !/\.test\./.test(f.name) ? [join(dir, f.name)] : []
    );
  const hits = [...files('src'), 'server.ts', 'index.html'].filter((f) =>
    /upi:\/\/|tez:\/\/|gpay:\/\/|phonepe:\/\/|paytmmp:\/\/|razorpay|js\.stripe|@stripe|checkout\.js/i.test(readFileSync(f, 'utf8'))
  );
  assert.deepEqual(hits, [join('src', 'utils', 'format.ts')]);
});
