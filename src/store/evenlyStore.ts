import { useSyncExternalStore } from 'react';
import { createSampleData } from '../data/sampleData';
import { answerQuestionFallback, buildReminderFallback, callEdgeAi } from '../lib/ai';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  DataState,
  Expense,
  ExpenseDraft,
  Group,
  JoinRequest,
  Member,
  NavTab,
  PairSummary,
  RouteState,
  Settlement,
  SplitMode,
  ToneKey,
} from '../types/evenly';
import { AVATARS } from '../utils/avatarsData';
import { TERMS_DATE } from '../utils/constants';
import { checkUpi, clone, genCode, prefOn, setPref, todayIso, uid } from '../utils/format';
import { alerts, computeShares, DAY, fmt, itemShares, pairs, rupees, toPaise } from '../utils/ledger';
import { diffGroup, fromRow, GROUP_SELECT } from '../utils/sync';

const STORAGE_KEY = 'evenly_state_v1';
const THEME_KEY = 'evenly_theme';

export interface StoreSnapshot {
  data: DataState;
  route: RouteState;
  draft: ExpenseDraft | null;
  requests: JoinRequest[];
  syncState: 'preview' | 'saved' | 'saving' | 'offline';
  userId: string | null;
  userEmail: string | null;
  isAnonymous: boolean;
  isAdmin: boolean;
  undoAvailable: boolean;
  enterTick: number;
  theme: 'system' | 'light' | 'dark';
  version: number;
}

function loadInitialData(): DataState {
  if (!isSupabaseConfigured) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DataState;
        if (parsed && parsed.profile && Array.isArray(parsed.groups)) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
  }
  return createSampleData();
}

function loadTheme(): 'system' | 'light' | 'dark' {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch {
    // ignore
  }
  return 'system';
}

function applyTheme(t: 'system' | 'light' | 'dark') {
  if (typeof document === 'undefined') return;
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

const initialRoute: RouteState = {
  tab: 'home',
  groupId: null,
  sheet: null,
  expenseId: null,
  more: null,
  sub: null,
  doc: null,
  authMode: null,
  joinCode: null,
  settleFilter: 'all',
  settleGroup: 'all',
  aiMode: 'ask',
  remindGroup: '',
  remindOther: '',
  remindTone: 'friendly',
  remindDraft: '',
  remindEdit: false,
  remindAi: false,
  remindError: '',
  remindBusy: false,
  chat: [],
  chatInput: '',
  chatBusy: false,
  flash: '',
  undoLabel: '',
  showPlusPop: false,
  step: 0,
  groupLimit: 30,
  previewAdmin: false,
};

let state: StoreSnapshot = {
  data: loadInitialData(),
  route: { ...initialRoute },
  draft: null,
  requests: [],
  syncState: isSupabaseConfigured ? 'saved' : 'preview',
  userId: null,
  userEmail: null,
  isAnonymous: false,
  isAdmin: false,
  undoAvailable: false,
  enterTick: 0,
  theme: loadTheme(),
  version: 0,
};

let undoSnapshot: DataState | null = null;
let flashTimer: ReturnType<typeof setTimeout> | null = null;
let undoTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncedGroups: Record<string, Group> = {};
const listeners = new Set<() => void>();

applyTheme(state.theme);

function emit(bumpEnter = false) {
  state = {
    ...state,
    version: state.version + 1,
    enterTick: bumpEnter ? state.enterTick + 1 : state.enterTick,
    undoAvailable: Boolean(undoSnapshot),
  };
  if (!isSupabaseConfigured) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
    } catch {
      // ignore quota errors
    }
  }
  listeners.forEach((fn) => fn());
}

function setFlash(msg: string, withUndo?: DataState, label = 'Undo') {
  if (flashTimer) clearTimeout(flashTimer);
  if (undoTimer) clearTimeout(undoTimer);
  undoSnapshot = withUndo || null;
  state = { ...state, route: { ...state.route, flash: msg, undoLabel: withUndo ? label : '' } };
  flashTimer = setTimeout(() => {
    state = { ...state, route: { ...state.route, flash: '', undoLabel: '' } };
    undoSnapshot = null;
    emit();
  }, withUndo ? 10000 : 7000);
  if (withUndo) {
    undoTimer = setTimeout(() => {
      undoSnapshot = null;
      emit();
    }, 10000);
  }
  emit();
}

