import type { Group, Member, Expense, Settlement, Reminder } from '../types/evenly';

function indexById<T extends { id: string }>(arr?: T[]): Record<string, T> {
  const map: Record<string, T> = {};
  (arr || []).forEach((item) => {
    map[item.id] = item;
  });
  return map;
}

function normMap(obj?: Record<string, number> | null): Record<string, number> | null {
  if (!obj) return null;
  const keys = Object.keys(obj).sort();
  if (!keys.length) return null;
  const out: Record<string, number> = {};
  keys.forEach((k) => {
    out[k] = +obj[k];
  });
  return out;
}

function stripNulls<T extends Record<string, any>>(obj: T): T {
  for (const k in obj) {
    if (obj[k] == null) delete obj[k];
  }
  return obj;
}

const serialisers = {
  members: (e: Member) => ({
    op: 'member',
    id: e.id,
    name: e.name,
    upi: e.upi || '',
    phone: e.phone || '',
    avatar: e.avatar || null,
    inactive: !!e.inactive,
  }),
  expenses: (e: Expense) => ({
    op: 'expense',
    id: e.id,
    desc: e.desc,
    amount: e.amount,
    paidBy: e.paidBy,
    mode: e.mode || 'exact',
    date: e.date || '',
    at: e.at,
    shares: normMap({ ...(e.disputed || {}), ...(e.shares || {}) }) || {},
    weights: normMap(e.weights),
    pcts: normMap(e.pcts),
    cancelled: !!e.cancelled,
  }),
  settlements: (e: Settlement) => ({
    op: 'settlement',
    id: e.id,
    from: e.from,
    to: e.to,
    amount: e.amount,
    status: e.status,
    note: e.note || '',
    undoneAt: e.undoneAt || 0,
  }),
  reminders: (e: Reminder) => ({
    op: 'reminder',
    id: e.id,
    to: e.to,
    tone: e.tone || '',
    via: e.via || '',
    at: e.at,
  }),
};

const DEL_OPS = {
  settlements: 'settlement_del',
  expenses: 'expense_del',
  members: 'member_del',
} as const;

export const ROWS = {
  expenses:
    'id,desc:description,amount,paidBy:paid_by,by:added_by,mode,date:expense_date,at,editedAt:edited_at,editedBy:edited_by,cancelled,cancelledAt:cancelled_at,cancelledBy:cancelled_by,history,parts:expense_shares(m:member_id,a:amount,w:weight,p:pct,d:disputed_at),changes:share_changes(m:member_id,at,by:by_member,was,became),label:expense_labels(category)',
  settlements:
    'id,from:from_member,to:to_member,amount,status,at,confirmedAt:confirmed_at,rejectedAt:rejected_at,note,ageDays:age_days,within7,undoneAt:undone_at',
};

export const GROUP_SELECT = `id,code,invite,inviteUntil:invite_until,name,owner,closed,createdAt:created_at,updatedAt:updated_at,members(id,name,erased,avatar,uid,joinedAt:joined_at,inactive,pos,contact:member_contacts(upi,phone,by:typed_by)),expenses(${ROWS.expenses}),settlements(${ROWS.settlements}),picture:group_pictures(k),reminders(id,to:to_member,tone,via,at,sender),notices(pos,at,by:by_member,what,desc:description,was),log:group_log(pos,at,by:by_member,what,m:member_id,was,became)`;

/** The web API never returns more rows than this for one list, and gives no warning when it cuts a list short. */
export const PAGE = 1000;

/** Fetches the rest of any list that came back full, so balances are never worked out from part of a history. */
export async function completeRow(
  row: Record<string, any>,
  fetchPage: (list: 'expenses' | 'settlements', from: number, to: number) => Promise<any[]>
): Promise<void> {
  for (const list of ['expenses', 'settlements'] as const) {
    if ((row[list] || []).length < PAGE) continue;
    const all = new Map<string, any>();
    for (let from = 0; ; from += PAGE) {
      const page = await fetchPage(list, from, from + PAGE - 1);
      page.forEach((item) => all.set(item.id, item));
      if (page.length < PAGE) break;
    }
    row[list] = [...all.values()];
  }
}

/** After a save, takes over the edit times the database gave, so the next edit is not mistaken for an outdated one. */
export function stampVersions(saved: Group, reply: unknown): void {
  const versions = (reply as { versions?: Record<string, number> } | null)?.versions;
  if (!versions) return;
  saved.expenses.forEach((e) => {
    if (e.id in versions) e.editedAt = Number(versions[e.id]) || undefined;
  });
}

export function diffGroup(prev: Group, next: Group): Array<Record<string, any>> {
  const ops: Array<Record<string, any>> = [];
  if (prev.name !== next.name || !!prev.closed !== !!next.closed) {
    ops.push({ op: 'group', name: next.name, closed: !!next.closed });
  }
  const pushDeletes = (key: 'settlements' | 'expenses' | 'members') => {
    const keep = indexById(next[key] as Array<{ id: string }>);
    (prev[key] || []).forEach((item) => {
      if (!keep[item.id]) ops.push({ op: DEL_OPS[key], id: item.id });
    });
  };

  pushDeletes('settlements');
  (['members', 'expenses', 'settlements', 'reminders'] as const).forEach((key) => {
    const oldMap = indexById(prev[key] as Array<{ id: string }>);
    (next[key] || []).forEach((item) => {
      const ser = (serialisers[key] as (v: any) => Record<string, any>)(item);
      const oldSer = oldMap[item.id]
        ? (serialisers[key] as (v: any) => Record<string, any>)(oldMap[item.id])
        : null;
      if (oldSer && JSON.stringify(oldSer) === JSON.stringify(ser)) return;
      if (key === 'members') {
        ser.v = 2;
        if ((oldSer ? oldSer.upi : '') === ser.upi) delete ser.upi;
        if ((oldSer ? oldSer.phone : '') === ser.phone) delete ser.phone;
      }
      if (key === 'expenses' && oldMap[item.id]) {
        ser.ver = (oldMap[item.id] as Expense).editedAt || 0;
      }
      ops.push(ser);
    });
  });
  pushDeletes('expenses');
  pushDeletes('members');
  return ops;
}

