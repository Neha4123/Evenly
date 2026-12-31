import { TEST_MODE } from './testing';
import type {
  AlertItem,
  ClosedLot,
  Expense,
  Group,
  Lot,
  Metrics,
  OpenLot,
  PairState,
  PairStatus,
  PairSummary,
  SplitMode,
} from '../types/evenly';
import { billPaiseError, MAX_EXACT_PAISE } from './bill';

export const DAY = 864e5;
export const LIMIT = 7;

export function toPaise(v: string | number | null | undefined): number {
  const raw = String(v ?? '').replace(/[,\s₹]/g, '').trim();
  if (!raw || raw.startsWith('-')) return 0;
  const plain = /^(\d+)(?:\.(\d{0,2}))?$/.exec(raw);
  // Plain amounts are read digit by digit, because multiplying a large one by 100 can lose a paisa.
  const paise = plain ? Number(plain[1] + (plain[2] || '').padEnd(2, '0')) : Math.round(Number(raw) * 100);
  return paise > 0 && paise <= MAX_EXACT_PAISE ? paise : 0;
}

export function fmt(paise: number): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const dec = abs % 100;
  const whole = (abs - dec) / 100;
  return (neg ? '−' : '') + '₹' + whole.toLocaleString('en-IN') + (dec ? '.' + String(dec).padStart(2, '0') : '');
}

export function rupees(paise: number): string {
  if (!paise) return '';
  const dec = paise % 100;
  return String((paise - dec) / 100) + (dec ? `.${String(dec).padStart(2, '0').replace(/0$/, '')}` : '');
}

export function live(g: Group): Expense[] {
  return (g.expenses || []).filter((e) => !e.cancelled);
}

export function ledger(g: Group) {
  const map: Record<string, number> = {};
  const add = (from: string, to: string, amt: number) => {
    if (from === to) return;
    const k = `${from}>${to}`;
    map[k] = (map[k] || 0) + amt;
  };
  live(g).forEach((e) => {
    for (const m in e.shares) {
      add(m, e.paidBy, e.shares[m]);
    }
  });
  (g.settlements || []).forEach((s) => {
    if (s.status === 'confirmed') add(s.to, s.from, s.amount);
  });
  return {
    net(a: string, b: string): number {
      return (map[`${a}>${b}`] || 0) - (map[`${b}>${a}`] || 0);
    },
    claimed(from: string, to: string): number {
      return (g.settlements || []).reduce(
        (acc, s) => acc + (s.status === 'claimed' && s.from === from && s.to === to ? s.amount : 0),
        0
      );
    },
  };
}

export function lots(g: Group): { open: OpenLot[]; closed: ClosedLot[]; all: Lot[] } {
  const buckets: Record<string, { a: string; b: string; list: Array<{ t: number; debtor: string; creditor: string; amt: number; pay: boolean; date?: string; eid?: string }> }> = {};
  const allLots: Lot[] = [];

  const push = (
    p1: string,
    p2: string,
    entry: { t: number; debtor: string; creditor: string; amt: number; pay: boolean; date?: string; eid?: string }
  ) => {
    const k = p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
    if (!buckets[k]) {
      buckets[k] = { a: p1 < p2 ? p1 : p2, b: p1 < p2 ? p2 : p1, list: [] };
    }
    buckets[k].list.push(entry);
  };

  live(g).forEach((e) => {
    for (const m in e.shares) {
      if (m !== e.paidBy) {
        push(m, e.paidBy, {
          t: e.at,
          debtor: m,
          creditor: e.paidBy,
          amt: e.shares[m],
          pay: false,
          date: e.date || '',
          eid: e.id,
        });
      }
    }
  });

  (g.settlements || []).forEach((s) => {
    if (s.status === 'confirmed' && s.from !== s.to) {
      push(s.from, s.to, {
        t: s.confirmedAt ?? s.at,
        debtor: s.from,
        creditor: s.to,
        amt: s.amount,
        pay: true,
      });
    }
  });

  Object.keys(buckets).forEach((k) => {
    const b = buckets[k];
    const q: Record<string, Lot[]> = { [b.a]: [], [b.b]: [] };

    const consume = (arr: Lot[], amt: number, t: number, how: 'paid' | 'offset'): number => {
      while (amt > 0 && arr.length) {
        const head = arr[0];
        const take = Math.min(head.left, amt);
        head.parts.push({ amount: take, t, how });
        head.left -= take;
        amt -= take;
        if (!head.left) arr.shift();
      }
      return amt;
    };

    const addLot = (
      from: string,
      to: string,
      amt: number,
      entry: { t: number; date?: string; eid?: string }
    ) => {
      const lot: Lot = {
        from,
        to,
        amount: amt,
        left: amt,
        at: entry.t,
        date: entry.date || '',
        eid: entry.eid || '',
        parts: [],
      };
      allLots.push(lot);
      q[from].push(lot);
    };

    b.list
      .sort((x, y) => x.t - y.t)
      .forEach((ev) => {
        const rem = ev.pay
          ? consume(q[ev.debtor], ev.amt, ev.t, 'paid')
          : consume(q[ev.creditor], ev.amt, ev.t, 'offset');
        if (rem > 0) {
          if (ev.pay) addLot(ev.creditor, ev.debtor, rem, ev);
          else addLot(ev.debtor, ev.creditor, rem, ev);
        }
      });
  });

  const open: OpenLot[] = [];
  const closed: ClosedLot[] = [];
  allLots.forEach((lot) => {
    if (lot.left) {
      open.push({ from: lot.from, to: lot.to, amount: lot.left, since: lot.at, date: lot.date, lot });
    }
    lot.parts.forEach((p) => {
      closed.push({
        from: lot.from,
        to: lot.to,
        amount: p.amount,
        createdAt: lot.at,
        settledAt: p.t,
        how: p.how,
      });
    });
  });

  return { open, closed, all: allLots };
}