export function clearFlash() {
  if (flashTimer) clearTimeout(flashTimer);
  state = { ...state, route: { ...state.route, flash: '', undoLabel: '' } };
  undoSnapshot = null;
  emit();
}

export function performUndo() {
  if (!undoSnapshot) return;
  const prev = undoSnapshot;
  undoSnapshot = null;
  if (flashTimer) clearTimeout(flashTimer);
  if (undoTimer) clearTimeout(undoTimer);
  state = {
    ...state,
    data: prev,
    route: { ...state.route, flash: 'Undone.', undoLabel: '' },
  };
  flashTimer = setTimeout(() => {
    state = { ...state, route: { ...state.route, flash: '' } };
    emit();
  }, 3500);
  emit();
}

async function syncGroupToSupabase(next: Group) {
  if (!supabase || !state.userId) return;
  const prev = lastSyncedGroups[next.id];
  if (!prev) return;
  const ops = diffGroup(prev, next);
  if (!ops.length) return;
  state = { ...state, syncState: 'saving' };
  emit();
  try {
    const { error } = await supabase.rpc('change_group', {
      p_group: next.id,
      p_ops: ops,
    });
    if (error) throw error;
    lastSyncedGroups[next.id] = clone(next);
    state = { ...state, syncState: 'saved' };
  } catch {
    state = { ...state, syncState: navigator.onLine ? 'saved' : 'offline' };
  }
  emit();
}

function updateData(mutator: (draft: DataState) => void, options?: { undoMsg?: string; touchedGroupId?: string }) {
  const before = options?.undoMsg ? clone(state.data) : undefined;
  const next = clone(state.data);
  mutator(next);
  state = { ...state, data: next };
  if (options?.touchedGroupId) {
    const g = next.groups.find((x) => x.id === options.touchedGroupId);
    if (g) {
      g.updatedAt = Date.now();
      void syncGroupToSupabase(g);
    }
  }
  if (options?.undoMsg && before) {
    setFlash(options.undoMsg, before, 'Undo');
  } else {
    emit();
  }
}

export function meOf(g: Group): string {
  return g.me || 'me';
}

export function memberOf(g: Group, id: string): Member {
  return g.members.find((m) => m.id === id) || { id, name: 'Someone', upi: '', phone: '' };
}

export function effectiveIsAdmin(): boolean {
  return isSupabaseConfigured ? state.isAdmin : state.route.previewAdmin;
}

export function getAlerts(now = Date.now()) {
  const raw = alerts(state.data.groups, now, meOf);
  const reqAlerts = state.requests.map((r) => ({
    key: `req:${r.id}`,
    type: 'request' as const,
    at: r.at,
    g: r.groupId,
    text: `${r.name} asked to join ${r.groupName}.`,
  }));
  const all = [...reqAlerts, ...raw].sort((a, b) => b.at - a.at);
  return all.filter((a) => prefOn(state.data.profile.prefs, a.type === 'request' ? 'invite' : a.type));
}

export function getUnreadCount(): number {
  const read = state.data.profile.read || {};
  return getAlerts().filter((a) => !read[a.key]).length;
}

export async function bootStore() {
  if (!supabase) return;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) return;
    state = {
      ...state,
      userId: user.id,
      userEmail: user.email || null,
      isAnonymous: Boolean(user.is_anonymous),
    };
    const { data: rows } = await supabase.from('groups').select(GROUP_SELECT);
    if (Array.isArray(rows) && rows.length) {
      const parsed = rows.map(fromRow);
      lastSyncedGroups = {};
      parsed.forEach((g) => {
        const myMem = g.members.find((m) => m.uid === user.id);
        g.me = myMem?.id || g.members[0]?.id || 'me';
        lastSyncedGroups[g.id] = clone(g);
      });
      state = {
        ...state,
        data: { ...state.data, groups: parsed },
        syncState: 'saved',
      };
    }
    emit();
  } catch {
    state = { ...state, syncState: 'offline' };
    emit();
  }
}

function scrollTop() {
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
}

export function navTo(tab: NavTab) {
  if (tab === 'add') {
    openExpenseSheet(state.route.groupId || state.data.groups[0]?.id || '');
    return;
  }
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      tab,
      groupId: null,
      sheet: null,
      expenseId: null,
      more: null,
      sub: null,
      doc: null,
      authMode: null,
      joinCode: null,
      groupLimit: 30,
    },
  };
  scrollTop();
  emit(true);
}