/** Categories and the picture are saved apart from the money records. */
export function diffLabels(prev: Group, next: Group): { categories: Record<string, string>; picture: number | null } | null {
  const old = indexById(prev.expenses);
  const categories: Record<string, string> = {};
  next.expenses.forEach((e) => {
    if (e.category && e.category !== old[e.id]?.category) categories[e.id] = e.category;
  });
  const picture = next.pic != null && next.pic !== prev.pic ? next.pic : null;
  return Object.keys(categories).length || picture != null ? { categories, picture } : null;
}

export function rebaseGroup(
  remote: Group,
  base: Group,
  local: Group,
  forceOverwrite = false
): { group: Group; lost: string[] } {
  const merged: Group = JSON.parse(JSON.stringify(remote));
  const lost: string[] = [];
  if (local.name !== base.name) merged.name = local.name;
  if (!!local.closed !== !!base.closed) merged.closed = local.closed;
  if (local.pic !== base.pic) merged.pic = local.pic;

  (['members', 'expenses', 'settlements', 'reminders'] as const).forEach((key) => {
    const bMap = indexById(base[key] as Array<{ id: string }>);
    const lMap = indexById(local[key] as Array<{ id: string }>);
    const rMap = indexById(remote[key] as Array<{ id: string }>);
    const arr = (merged[key] as Array<any>).filter((item) => lMap[item.id] || !bMap[item.id]);

    (local[key] || []).forEach((item: any) => {
      if (
        bMap[item.id] &&
        JSON.stringify((serialisers[key] as any)(bMap[item.id])) ===
          JSON.stringify((serialisers[key] as any)(item))
      ) {
        return;
      }
      if (bMap[item.id] && !rMap[item.id]) return;
      if (
        key === 'expenses' &&
        !forceOverwrite &&
        bMap[item.id] &&
        ((rMap[item.id] as Expense).editedAt || 0) !== ((bMap[item.id] as Expense).editedAt || 0)
      ) {
        lost.push((rMap[item.id] as Expense).desc);
        return;
      }
      if (
        key === 'settlements' &&
        rMap[item.id] &&
        bMap[item.id] &&
        (rMap[item.id] as Settlement).status !== (bMap[item.id] as Settlement).status
      ) {
        return;
      }
      const idx = arr.findIndex((x) => x.id === item.id);
      const copy = JSON.parse(JSON.stringify(item));
      if (idx < 0) arr.push(copy);
      else arr[idx] = copy;
    });
    (merged as any)[key] = arr;
  });

  return { group: merged, lost };
}

export function fromRow(row: any): Group {
  const g = stripNulls(JSON.parse(JSON.stringify(row)));
  const byAtM = (a: any, b: any) => a.at - b.at || (a.m < b.m ? -1 : 1);
  const byAtId = (a: any, b: any) => a.at - b.at || (a.id < b.id ? -1 : 1);

  const picture = Array.isArray(row.picture) ? row.picture[0] : row.picture;
  if (picture?.k != null) g.pic = picture.k;
  delete g.picture;

  g.members = (row.members || [])
    .slice()
    .sort((a: any, b: any) => a.pos - b.pos)
    .map((mem: any) => {
      const m = stripNulls(JSON.parse(JSON.stringify(mem)));
      const contact = Array.isArray(m.contact) ? m.contact[0] : m.contact;
      m.upi = contact?.upi || '';
      m.phone = contact?.phone || '';
      if (contact?.by) m.upiBy = contact.by;
      delete m.contact;
      delete m.pos;
      return m;
    });

  g.expenses = (row.expenses || [])
    .map((exp: any) => {
      const e = stripNulls(JSON.parse(JSON.stringify(exp)));
      e.shares = {};
      const weights: Record<string, number> = {};
      const pcts: Record<string, number> = {};
      (e.parts || []).forEach((p: any) => {
        if (p.d) {
          e.disputed = e.disputed || {};
          e.disputed[p.m] = p.a;
        } else {
          e.shares[p.m] = p.a;
        }
        if (p.w != null) weights[p.m] = p.w;
        if (p.p != null) pcts[p.m] = p.p;
      });
      delete e.parts;
      const label = Array.isArray(e.label) ? e.label[0] : e.label;
      if (label?.category) e.category = label.category;
      delete e.label;
      if (e.changes && e.changes.length) e.changes.sort(byAtM);
      else delete e.changes;
      if (Object.keys(weights).length) e.weights = weights;
      if (Object.keys(pcts).length) e.pcts = pcts;
      return e;
    })
    .sort(byAtId);

  g.settlements = (row.settlements || [])
    .map((s: any) => stripNulls(JSON.parse(JSON.stringify(s))))
    .sort(byAtId);

  g.reminders = (row.reminders || [])
    .map((r: any) => stripNulls(JSON.parse(JSON.stringify(r))))
    .sort(byAtId);

  return g as Group;
}
