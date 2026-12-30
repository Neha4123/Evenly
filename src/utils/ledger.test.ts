import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSampleData } from '../data/sampleData.ts';
import { checkUpi, waPhone } from './format.ts';
import {
  alerts,
  calc,
  computeShares,
  DAY,
  fmt,
  itemShares,
  ledger,
  lots,
  metrics,
  pairs,
  splitRest,
  toPaise,
} from './ledger.ts';
import { diffGroup, rebaseGroup } from './sync.ts';

describe('Evenly ledger & math', () => {
  it('parses and formats paise accurately', () => {
    assert.equal(toPaise('₹1,234.50'), 123450);
    assert.equal(toPaise(''), 0);
    assert.equal(fmt(960000), '₹9,600');
    assert.equal(fmt(-12550), '−₹125.50');
  });

  it('splits bills equally with exact rupee remainder distribution', () => {
    const res = computeShares(100, 'equal', [
      { id: 'a', on: true, val: '' },
      { id: 'b', on: true, val: '' },
      { id: 'c', on: true, val: '' },
    ]);
    assert.deepEqual(res.shares, { a: 34, b: 33, c: 33 });
  });

  it('validates exact, percent, and weighted share modes', () => {
    const exactBad = computeShares(1000, 'exact', [
      { id: 'a', on: true, val: '4' },
      { id: 'b', on: true, val: '4' },
    ]);
    assert.equal(exactBad.left, 200);

    const pctOk = computeShares(1000, 'percent', [
      { id: 'a', on: true, val: '70' },
      { id: 'b', on: true, val: '30' },
    ]);
    assert.deepEqual(pctOk.shares, { a: 700, b: 300 });

    const wtOk = computeShares(1200, 'shares', [
      { id: 'a', on: true, val: '2' },
      { id: 'b', on: true, val: '1' },
    ]);
    assert.deepEqual(wtOk.shares, { a: 800, b: 400 });
  });

  it('splits itemised bills proportionally with tax/tip', () => {
    const res = itemShares(1100, [
      { name: 'Curry', price: '6', who: ['a', 'b'] },
      { name: 'Bread', price: '4', who: ['a'] },
    ]);
    assert.equal(res.items, 1000);
    assert.equal((res.shares!.a || 0) + (res.shares!.b || 0), 1100);
    assert.equal(res.shares!.a, 770);
    assert.equal(res.shares!.b, 330);
  });

  it('splits remaining amount across unchecked amounts', () => {
    const res = splitRest(1000, [
      { id: 'a', on: true, val: '4' },
      { id: 'b', on: true, val: '' },
      { id: 'c', on: true, val: '' },
    ]);
    assert.deepEqual(res.vals, { b: '3', c: '3' });
  });

  it('computes FIFO lots, overdue state, and alerts on sample data', () => {
    const now = Date.now();
    const data = createSampleData(now);
    const goa = data.groups.find((g) => g.id === 'goa')!;
    const flat = data.groups.find((g) => g.id === 'flat')!;

    const goaLed = ledger(goa);
    assert.equal(goaLed.claimed('meera', 'me'), 160000);

    const flatPairs = pairs(flat, 'me', now);
    const tara = flatPairs.find((p) => p.other === 'tara')!;
    assert.equal(tara.net, -67000); // owes 1230 - 560 = 670
    assert.equal(tara.state, 'overdue');

    const l = lots(data.groups[2]); // Friday dinners all confirmed
    assert.equal(l.open.length, 0);

    const al = alerts(data.groups, now, (g) => g.me);
    assert.ok(al.some((a) => a.type === 'confirm' && a.g === 'goa'));
    assert.ok(al.some((a) => a.type === 'overdue' && a.g === 'flat'));

    const m = metrics(data.groups, now);
    assert.equal(m.groups, 3);
    assert.equal(m.confirmed, 2);
  });

  it('evaluates calculator expressions and catches division by zero', () => {
    assert.equal(calc('(1200 + 300) ÷ 3').value, 500);
    assert.equal(calc('10 × 2.5').value, 25);
    assert.equal(calc('5 / 0').error, 'Cannot divide by zero.');
  });

  it('validates UPI IDs and normalises WhatsApp phone numbers', () => {
    assert.equal(checkUpi('asha@bank'), '');
    assert.ok(checkUpi('not-a-upi'));
    assert.equal(waPhone('9876543210'), '919876543210');
    assert.equal(waPhone('098765 43210'), '919876543210');
  });

  it('diffs and rebases group changes cleanly', () => {
    const now = Date.now();
    const base = createSampleData(now).groups[0];
    const local = JSON.parse(JSON.stringify(base));
    local.name = 'Goa 2026';
    const ops = diffGroup(base, local);
    assert.ok(ops.some((op) => op.op === 'group' && op.name === 'Goa 2026'));

    const remote = JSON.parse(JSON.stringify(base));
    remote.expenses[0].editedAt = now + DAY;
    local.expenses[0].desc = 'Updated villa';
    const rebased = rebaseGroup(remote, base, local);
    assert.equal(rebased.group.name, 'Goa 2026');
    assert.deepEqual(rebased.lost, ['Beach house']);
  });
});