export function openGroup(groupId: string) {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      tab: 'groups',
      groupId,
      sheet: null,
      expenseId: null,
      more: null,
      sub: null,
      doc: null,
      groupLimit: 30,
    },
  };
  scrollTop();
  emit(true);
}

export function openExpenseDetail(groupId: string, expenseId: string) {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      tab: 'groups',
      groupId,
      sheet: 'detail',
      expenseId,
      more: null,
      sub: null,
      doc: null,
    },
  };
  scrollTop();
  emit(true);
}

export function openMembersSheet(groupId: string) {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      tab: 'groups',
      groupId,
      sheet: 'members',
      expenseId: null,
      more: null,
      sub: null,
      doc: null,
    },
  };
  scrollTop();
  emit(true);
}

export function closeSheet() {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      sheet: null,
      expenseId: null,
    },
  };
  emit(true);
}

export function openMoreSub(sub: 'plus' | 'settings' | 'calc' | 'analytics') {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      tab: 'more',
      more: sub,
      sub: null,
      sheet: null,
      doc: null,
    },
  };
  scrollTop();
  emit(true);
}

export function openAssistant(mode: 'ask' | 'remind' = 'ask', groupId?: string, otherId?: string) {
  const g = groupId ? state.data.groups.find((x) => x.id === groupId) : state.data.groups[0];
  let rGroup = groupId || state.route.remindGroup || g?.id || '';
  let rOther = otherId || state.route.remindOther || '';
  if (mode === 'remind' && (!rGroup || !rOther)) {
    for (const grp of state.data.groups) {
      const ps = pairs(grp, meOf(grp)).filter((p) => p.net > 0);
      if (ps.length) {
        rGroup = grp.id;
        rOther = ps[0].other;
        break;
      }
    }
  }
  const targetG = state.data.groups.find((x) => x.id === rGroup);
  const targetP = targetG ? pairs(targetG, meOf(targetG)).find((p) => p.other === rOther) : undefined;
  const suggestedTone: ToneKey =
    targetP?.state === 'overdue' ? 'firm' : targetP?.state === 'soon' ? 'friendly' : state.data.profile.tone || 'friendly';

  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      sub: 'assistant',
      sheet: null,
      doc: null,
      aiMode: mode,
      remindGroup: rGroup,
      remindOther: rOther,
      remindTone: suggestedTone,
      remindDraft: '',
      remindEdit: false,
      remindError: '',
      remindAi: false,
    },
  };
  scrollTop();
  emit(true);
}

export function openAlerts() {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      sub: 'alerts',
      sheet: null,
      doc: null,
    },
  };
  scrollTop();
  emit(true);
}

export function openDoc(doc: 'privacy' | 'terms' | null) {
  state = { ...state, route: { ...state.route, doc } };
  scrollTop();
  emit(true);
}

export function openAuthMode(mode: null | 'in' | 'forgot' | 'new') {
  state = { ...state, route: { ...state.route, authMode: mode } };
  scrollTop();
  emit(true);
}

export function setRoute(patch: Partial<RouteState>) {
  state = { ...state, route: { ...state.route, ...patch } };
  emit();
}

export function togglePreviewAdmin() {
  state = { ...state, route: { ...state.route, previewAdmin: !state.route.previewAdmin } };
  emit();
}

export function setTheme(theme: 'system' | 'light' | 'dark') {
  applyTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
  state = { ...state, theme };
  emit();
}

export function markAllAlertsRead() {
  const now = Date.now();
  const list = getAlerts(now);
  updateData((d) => {
    d.profile.read = { ...(d.profile.read || {}) };
    list.forEach((a) => {
      d.profile.read[a.key] = now;
    });
  });
}

export function markAlertRead(key: string) {
  updateData((d) => {
    d.profile.read = { ...(d.profile.read || {}), [key]: Date.now() };
  });
}

export function showMoreExpenses() {
  state = { ...state, route: { ...state.route, groupLimit: state.route.groupLimit + 30 } };
  emit();
}