export function dueWhen(p: Pick<PairSummary, 'dueIn'>): string {
  return p.dueIn <= 0 ? 'today' : p.dueIn === 1 ? 'tomorrow' : `in ${p.dueIn} days`;
}

function dayDiff(fromTs: number, toTs: number): number {
  const a = new Date(fromTs);
  const b = new Date(toTs);
  return Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
      DAY
  );
}

export function pairs(g: Group, me: string, now = Date.now()): PairSummary[] {
  const led = ledger(g);
  const lotData = lots(g);
  const out: PairSummary[] = [];

  (g.members || []).forEach((m) => {
    if (m.id === me) return;
    const net = led.net(m.id, me);
    const inClaim = led.claimed(m.id, me);
    const outClaim = led.claimed(me, m.id);
    if (!net && !inClaim && !outClaim) return;

    let since = 0;
    let date = '';
    let paid = 0;
    lotData.open.forEach((ol) => {
      if ((ol.from === m.id && ol.to === me) || (ol.from === me && ol.to === m.id)) {
        if (!since || ol.since < since) {
          since = ol.since;
          date = ol.date;
        }
        ol.lot.parts.forEach((p) => {
          if (p.how === 'paid') paid += p.amount;
        });
      }
    });

    const days = since ? Math.floor((now - since) / DAY) : 0;
    const daysLeft = since ? Math.max(0, Math.ceil((since + 7 * DAY - now) / DAY)) : 7;
    const dueIn = since ? Math.max(0, dayDiff(now, since + 7 * DAY)) : 7;
    const state: PairState = net ? (now - since > 7 * DAY ? 'overdue' : daysLeft <= 2 ? 'soon' : 'open') : 'even';
    const status: PairStatus = net
      ? (net > 0 ? inClaim : outClaim) > 0
        ? 'awaiting'
        : paid > 0
          ? 'partial'
          : 'pending'
      : inClaim || outClaim
        ? 'awaiting'
        : 'settled';

    out.push({
      other: m.id,
      name: m.name,
      upi: m.upi || '',
      net,
      inClaim,
      outClaim,
      since,
      date,
      dueAt: since ? since + 7 * DAY : 0,
      days,
      daysLeft,
      dueIn,
      state,
      status,
      age: state === 'overdue' ? 'past' : 'within',
      paid,
      original: Math.abs(net) + paid,
    });
  });

  return out;
}

/** What I still have to send: my debt less anything I already marked paid and is awaiting confirmation. */
export function remainingToPay(pair: Pick<PairSummary, 'net' | 'outClaim'>): number {
  return pair.net < 0 ? Math.max(0, -pair.net - pair.outClaim) : 0;
}

