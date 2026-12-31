import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSampleData } from '../data/sampleData.ts';
import {
  checkUpi,
  genCode,
  isValidEmail,
  isValidIsoDate,
  sanitizeText,
  uid,
  upiUrl,
  waPhone,
  waUrl,
} from './format.ts';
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
  remainingToPay,
  rupees,
  splitRest,
  toPaise,
} from './ledger.ts';
import { diffGroup, rebaseGroup } from './sync.ts';

describe('Evenly ledger & math', () => {
  it('parses and formats paise accurately', () => {
    assert.equal(toPaise('₹1,234.50'), 123450);
    assert.equal(toPaise(''), 0);
    assert.equal(toPaise('-500'), 0);
    assert.equal(toPaise('NaN'), 0);
    assert.equal(toPaise('99999999'), 9999999900);
    assert.equal(toPaise('0.29'), 29);
    assert.equal(toPaise('33.333'), 3333);
    assert.equal(toPaise('90071992547409.91'), Number.MAX_SAFE_INTEGER);
    assert.equal(toPaise('90071992547409.92'), 0);
    assert.equal(fmt(960000), '₹9,600');
    assert.equal(fmt(-12550), '−₹125.50');
  });

  it('splits bills equally with exact rupee remainder distribution', () => {
    const res = computeShares(200, 'equal', [
      { id: 'a', on: true, val: '' },
      { id: 'b', on: true, val: '' },
      { id: 'c', on: true, val: '' },
    ]);
    assert.deepEqual(res.shares, { a: 67, b: 67, c: 66 });
  });

  it('validates exact, percent, and weighted share modes and rejects negatives', () => {
    const exactBad = computeShares(1000, 'exact', [
      { id: 'a', on: true, val: '4' },
      { id: 'b', on: true, val: '4' },
    ]);
    assert.equal(exactBad.left, 200);

    const exactNeg = computeShares(1000, 'exact', [
      { id: 'a', on: true, val: '-1' },
      { id: 'b', on: true, val: '11' },
    ]);
    assert.ok(exactNeg.error);

    const pctNeg = computeShares(1000, 'percent', [
      { id: 'a', on: true, val: '-10' },
      { id: 'b', on: true, val: '110' },
    ]);
    assert.ok(pctNeg.error);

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

    const nonIntTotal = computeShares(100.5, 'equal', [{ id: 'a', on: true, val: '' }]);
    assert.ok(nonIntTotal.error);
  });

  it('splits itemised bills proportionally with tax/tip and deduplicates participants', () => {
    const res = itemShares(1100, [
      { name: 'Curry', price: '6', who: ['a', 'b', 'a'] },
      { name: 'Bread', price: '4', who: ['a'] },
    ]);
    assert.equal(res.items, 1000);
    assert.equal((res.shares!.a || 0) + (res.shares!.b || 0), 1100);
    assert.equal(res.shares!.a, 770);
    assert.equal(res.shares!.b, 330);
  });

  it('holds every split type to the bill rule, and lets a single part be under ₹1', () => {
    const two = [{ id: 'a', on: true, val: '1' }, { id: 'b', on: true, val: '1' }];
    for (const mode of ['equal', 'exact', 'percent', 'shares'] as const) {
      assert.equal(computeShares(100, mode, two).error, 'Enter a bill amount greater than ₹1.');
    }
    assert.equal(itemShares(100, [{ name: 'Tea', price: '1', who: ['a'] }]).error, 'Enter a bill amount greater than ₹1.');
    assert.deepEqual(computeShares(101, 'equal', two).shares, { a: 51, b: 50 });
  });

  it('splits very large bills to the exact paisa and shows them without rounding', () => {
    for (const total of [100000000100, 900719925474099, Number.MAX_SAFE_INTEGER - 6]) {
      const people = (vals: string[]) => vals.map((val, i) => ({ id: `p${i}`, on: true, val }));
      const splits = [
        computeShares(total, 'equal', people(['', '', ''])),
        computeShares(total, 'percent', people(['33.34', '33.33', '33.33'])),
        computeShares(total, 'shares', people(['1', '2.5', '7'])),
        computeShares(total, 'exact', people([rupees(total - 1), '0.01'])),
        itemShares(total, [{ name: 'x', price: '100', who: ['a', 'b', 'c'] }, { name: 'y', price: '7', who: ['b'] }]),
      ];
      for (const s of splits) {
        assert.equal(s.error, undefined);
        assert.equal(Object.values(s.shares!).reduce((x, y) => x + y, 0), total);
      }
      assert.equal(toPaise(rupees(total)), total);
    }
    assert.equal(fmt(Number.MAX_SAFE_INTEGER), '₹9,00,71,99,25,47,409.91');
    assert.equal(rupees(12550), '125.5');
    assert.equal(rupees(12505), '125.05');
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

  it('validates UPI IDs, WhatsApp URLs, emails, ISO dates, and text sanitization', () => {
    assert.equal(checkUpi('asha@bank'), '');
    assert.ok(checkUpi('not-a-upi'));
    assert.equal(waPhone('9876543210'), '919876543210');
    assert.equal(waPhone('098765 43210'), '919876543210');
    assert.equal(waUrl('invalid', 'Hi'), '');
    assert.ok(waUrl('9876543210', 'Hi').startsWith('https://wa.me/919876543210?text='));

    assert.equal(upiUrl('bad-upi', 'Asha', 1000, 'Goa', false), '');
    assert.equal(upiUrl('asha@bank', 'Asha', -100, 'Goa', false), '');
    assert.equal(upiUrl('asha@bank', 'Asha', 0, 'Goa', false), '');
    const safeUpi = upiUrl('asha@bank', 'Asha\nTest', 12550, 'Evenly\x00Trip', false);
    assert.ok(safeUpi.startsWith('upi://pay?pa=asha%40bank&pn=Asha%20Test&am=125.50&cu=INR'));

    assert.equal(isValidEmail('neha.r.connect@gmail.com'), true);
    assert.equal(isValidEmail('not-an-email'), false);
    assert.equal(isValidIsoDate('2026-12-24'), true);
    assert.equal(isValidIsoDate('2026-02-31'), false);
    assert.equal(sanitizeText('  Hello\x00\nWorld  ', 20), 'Hello World');
  });

  it('generates unique CSPRNG IDs and valid 8-char invite codes', () => {
    const codes = new Set<string>();
    const ids = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const c = genCode();
      assert.match(c, /^[A-HJ-NP-Z2-9]{8}$/);
      codes.add(c);
      ids.add(uid());
    }
    assert.equal(codes.size, 40);
    assert.equal(ids.size, 40);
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

describe('Remaining to pay', () => {
  it('leaves out payments already waiting for confirmation, so nobody pays twice', () => {
    assert.equal(remainingToPay({ net: -50000, outClaim: 0 }), 50000);
    assert.equal(remainingToPay({ net: -50000, outClaim: 20000 }), 30000);
    assert.equal(remainingToPay({ net: -50000, outClaim: 50000 }), 0);
    assert.equal(remainingToPay({ net: -50000, outClaim: 60000 }), 0);
    assert.equal(remainingToPay({ net: 50000, outClaim: 0 }), 0);
  });
});