export function buildEmptyDraft(groupId: string, existing?: Expense): ExpenseDraft | null {
  const g = state.data.groups.find((x) => x.id === groupId) || state.data.groups[0];
  if (!g) return null;
  const activeMembers = g.members.filter((m) => !m.inactive || existing?.shares[m.id] || existing?.paidBy === m.id);
  const parts: Record<string, { on: boolean; val: string }> = {};

  activeMembers.forEach((m) => {
    if (existing) {
      const on = Boolean(existing.shares[m.id] || existing.disputed?.[m.id]);
      let val = '';
      if (existing.mode === 'exact' && existing.shares[m.id]) val = rupees(existing.shares[m.id]);
      else if (existing.mode === 'percent' && existing.pcts?.[m.id] != null) val = String(existing.pcts[m.id]);
      else if (existing.mode === 'shares' && existing.weights?.[m.id] != null) val = String(existing.weights[m.id]);
      else if (existing.mode === 'equal') val = '';
      parts[m.id] = { on, val };
    } else {
      parts[m.id] = { on: true, val: '' };
    }
  });

  const itemSeed =
    existing && existing.mode === 'items'
      ? [{ id: uid(), name: '', price: '', who: activeMembers.map((m) => m.id) }]
      : [
          { id: uid(), name: '', price: '', who: activeMembers.map((m) => m.id) },
          { id: uid(), name: '', price: '', who: activeMembers.map((m) => m.id) },
        ];

  return {
    id: existing?.id || null,
    groupId: g.id,
    desc: existing?.desc || '',
    amount: existing ? rupees(existing.amount) : '',
    paidBy: existing?.paidBy || meOf(g),
    date: existing?.date || todayIso(),
    mode: existing?.mode || 'equal',
    parts,
    items: itemSeed,
    aiText: '',
    aiNote: '',
    aiError: '',
    aiBusy: false,
    calcOpen: false,
    calcExpr: existing ? rupees(existing.amount) : '',
    error: '',
    bad: '',
    tries: 0,
    dupOk: false,
    impactOk: false,
  };
}

export function openExpenseSheet(groupId: string, expenseId?: string) {
  const g = state.data.groups.find((x) => x.id === groupId) || state.data.groups[0];
  if (!g) {
    navTo('groups');
    return;
  }
  const existing = expenseId ? g.expenses.find((e) => e.id === expenseId) : undefined;
  const draft = buildEmptyDraft(g.id, existing);
  state = {
    ...state,
    draft,
    route: {
      ...state.route,
      sheet: 'expense',
      expenseId: expenseId || null,
      sub: null,
      doc: null,
    },
  };
  scrollTop();
  emit(true);
}

export function patchDraft(patch: Partial<ExpenseDraft>) {
  if (!state.draft) return;
  state = { ...state, draft: { ...state.draft, ...patch } };
  emit();
}

export function switchDraftGroup(groupId: string) {
  if (!state.draft) return;
  const next = buildEmptyDraft(groupId);
  if (!next) return;
  next.desc = state.draft.desc;
  next.amount = state.draft.amount;
  next.date = state.draft.date;
  next.mode = state.draft.mode;
  state = { ...state, draft: next };
  emit();
}

export function changeDraftMode(mode: SplitMode) {
  if (!state.draft) return;
  const total = toPaise(state.draft.amount);
  const parts = clone(state.draft.parts);
  const activeIds = Object.keys(parts).filter((id) => parts[id].on);

  if (mode === 'exact' && total && activeIds.length) {
    const res = computeShares(total, 'equal', activeIds.map((id) => ({ id, on: true, val: '' })));
    if (res.shares) {
      activeIds.forEach((id) => {
        parts[id].val = rupees(res.shares![id]);
      });
    }
  } else if (mode === 'percent' && activeIds.length) {
    const each = Math.floor((10000 / activeIds.length)) / 100;
    let rem = Math.round((100 - each * activeIds.length) * 100) / 100;
    activeIds.forEach((id, idx) => {
      parts[id].val = String(idx === 0 ? Math.round((each + rem) * 100) / 100 : each);
    });
  } else if (mode === 'shares') {
    activeIds.forEach((id) => {
      parts[id].val = '1';
    });
  }
  state = { ...state, draft: { ...state.draft, mode, parts, error: '', bad: '' } };
  emit();
}

