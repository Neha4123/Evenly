import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Group } from '../types/evenly';
import { completeRow, diffGroup, fromRow, PAGE, rebaseGroup, stampVersions } from './sync';

function makeGroup(): Group {
  return {
    id: 'g1',
    name: 'Goa Trip',
    me: 'm1',
    code: 'ABCD2345',
    invite: true,
    owner: 'uid-owner',
    createdAt: 1000,
    updatedAt: 1000,
    members: [
      { id: 'm1', name: 'Asha', upi: 'asha@upi', phone: '9876543210', uid: 'uid-owner' },
      { id: 'm2', name: 'Kabir', upi: 'kabir@upi', phone: '9876501234', uid: 'uid-kabir' },
    ],
    expenses: [
      {
        id: 'e1',
        desc: 'Dinner',
        amount: 100000,
        paidBy: 'm1',
        by: 'm1',
        mode: 'equal',
        shares: { m1: 50000, m2: 50000 },
        at: 2000,
        date: '2026-12-30',
      },
    ],
    settlements: [
      {
        id: 's1',
        from: 'm2',
        to: 'm1',
        amount: 50000,
        status: 'confirmed',
        at: 3000,
        confirmedAt: 4000,
        ageDays: 1,
        within7: true,
      },
    ],
    reminders: [],
  };
}

test('diffGroup emits settlement undo transition cleanly from confirmed to rejected', () => {
  const prev = makeGroup();
  const next = makeGroup();
  next.settlements[0] = {
    id: 's1',
    from: 'm2',
    to: 'm1',
    amount: 50000,
    status: 'rejected',
    at: 3000,
    undoneAt: 5000,
    rejectedAt: 5000,
    note: 'Confirmed by mistake',
  };

  const ops = diffGroup(prev, next);
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0], {
    op: 'settlement',
    id: 's1',
    from: 'm2',
    to: 'm1',
    amount: 50000,
    status: 'rejected',
    note: 'Confirmed by mistake',
    undoneAt: 5000,
  });
});

test('diffGroup emits member contact update when profile details change', () => {
  const prev = makeGroup();
  const next = makeGroup();
  next.members[0].upi = 'asha.new@okaxis';
  const ops = diffGroup(prev, next);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].op, 'member');
  assert.equal(ops[0].id, 'm1');
  assert.equal(ops[0].upi, 'asha.new@okaxis');
});

test('rebaseGroup preserves concurrent remote settlement confirmation over stale local state', () => {
  const base = makeGroup();
  base.settlements[0] = { id: 's1', from: 'm2', to: 'm1', amount: 50000, status: 'claimed', at: 3000 };

  const remote = makeGroup(); // status is confirmed remotely

  const local = makeGroup();
  local.settlements[0] = { id: 's1', from: 'm2', to: 'm1', amount: 50000, status: 'claimed', at: 3000, note: 'Sent via GPay' };

  const { group } = rebaseGroup(remote, base, local);
  assert.equal(group.settlements[0].status, 'confirmed');
});

test('fromRow maps Supabase row contacts, shares, weights, and pcts cleanly', () => {
  const mapped = fromRow({
    id: 'g9',
    code: 'WXYZ6789',
    invite: true,
    name: 'Flat 4B',
    owner: 'u1',
    closed: false,
    members: [
      { id: 'm1', name: 'Asha', pos: 0, uid: 'u1', contact: [{ upi: 'asha@okicici', phone: '+919876543210' }] },
      { id: 'm2', name: 'Rohan', pos: 1, contact: null },
    ],
    expenses: [
      {
        id: 'e1',
        desc: 'Wifi',
        amount: 99900,
        paidBy: 'm1',
        by: 'm1',
        mode: 'percent',
        date: '2026-12-29',
        at: 1000,
        parts: [
          { m: 'm1', a: 49950, p: 50 },
          { m: 'm2', a: 49950, p: 50 },
        ],
        changes: [],
      },
    ],
    settlements: [],
    reminders: [],
  });

  assert.equal(mapped.members[0].upi, 'asha@okicici');
  assert.equal(mapped.members[1].upi, '');
  assert.deepEqual(mapped.expenses[0].shares, { m1: 49950, m2: 49950 });
  assert.deepEqual(mapped.expenses[0].pcts, { m1: 50, m2: 50 });
});

test('completeRow fetches the pages behind a full list and leaves short lists alone', async () => {
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: `e${i}` }));
  const asked: string[] = [];
  const row: Record<string, any> = { expenses: all.slice(500, 500 + PAGE), settlements: [{ id: 's1' }] };
  await completeRow(row, async (list, from, to) => {
    asked.push(`${list} ${from}-${to}`);
    return all.slice(from, to + 1);
  });
  assert.equal(row.expenses.length, 2300);
  assert.equal(new Set(row.expenses.map((e: any) => e.id)).size, 2300);
  assert.equal(row.settlements.length, 1);
  assert.deepEqual(asked, ['expenses 0-999', 'expenses 1000-1999', 'expenses 2000-2999']);
});

test('stampVersions takes over the edit times of the database and ignores an empty answer', () => {
  const g = { expenses: [{ id: 'a', editedAt: 5 }, { id: 'b', editedAt: 7 }] } as any;
  stampVersions(g, null);
  assert.equal(g.expenses[0].editedAt, 5);
  stampVersions(g, { versions: { a: 99 } });
  assert.deepEqual(g.expenses.map((e: any) => e.editedAt), [99, 7]);
});

test('every place that loads groups also loads the rest of a long history', () => {
  const store = readFileSync(new URL('../store/evenlyStore.ts', import.meta.url), 'utf8');
  const loads = store.match(/\.select\(GROUP_SELECT\)/g)?.length;
  assert.ok(loads);
  assert.equal(store.match(/[( ]withFullHistory(\(row\)\)|\))/g)?.length, loads);
});
