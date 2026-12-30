import test from 'node:test';
import assert from 'node:assert/strict';
import type { Group } from '../types/evenly';
import { diffGroup, fromRow, rebaseGroup } from './sync';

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