export function saveExpenseDraft(): boolean {
  const d = state.draft;
  if (!d) return false;
  const g = state.data.groups.find((x) => x.id === d.groupId);
  if (!g) return false;
  const total = toPaise(d.amount);
  if (!total) {
    patchDraft({ error: 'Enter a bill amount above zero.', bad: 'amount', tries: d.tries + 1 });
    return false;
  }
  if (!d.desc.trim()) {
    patchDraft({ error: 'Add a short description (like Dinner or Rent).', bad: 'desc', tries: d.tries + 1 });
    return false;
  }

  let computed: { shares?: Record<string, number>; error?: string };
  if (d.mode === 'items') {
    computed = itemShares(total, d.items);
  } else {
    const list = Object.keys(d.parts).map((id) => ({ id, on: d.parts[id].on, val: d.parts[id].val }));
    computed = computeShares(total, d.mode, list);
  }
  if (computed.error || !computed.shares) {
    patchDraft({ error: computed.error || 'Check the split.', bad: 'shares', tries: d.tries + 1 });
    return false;
  }

  // Duplicate check for new expenses
  if (!d.id && !d.dupOk) {
    const dup = g.expenses.some(
      (e) =>
        !e.cancelled &&
        e.amount === total &&
        e.date === d.date &&
        e.desc.trim().toLowerCase() === d.desc.trim().toLowerCase()
    );
    if (dup) {
      patchDraft({ dupOk: true, error: 'This looks identical to another expense on the same day. Press Save again to add it anyway.' });
      return false;
    }
  }

  const now = Date.now();
  const me = meOf(g);
  const weights: Record<string, number> | null =
    d.mode === 'shares'
      ? Object.fromEntries(
          Object.keys(d.parts)
            .filter((id) => d.parts[id].on)
            .map((id) => [id, parseFloat(d.parts[id].val) || 0])
        )
      : null;
  const pcts: Record<string, number> | null =
    d.mode === 'percent'
      ? Object.fromEntries(
          Object.keys(d.parts)
            .filter((id) => d.parts[id].on)
            .map((id) => [id, parseFloat(d.parts[id].val) || 0])
        )
      : null;

  updateData(
    (data) => {
      const grp = data.groups.find((x) => x.id === g.id)!;
      if (d.id) {
        const exp = grp.expenses.find((e) => e.id === d.id);
        if (exp) {
          const changes = exp.changes ? [...exp.changes] : [];
          const allIds = new Set([...Object.keys(exp.shares), ...Object.keys(computed.shares!)]);
          allIds.forEach((id) => {
            const was = exp.shares[id] || 0;
            const became = computed.shares![id] || 0;
            if (was !== became) changes.push({ m: id, at: now, by: me, was, became });
          });
          exp.desc = d.desc.trim();
          exp.amount = total;
          exp.paidBy = d.paidBy;
          exp.date = d.date;
          exp.mode = d.mode;
          exp.shares = computed.shares!;
          exp.weights = weights;
          exp.pcts = pcts;
          exp.editedAt = now;
          exp.editedBy = me;
          exp.changes = changes;
          exp.history = [...(exp.history || []), { at: now, by: me, what: 'edited' }];
        }
      } else {
        grp.expenses.push({
          id: uid(),
          desc: d.desc.trim(),
          amount: total,
          paidBy: d.paidBy,
          by: me,
          mode: d.mode,
          shares: computed.shares!,
          weights,
          pcts,
          at: now,
          date: d.date,
          history: [{ at: now, by: me, what: 'added' }],
        });
      }
    },
    { undoMsg: d.id ? `Updated “${d.desc.trim()}”.` : `Added “${d.desc.trim()}” (${fmt(total)}).`, touchedGroupId: g.id }
  );

  state = {
    ...state,
    draft: null,
    route: { ...state.route, tab: 'groups', groupId: g.id, sheet: null, expenseId: null },
  };
  scrollTop();
  emit(true);
  return true;
}

export function cancelExpense(groupId: string, expenseId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const e = g?.expenses.find((x) => x.id === expenseId);
      if (!g || !e) return;
      e.cancelled = true;
      e.cancelledAt = Date.now();
      e.cancelledBy = meOf(g);
    },
    { undoMsg: 'Expense cancelled.', touchedGroupId: groupId }
  );
  closeSheet();
}

export function deleteExpense(groupId: string, expenseId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.expenses = g.expenses.filter((e) => e.id !== expenseId);
    },
    { undoMsg: 'Expense removed.', touchedGroupId: groupId }
  );
  closeSheet();
}

export function toggleDisputeExpense(groupId: string, expenseId: string, flag: boolean) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const e = g?.expenses.find((x) => x.id === expenseId);
      if (!g || !e) return;
      const me = meOf(g);
      e.disputed = e.disputed || {};
      if (flag && e.shares[me]) {
        e.disputed[me] = e.shares[me];
        delete e.shares[me];
      } else if (!flag && e.disputed[me]) {
        e.shares[me] = e.disputed[me];
        delete e.disputed[me];
        if (!Object.keys(e.disputed).length) delete e.disputed;
      }
    },
    { undoMsg: flag ? 'Marked your part as wrong.' : 'Marked your part as right.', touchedGroupId: groupId }
  );
}

