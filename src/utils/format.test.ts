import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkUpi,
  inviteOpen,
  inviteText,
  formatCode,
  isValidEmail,
  isValidIsoDate,
  normalizeCode,
  sanitizeText,
  upiUrl,
  waShareUrl,
  waUrl,
} from './format';

test('waShareUrl builds universal WhatsApp share link with encoded message', () => {
  const href = waShareUrl('Join Goa Trip: https://evenly.example/#join=ABCD2345');
  assert.ok(href.startsWith('https://wa.me/?text='));
  assert.ok(href.includes(encodeURIComponent('Join Goa Trip: https://evenly.example/#join=ABCD2345')));
});

test('waUrl formats Indian 10-digit numbers with +91 prefix and rejects invalid phones', () => {
  assert.equal(waUrl('98765 43210', 'Hi'), 'https://wa.me/919876543210?text=Hi');
  assert.equal(waUrl('', 'Hi'), '');
  assert.equal(waUrl('123', 'Hi'), '');
});

test('upiUrl validates UPI format, amount range, and INR currency', () => {
  const link = upiUrl('asha@okaxis', 'Asha', 125000, 'Evenly - Goa', false);
  assert.ok(link.startsWith('upi://pay?'));
  assert.ok(link.includes('pa=asha%40okaxis'));
  assert.ok(link.includes('am=1250'));
  assert.ok(link.includes('cu=INR'));
  assert.ok(upiUrl('asha@okaxis', 'Asha', 250000000050, 'Note', false).includes('am=2500000000.50&'));
  assert.equal(upiUrl('bad upi', 'Asha', 125000, 'Note', false), '');
  assert.equal(upiUrl('asha@okaxis', 'Asha', 0, 'Note', false), '');
});

test('checkUpi, formatCode, normalizeCode, and validation helpers behave cleanly', () => {
  assert.equal(checkUpi('asha.m@oksbi'), '');
  assert.notEqual(checkUpi('invalid upi'), '');
  assert.equal(formatCode('ab-cd 2345'), 'ABCD-2345');
  assert.equal(normalizeCode('ab-cd 2345'), 'ABCD2345');
  assert.equal(isValidEmail('asha@example.com'), true);
  assert.equal(isValidEmail('bad@email'), false);
  assert.equal(isValidIsoDate('2026-12-30'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(sanitizeText('  hello\x00world  ', 10), 'hello worl');
});

test('the invite carries a welcome, the link and the code, also through a WhatsApp link', () => {
  const text = inviteText({ friend: 'Kabir & Co', sender: 'Asha', group: 'Goa #1', code: 'ABCDEFGH', origin: 'https://x.test' });
  assert.match(text, /^Hi Kabir & Co! This is Asha\. Welcome to our group “Goa #1”/);
  assert.match(text, /https:\/\/x\.test\/#join=ABCDEFGH/);
  assert.match(text, /ABCD-EFGH/);
  const url = new URL(waUrl('+919876543210', text));
  assert.equal(url.pathname, '/919876543210');
  assert.equal(url.searchParams.get('text'), text);
});

test('no invite goes out while the link is paused, expired or not made yet', () => {
  assert.equal(inviteOpen({ code: 'ABCDEFGH' }), true);
  assert.equal(inviteOpen({ code: '' }), false);
  assert.equal(inviteOpen({ code: 'ABCDEFGH', invite: false }), false);
  assert.equal(inviteOpen({ code: 'ABCDEFGH', inviteUntil: 5 }, 6), false);
});