/** Hands out the paise left over from rounding, one each. It can be negative when a very large bill is divided. */
function spreadRemainder(shares: Record<string, number>, ids: string[], rem: number) {
  for (let i = 0; rem !== 0; i = (i + 1) % ids.length) {
    const step = rem > 0 ? 1 : -1;
    if (step < 0 && shares[ids[i]] <= 0) continue;
    shares[ids[i]] += step;
    rem -= step;
  }
}

export function computeShares(
  total: number,
  mode: SplitMode,
  list: Array<{ id: string; on: boolean; val: string }>
): { shares?: Record<string, number>; error?: string; left?: number } {
  const active = list.filter((p) => p.on);
  const billError = billPaiseError(total);
  if (billError) return { error: billError };
  if (!active.length) return { error: 'Pick at least one person to split between.' };

  const shares: Record<string, number> = {};

  if (mode === 'exact') {
    let sum = 0;
    for (const p of active) {
      const raw = String(p.val ?? '').replace(/[,\s₹]/g, '').trim();
      if (raw.startsWith('-')) return { error: 'Individual amounts cannot be negative.' };
      const val = raw ? toPaise(raw) : 0;
      if (raw && val === 0 && Number(raw) !== 0) return { error: 'Enter valid amounts for each person.' };
      shares[p.id] = val;
      sum += val;
    }
    if (sum < total) return { error: `${fmt(total - sum)} still to assign.`, left: total - sum };
    if (sum > total) return { error: `These add up to ${fmt(sum - total)} more than the bill.` };
  } else if (mode === 'percent') {
    const nums: number[] = [];
    for (const p of active) {
      const raw = String(p.val ?? '').trim();
      if (!raw) {
        nums.push(0);
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return { error: 'Percentages cannot be negative or invalid.' };
      nums.push(n);
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    const tol = 100 - 0.0051 * Math.max(1, active.length);
    if (sum < tol) return { error: `${Math.round((100 - sum) * 100) / 100}% still to assign.` };
    if (sum > 200 - tol) return { error: `These add up to ${Math.round((sum - 100) * 100) / 100}% more than 100%.` };
    let used = 0;
    active.forEach((p, i) => {
      shares[p.id] = Math.floor((total * nums[i]) / sum);
      used += shares[p.id];
    });
    spreadRemainder(shares, active.filter((_, i) => nums[i] > 0).map((p) => p.id), total - used);
  } else if (mode === 'shares') {
    const nums: number[] = [];
    for (const p of active) {
      const raw = String(p.val ?? '').trim();
      if (!raw) {
        nums.push(0);
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 1000) return { error: 'Shares must be valid positive numbers.' };
      nums.push(n);
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    if (!sum) return { error: 'Give at least one person a share.' };
    let used = 0;
    active.forEach((p, i) => {
      shares[p.id] = Math.floor((total * nums[i]) / sum);
      used += shares[p.id];
    });
    spreadRemainder(shares, active.filter((_, i) => nums[i] > 0).map((p) => p.id), total - used);
  } else {
    const base = Math.floor(total / active.length);
    let rem = total - base * active.length;
    active.forEach((p) => {
      shares[p.id] = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
    });
  }

  for (const k in shares) {
    if (!shares[k]) delete shares[k];
  }
  const allocated = Object.values(shares).reduce((a, b) => a + b, 0);
  if (allocated !== total) {
    return { error: 'Split amounts do not add up to the bill total.' };
  }
  return { shares };
}

export function itemShares(
  total: number,
  items: Array<{ name: string; price: string; who: string[] }>
): { shares?: Record<string, number>; items?: number; error?: string } {
  const rows = items.filter((it) => it.name.trim() || String(it.price).trim());
  const raw: Record<string, number> = {};
  let sum = 0;

  const billError = billPaiseError(total);
  if (billError) return { error: billError };
  if (!rows.length) return { error: 'Add at least one item and its price.' };

  for (let i = 0; i < rows.length; i++) {
    const it = rows[i];
    const p = toPaise(it.price);
    const label = it.name.trim() ? `“${it.name.trim()}”` : `item ${i + 1}`;
    if (!p) return { error: `Add a valid positive price for ${label}.` };
    const uniqueWho = Array.from(new Set(it.who.filter(Boolean)));
    if (!uniqueWho.length) return { error: `Pick who had ${label}.` };
    sum += p;
    for (let c = 0; c < uniqueWho.length; c++) {
      const m = uniqueWho[(c + i) % uniqueWho.length];
      raw[m] = (raw[m] || 0) + Math.floor(p / uniqueWho.length) + (c < p % uniqueWho.length ? 1 : 0);
    }
  }

  const keys = Object.keys(raw).filter((k) => raw[k]);
  if (!keys.length || sum <= 0) return { error: 'Add at least one priced item.' };
  const shares: Record<string, number> = {};
  let used = 0;
  keys.forEach((k) => {
    shares[k] = Math.floor((total * raw[k]) / sum);
    used += shares[k];
  });
  spreadRemainder(shares, keys, total - used);
  for (const k in shares) {
    if (!shares[k]) delete shares[k];
  }
  const allocated = Object.values(shares).reduce((a, b) => a + b, 0);
  if (allocated !== total) {
    return { error: 'Item shares could not be balanced to the bill total.' };
  }
  return { shares, items: sum };
}

export function splitRest(
  total: number,
  list: Array<{ id: string; on: boolean; val: string }>
): { vals?: Record<string, string>; error?: string } {
  const empty = list.filter((p) => p.on && !toPaise(p.val));
  const used = list.reduce((acc, p) => acc + (p.on ? toPaise(p.val) : 0), 0);
  const left = total - used;
  if (!total) return { error: 'Enter the total first.' };
  if (!empty.length) return { error: 'Everyone ticked already has an amount.' };
  if (left <= 0) return { error: 'Nothing is left to split.' };
  const base = Math.floor(left / empty.length);
  let rem = left - base * empty.length;
  const vals: Record<string, string> = {};
  empty.forEach((p) => {
    vals[p.id] = rupees(base + (rem > 0 ? 1 : 0));
    if (rem > 0) rem--;
  });
  return { vals };
}

export function alerts(groups: Group[], now: number, meOf: (g: Group) => string): AlertItem[] {
  const out: AlertItem[] = [];
  groups.forEach((g) => {
    const me = meOf(g);
    const nameOf = (id: string) => g.members.find((m) => m.id === id)?.name || 'Someone';

    live(g).forEach((e) => {
      const by = e.by || e.paidBy;
      if (now - e.at < 14 * DAY && by !== me && e.shares[me] && e.paidBy !== me) {
        out.push({
          key: `e:${e.id}`,
          type: 'expense',
          who: by,
          at: e.at,
          g: g.id,
          text: `${nameOf(by)} added “${e.desc}” in ${g.name}${e.paidBy === by ? '' : `, paid by ${nameOf(e.paidBy)}`}. Your part is ${fmt(e.shares[me])}.`,
        });
      }
      if (
        e.editedAt &&
        now - e.editedAt < 14 * DAY &&
        e.editedBy &&
        e.editedBy !== me &&
        (e.shares[me] || (e.disputed || {})[me] || e.paidBy === me)
      ) {
        const ch = (e.changes || []).find((c) => c.m === me && c.at === e.editedAt);
        const detail = ch
          ? `Your part went from ${fmt(ch.was)} to ${fmt(ch.became)}.`
          : 'Check your balance.';
        out.push({
          key: `x:${e.id}:${e.editedAt}`,
          type: 'expense',
          who: e.editedBy,
          at: e.editedAt,
          g: g.id,
          text: `${nameOf(e.editedBy)} edited “${e.desc}” in ${g.name}. ${detail}${(e.disputed || {})[me] ? ' You said it was wrong. Open it to say if it is right now.' : ''}`,
        });
      }
    });

    (g.expenses || []).forEach((e) => {
      if (
        e.cancelled &&
        e.cancelledAt &&
        now - e.cancelledAt < 14 * DAY &&
        e.cancelledBy &&
        e.cancelledBy !== me &&
        (e.shares[me] || e.paidBy === me)
      ) {
        out.push({
          key: `z:${e.id}`,
          type: 'expense',
          who: e.cancelledBy,
          at: e.cancelledAt,
          g: g.id,
          text: `${nameOf(e.cancelledBy)} cancelled “${e.desc}” in ${g.name}. Balances were adjusted.`,
        });
      }
    });

    (g.settlements || []).forEach((s) => {
      if (s.status === 'claimed' && s.to === me) {
        out.push({
          key: `c:${s.id}`,
          type: 'confirm',
          who: s.from,
          at: s.at,
          g: g.id,
          text: `${nameOf(s.from)} simulated a settlement of ${fmt(s.amount)} in ${g.name}. Confirm it to update your balance. No real money is involved.`,
        });
      }
      if (s.status === 'confirmed' && s.from === me && s.confirmedAt && now - s.confirmedAt < 14 * DAY) {
        out.push({
          key: `k:${s.id}`,
          type: 'confirm',
          who: s.to,
          at: s.confirmedAt,
          g: g.id,
          text: `${nameOf(s.to)} confirmed your simulated settlement of ${fmt(s.amount)} in ${g.name}.`,
        });
      }
      if (s.undoneAt && s.from === me && now - s.undoneAt < 14 * DAY) {
        out.push({
          key: `u:${s.id}:${s.undoneAt}`,
          type: 'confirm',
          who: s.to,
          at: s.undoneAt,
          g: g.id,
          text: `${nameOf(s.to)} took back the confirmation of your simulated ${fmt(s.amount)} settlement in ${g.name}. It no longer counts.`,
        });
      } else if (s.status === 'rejected' && s.from === me && s.rejectedAt && now - s.rejectedAt < 14 * DAY) {
        out.push({
          key: `j:${s.id}`,
          type: 'confirm',
          who: s.to,
          at: s.rejectedAt,
          g: g.id,
          text: `${nameOf(s.to)} did not confirm your simulated settlement of ${fmt(s.amount)} in ${g.name}.${s.note ? ` Note: “${s.note}”` : ''}`,
        });
      }
    });

    (g.expenses || []).forEach((e) => {
      if (e.cancelled || !e.disputed || (e.paidBy !== me && e.by !== me)) return;
      for (const m in e.disputed) {
        if (m !== me) {
          out.push({
            key: `w:${e.id}:${m}:${e.editedAt || 0}`,
            type: 'expense',
            who: m,
            at: e.editedAt || e.at,
            g: g.id,
            text: `${nameOf(m)} says their part of “${e.desc}” in ${g.name} is wrong. It does not count until it is sorted out.`,
          });
        }
      }
    });

    (g.notices || []).forEach((n) => {
      if (n.what === 'removed' && now - n.at <= 14 * DAY) {
        out.push({
          key: `t:${g.id}:${n.pos}`,
          type: 'expense',
          who: n.by,
          at: n.at,
          g: g.id,
          text: `${nameOf(n.by)} took you out of “${n.desc}” in ${g.name}. Your part was ${fmt(n.was)}, and it no longer counts.`,
        });
      }
    });

    (g.log || []).forEach((l) => {
      if (l.by === me || now - l.at > 14 * DAY) return;
      const self = l.by === l.m;
      const msg =
        l.what === 'name'
          ? `${self ? l.was : `${nameOf(l.by)} changed ${l.was}’s name. They`} is now called ${l.became}`
          : l.what === 'upi'
            ? `${nameOf(l.by)}${self ? ' changed their UPI ID' : ` typed a UPI ID for ${nameOf(l.m)}`}`
            : l.what === 'owner'
              ? `${nameOf(l.m)} now looks after the group`
              : '';
      if (msg) {
        out.push({
          key: `l:${g.id}:${l.pos}`,
          type: 'people',
          who: l.m,
          at: l.at,
          g: g.id,
          text: `${msg.replace('They is', 'They are')} in ${g.name}${l.what === 'upi' && !TEST_MODE ? '. Check it before you pay.' : '.'}`,
        });
      }
    });

    (g.members || []).forEach((m) => {
      if (m.uid && m.joinedAt && m.id !== me && m.uid !== g.owner && now - m.joinedAt < 14 * DAY) {
        out.push({
          key: `n:${g.id}:${m.id}`,
          type: 'invite',
          who: m.id,
          at: m.joinedAt,
          g: g.id,
          text: `${m.name} joined ${g.name} on their own account.`,
        });
      }
    });

    (g.reminders || []).forEach((r) => {
      if (r.to !== me || r.via !== 'in_app' || now - r.at > 14 * DAY) return;
      const from = g.members.find((m) => m.uid && m.uid === r.sender);
      const open = from ? pairs(g, me, now).find((p) => p.other === from.id && p.net < 0) : undefined;
      out.push({
        key: `f:${g.id}:${r.id}`,
        type: 'reminder',
        who: from?.id,
        at: r.at,
        g: g.id,
        text: `${from?.name || 'A friend'} sent you a friendly test reminder${open ? ` about ${fmt(-open.net)}` : ''} in ${g.name}. No real money is involved.`,
      });
    });

    pairs(g, me, now).forEach((p) => {
      if (!p.net) return;
      const key = `${g.id}:${p.other}:${p.since}`;
      const amt = fmt(Math.abs(p.net));
      if (p.net < 0) {
        if (p.outClaim >= -p.net) return;
        if (p.state === 'overdue') {
          out.push({
            key: `o:${key}`,
            who: p.other,
            type: 'overdue',
            at: p.dueAt,
            g: g.id,
            text: `Your ${amt} with ${p.name} in ${g.name} has passed 7 days. Settle it when you can.`,
          });
        } else if (p.state === 'soon') {
          out.push({
            key: `d:${key}`,
            who: p.other,
            type: 'deadline',
            at: p.dueAt - 2 * DAY,
            g: g.id,
            text: `Your ${amt} with ${p.name} in ${g.name} reaches 7 days ${dueWhen(p)}.`,
          });
        } else if (p.days >= 3) {
          out.push({
            key: `r:${key}`,
            who: p.other,
            type: 'reminder',
            at: p.since + 3 * DAY,
            g: g.id,
            text: `You have ${amt} open with ${p.name} in ${g.name}.`,
          });
        }
      } else {
        if (p.inClaim >= p.net) return;
        if (p.state === 'overdue') {
          out.push({
            key: `os:${key}`,
            who: p.other,
            type: 'overdue',
            at: p.dueAt,
            g: g.id,
            text: `${p.name}’s ${amt} in ${g.name} has passed 7 days. You can send a polite, firm reminder.`,
          });
        } else if (p.state === 'soon') {
          out.push({
            key: `ds:${key}`,
            who: p.other,
            type: 'deadline',
            at: p.dueAt - 2 * DAY,
            g: g.id,
            text: `${p.name}’s ${amt} in ${g.name} reaches 7 days ${dueWhen(p)}. You can send a friendly reminder now.`,
          });
        }
      }
    });
  });

  return out.sort((a, b) => b.at - a.at);
}

export function metrics(groups: Group[], now = Date.now(), selfUid = ''): Metrics {
  const m: Metrics = {
    groups: groups.length,
    expenses: 0,
    spent: 0,
    people: 0,
    activeGroups: 0,
    repeatGroups: 0,
    owed: 0,
    within7: 0,
    late: 0,
    openFresh: 0,
    openOverdue: 0,
    paid: 0,
    weighted: 0,
    confirmed: 0,
    claims: 0,
    rejected: 0,
    obligations: 0,
    obWithin7: 0,
    obLate: 0,
    obOpen: 0,
    obOverdue: 0,
    reminders: 0,
    remindersWorked: 0,
    firstExpenseAt: 0,
    users: 0,
    multiGroups: 0,
    sharedGroups: 0,
    rate7: null,
    obRate7: null,
    overdueRate: null,
    avgDays: null,
    perGroup: null,
    reminderRate: null,
  };
  const seenUsers: Record<string, number> = {};

  groups.forEach((g) => {
    const ex = live(g);
    m.expenses += ex.length;
    const days: Record<string, number> = {};
    const involved: Record<string, number> = {};
    ex.forEach((e) => {
      m.spent += e.amount;
      days[new Date(e.at).toDateString()] = 1;
      involved[e.paidBy] = 1;
      for (const k in e.shares) involved[k] = 1;
      if (!m.firstExpenseAt || e.at < m.firstExpenseAt) m.firstExpenseAt = e.at;
    });
    if (ex.some((e) => now - e.at <= 7 * DAY)) m.activeGroups++;
    if (Object.keys(days).length >= 2) m.repeatGroups++;
    m.people += Object.keys(involved).length;

    let linked = 0;
    if (g.code) m.sharedGroups++;
    (g.members || []).forEach((mem) => {
      if (mem.uid) {
        linked++;
        if (involved[mem.id] && mem.uid !== selfUid && !seenUsers[mem.uid]) {
          seenUsers[mem.uid] = 1;
          m.users++;
        }
      }
    });
    if (linked >= 2) m.multiGroups++;

    (g.settlements || []).forEach((s) => {
      if (s.status === 'confirmed') m.confirmed++;
      else if (s.status === 'rejected') m.rejected++;
      else m.claims++;
    });

    const l = lots(g);
    l.closed.forEach((c) => {
      if (c.how === 'paid') {
        m.paid += c.amount;
        m.weighted += c.amount * (c.settledAt - c.createdAt);
        if (c.settledAt - c.createdAt <= 7 * DAY) m.within7 += c.amount;
        else m.late += c.amount;
      }
    });
    l.open.forEach((o) => {
      if (now - o.since > 7 * DAY) m.openOverdue += o.amount;
      else m.openFresh += o.amount;
    });
    l.all.forEach((lot) => {
      const hasPaid = lot.parts.some((p) => p.how === 'paid');
      if (lot.left || hasPaid) {
        m.obligations++;
        if (lot.left) {
          if (now - lot.at > 7 * DAY) m.obOverdue++;
          else m.obOpen++;
        } else {
          const maxT = lot.parts.reduce((acc, p) => Math.max(acc, p.t), 0);
          if (maxT - lot.at <= 7 * DAY) m.obWithin7++;
          else m.obLate++;
        }
      }
    });

    (g.reminders || []).forEach((rem) => {
      m.reminders++;
      if (
        (g.settlements || []).some(
          (s) =>
            s.status === 'confirmed' &&
            s.from === rem.to &&
            (s.confirmedAt ?? 0) >= rem.at &&
            (s.confirmedAt ?? 0) - rem.at <= 7 * DAY
        )
      ) {
        m.remindersWorked++;
      }
    });
  });

  m.owed = m.paid + m.openFresh + m.openOverdue;
  m.rate7 = m.owed ? m.within7 / m.owed : null;
  m.obRate7 = m.obligations ? m.obWithin7 / m.obligations : null;
  m.overdueRate = m.owed ? (m.late + m.openOverdue) / m.owed : null;
  m.avgDays = m.paid ? m.weighted / m.paid / DAY : null;
  m.perGroup = m.groups ? m.expenses / m.groups : null;
  m.reminderRate = m.reminders ? m.remindersWorked / m.reminders : null;
  return m;
}

export function calc(expr: string): { value?: number; error?: string } {
  const clean = String(expr)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/[,\s₹]/g, '');
  if (!clean) return { error: '' };
  const tokens: Array<number | string> = [];
  const re = /(\d+\.?\d*|\.\d+)|([-+*/()])/g;
  let pos = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean))) {
    if (match.index !== pos) return { error: 'Check the sum.' };
    pos = re.lastIndex;
    tokens.push(match[1] ? parseFloat(match[1]) : match[2]);
  }
  if (pos !== clean.length) return { error: 'Check the sum.' };

  let idx = 0;
  function parseAtom(): number {
    const t = tokens[idx];
    if (t === '-') {
      idx++;
      return -parseAtom();
    }
    if (t === '+') {
      idx++;
      return parseAtom();
    }
    if (t === '(') {
      idx++;
      const v = parseAdd();
      if (tokens[idx] !== ')') throw 0;
      idx++;
      return v;
    }
    if (typeof t === 'number') {
      idx++;
      return t;
    }
    throw 0;
  }
  function parseMul(): number {
    let v = parseAtom();
    while (tokens[idx] === '*' || tokens[idx] === '/') {
      const op = tokens[idx++];
      const rhs = parseAtom();
      if (op === '/' && rhs === 0) throw 1;
      v = op === '*' ? v * rhs : v / rhs;
    }
    return v;
  }
  function parseAdd(): number {
    let v = parseMul();
    while (tokens[idx] === '+' || tokens[idx] === '-') {
      const op = tokens[idx++];
      const rhs = parseMul();
      v = op === '+' ? v + rhs : v - rhs;
    }
    return v;
  }

  try {
    const val = parseAdd();
    if (idx !== tokens.length || !Number.isFinite(val)) throw 0;
    return { value: Math.round(val * 100) / 100 };
  } catch (err) {
    return { error: err === 1 ? 'Cannot divide by zero.' : 'Finish the sum.' };
  }
}