export function markPaid(groupId: string, otherId: string, amountPaise: number, note = '') {
  if (!amountPaise) return;
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      const s: Settlement = {
        id: uid(),
        from: meOf(g),
        to: otherId,
        amount: amountPaise,
        status: 'claimed',
        at: Date.now(),
        note,
      };
      g.settlements.push(s);
    },
    { undoMsg: `Marked ${fmt(amountPaise)} as paid. Waiting for confirmation.`, touchedGroupId: groupId }
  );
}

export function recordReceived(groupId: string, otherId: string, amountPaise: number) {
  if (!amountPaise) return;
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      const ps = pairs(g, meOf(g));
      const p = ps.find((x) => x.other === otherId);
      const now = Date.now();
      const s: Settlement = {
        id: uid(),
        from: otherId,
        to: meOf(g),
        amount: amountPaise,
        status: 'confirmed',
        at: now,
        confirmedAt: now,
        ageDays: p?.days ?? 0,
        within7: p ? p.state !== 'overdue' : true,
      };
      g.settlements.push(s);
    },
    { undoMsg: `Recorded ${fmt(amountPaise)} received.`, touchedGroupId: groupId }
  );
}

export function confirmSettlement(groupId: string, settlementId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const s = g?.settlements.find((x) => x.id === settlementId);
      if (!g || !s) return;
      const p = pairs(g, meOf(g)).find((x) => x.other === s.from);
      s.status = 'confirmed';
      s.confirmedAt = Date.now();
      s.ageDays = p?.days ?? 0;
      s.within7 = p ? p.state !== 'overdue' : true;
    },
    { undoMsg: 'Payment confirmed.', touchedGroupId: groupId }
  );
}

export function rejectSettlement(groupId: string, settlementId: string, note = '') {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const s = g?.settlements.find((x) => x.id === settlementId);
      if (!g || !s) return;
      s.status = 'rejected';
      s.rejectedAt = Date.now();
      s.note = note.trim();
    },
    { undoMsg: 'Marked as not received.', touchedGroupId: groupId }
  );
}

export function withdrawSettlement(groupId: string, settlementId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.settlements = g.settlements.filter((s) => s.id !== settlementId);
    },
    { undoMsg: 'Payment claim withdrawn.', touchedGroupId: groupId }
  );
}

export function undoConfirmation(groupId: string, settlementId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const s = g?.settlements.find((x) => x.id === settlementId);
      if (!g || !s) return;
      s.status = 'rejected';
      s.undoneAt = Date.now();
      s.rejectedAt = Date.now();
      s.note = 'Confirmed by mistake';
    },
    { undoMsg: 'Confirmation undone.', touchedGroupId: groupId }
  );
}

export function createGroup(name: string, friends: Array<{ name: string; phone?: string }>): Group {
  const now = Date.now();
  const used = new Set([state.data.profile.avatar.k]);
  const nextAvatar = () => {
    for (let i = 0; i < AVATARS.count; i++) {
      const k = Math.floor(Math.random() * AVATARS.count);
      if (!used.has(k)) {
        used.add(k);
        return { k };
      }
    }
    return { k: Math.floor(Math.random() * AVATARS.count) };
  };

  const g: Group = {
    id: uid(),
    name: name.trim(),
    me: 'me',
    code: genCode(),
    invite: true,
    inviteUntil: now + 30 * DAY,
    owner: state.userId || 'me',
    createdAt: now,
    updatedAt: now,
    members: [
      {
        id: 'me',
        name: state.data.profile.name || 'You',
        upi: state.data.profile.upi || '',
        phone: state.data.profile.phone || '',
        avatar: state.data.profile.avatar,
        uid: state.userId || 'me',
        joinedAt: now,
      },
      ...friends.map((f) => ({
        id: uid(),
        name: f.name.trim(),
        upi: '',
        phone: (f.phone || '').trim(),
        avatar: nextAvatar(),
      })),
    ],
    expenses: [],
    settlements: [],
    reminders: [],
  };

  updateData((d) => {
    d.groups.unshift(g);
  });
  setFlash(`Created “${g.name}”.`);
  openGroup(g.id);
  return g;
}

export function renameGroup(groupId: string, name: string) {
  if (!name.trim()) return;
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (g) g.name = name.trim();
    },
    { touchedGroupId: groupId }
  );
  setFlash('Group renamed.');
}

export function addMember(groupId: string, name: string, phone = '', upi = ''): string {
  const err = checkUpi(upi);
  if (err) return err;
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      const used = new Set(g.members.map((m) => m.avatar?.k));
      let k = 0;
      while (used.has(k) && k < AVATARS.count) k++;
      g.members.push({
        id: uid(),
        name: name.trim(),
        phone: phone.trim(),
        upi: upi.trim(),
        avatar: { k: k % AVATARS.count },
      });
    },
    { touchedGroupId: groupId }
  );
  setFlash(`Added ${name.trim()}.`);
  return '';
}

export function updateMember(groupId: string, memberId: string, patch: Partial<Member>): string {
  if (patch.upi !== undefined) {
    const err = checkUpi(patch.upi);
    if (err) return err;
  }
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const m = g?.members.find((x) => x.id === memberId);
      if (!g || !m) return;
      if (patch.name !== undefined && patch.name.trim() && patch.name.trim() !== m.name) {
        g.log = [...(g.log || []), { at: Date.now(), by: meOf(g), what: 'name', m: m.id, was: m.name, became: patch.name.trim() }];
        m.name = patch.name.trim();
      }
      if (patch.upi !== undefined && patch.upi.trim() !== (m.upi || '')) {
        g.log = [...(g.log || []), { at: Date.now(), by: meOf(g), what: 'upi', m: m.id, was: m.upi || '', became: patch.upi.trim() }];
        m.upi = patch.upi.trim();
        m.upiBy = meOf(g);
      }
      if (patch.phone !== undefined) m.phone = patch.phone.trim();
      if (patch.avatar !== undefined) m.avatar = patch.avatar;
      if (patch.inactive !== undefined) m.inactive = patch.inactive;
    },
    { touchedGroupId: groupId }
  );
  setFlash('Saved changes.');
  return '';
}

export function removeMember(groupId: string, memberId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.members = g.members.filter((m) => m.id !== memberId);
    },
    { undoMsg: 'Person removed.', touchedGroupId: groupId }
  );
}

export function toggleInvite(groupId: string, on: boolean) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      if (!g.code) g.code = genCode();
      g.invite = on;
      if (on) g.inviteUntil = Date.now() + 30 * DAY;
    },
    { touchedGroupId: groupId }
  );
  setFlash(on ? 'Invite link is on.' : 'Invite link paused.');
}

export function regenerateInvite(groupId: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.code = genCode();
      g.invite = true;
      g.inviteUntil = Date.now() + 30 * DAY;
    },
    { touchedGroupId: groupId }
  );
  setFlash('Made a new invite code.');
}

export function deleteGroup(groupId: string) {
  updateData(
    (d) => {
      d.groups = d.groups.filter((g) => g.id !== groupId);
    },
    { undoMsg: 'Group deleted.' }
  );
  navTo('groups');
}

export function updateProfile(patch: Partial<DataState['profile']>): string {
  if (patch.upi !== undefined) {
    const err = checkUpi(patch.upi);
    if (err) return err;
  }
  updateData((d) => {
    d.profile = { ...d.profile, ...patch };
    d.groups.forEach((g) => {
      const me = g.members.find((m) => m.id === meOf(g));
      if (!me) return;
      if (patch.name) me.name = patch.name;
      if (patch.upi !== undefined) me.upi = patch.upi;
      if (patch.phone !== undefined) me.phone = patch.phone;
      if (patch.avatar) me.avatar = patch.avatar;
    });
  });
  setFlash('Profile saved.');
  return '';
}

export function togglePref(type: string, val: boolean) {
  updateData((d) => {
    d.profile.prefs = setPref(d.profile.prefs, type, val);
  });
}

export function answerPlus(plan: string) {
  updateData((d) => {
    d.profile.plusAnswer = plan;
    d.profile.plusAt = Date.now();
  });
  if (supabase && state.userId) {
    void supabase.from('plus_answers').upsert({ user_id: state.userId, choice: plan, at: Date.now() });
  }
}

export function setDemoMode(on: boolean) {
  updateData((d) => {
    d.profile.demo = on;
  });
}

export function setActingAs(groupId: string, memberId: string) {
  updateData((d) => {
    const g = d.groups.find((x) => x.id === groupId);
    if (g) g.me = memberId;
  });
}

export function agreeToTerms() {
  updateData((d) => {
    d.profile.agreed = { version: TERMS_DATE, at: Date.now() };
  });
}

export function resetSampleData() {
  const sample = createSampleData();
  undoSnapshot = null;
  state = {
    ...state,
    data: sample,
    draft: null,
    route: { ...initialRoute, flash: 'Sample data restored.' },
  };
  emit(true);
}

export function eraseAllData() {
  const fresh: DataState = {
    profile: {
      name: '',
      upi: '',
      phone: '',
      tone: 'friendly',
      onboarded: false,
      createdAt: Date.now(),
      prefs: {},
      read: {},
      avatar: { k: Math.floor(Math.random() * AVATARS.count) },
    },
    groups: [],
  };
  state = {
    ...state,
    data: fresh,
    draft: null,
    route: { ...initialRoute, step: 0, flash: 'Your data was erased from this browser.' },
  };
  emit(true);
}

export function remindLimitMessage(g: Group, otherId: string, now = Date.now()): string {
  const recent = (g.reminders || []).filter((r) => r.to === otherId && now - r.at < 7 * DAY);
  if (recent.some((r) => now - r.at < DAY)) {
    return 'You already sent a reminder today. Give them a day before nudging again.';
  }
  if (recent.length >= 3) {
    return 'You have sent 3 reminders for this balance this week. Try calling them instead.';
  }
  return '';
}

export async function generateReminder() {
  const { remindGroup, remindOther, remindTone } = state.route;
  const g = state.data.groups.find((x) => x.id === remindGroup);
  if (!g) return;
  const p = pairs(g, meOf(g)).find((x) => x.other === remindOther);
  if (!p) return;

  const limitErr = remindLimitMessage(g, remindOther);
  if (limitErr) {
    setRoute({ remindError: limitErr });
    return;
  }

  setRoute({ remindBusy: true, remindError: '' });
  try {
    const res = await callEdgeAi({
      kind: 'remind',
      group: g.name,
      to: p.name,
      amount: fmt(Math.abs(p.net)),
      days: p.days,
      state: p.state,
      tone: remindTone,
      from: state.data.profile.name,
      upi: state.data.profile.upi,
    });
    if (res?.text) {
      setRoute({ remindDraft: res.text, remindAi: true, remindBusy: false, remindEdit: false });
      return;
    }
  } catch {
    // Graceful template fallback when Edge AI is off
  }
  const fallback = buildReminderFallback(g, p, remindTone, state.data.profile.name || 'Me', state.data.profile.upi || '');
  setRoute({ remindDraft: fallback, remindAi: false, remindBusy: false, remindEdit: false });
}

export function logReminder(groupId: string, toId: string, tone: ToneKey, via: string) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.reminders = g.reminders || [];
      g.reminders.push({ id: uid(), to: toId, tone, via, at: Date.now() });
    },
    { touchedGroupId: groupId }
  );
  setFlash(via === 'wa' ? 'Opened WhatsApp with your reminder.' : 'Reminder copied.');
}

export async function sendChatQuestion(question: string) {
  const q = question.trim();
  if (!q) return;
  const history = [...state.route.chat, { role: 'me' as const, text: q }];
  setRoute({ chat: history, chatInput: '', chatBusy: true });

  let reply = '';
  try {
    const res = await callEdgeAi({
      kind: 'ask',
      question: q,
      summary: answerQuestionFallback('summary', state.data.groups, meOf),
    });
    if (res?.text) reply = res.text;
  } catch {
    // fallback below
  }
  if (!reply) {
    reply = answerQuestionFallback(q, state.data.groups, meOf);
  }
  setRoute({ chat: [...history, { role: 'bot' as const, text: reply }], chatBusy: false });
}

export function getAllOpenPairs(now = Date.now()): Array<{ g: Group; p: PairSummary }> {
  const out: Array<{ g: Group; p: PairSummary }> = [];
  state.data.groups.forEach((g) => {
    pairs(g, meOf(g), now).forEach((p) => {
      if (p.net !== 0 || p.inClaim > 0 || p.outClaim > 0) out.push({ g, p });
    });
  });
  return out;
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getSnapshot(): StoreSnapshot {
  return state;
}

export function useStore(): StoreSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
