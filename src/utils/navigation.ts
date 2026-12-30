import type { RouteState } from '../types/evenly.ts';

export interface NavSnapshot {
  tab: RouteState['tab'];
  groupId: string | null;
  sheet: RouteState['sheet'];
  expenseId: string | null;
  more: RouteState['more'];
  sub: RouteState['sub'];
  doc: RouteState['doc'];
  authMode: RouteState['authMode'];
  step: number;
  aiMode: RouteState['aiMode'];
}

export function snapshotNav(route: RouteState): NavSnapshot {
  return {
    tab: route.tab,
    groupId: route.groupId,
    sheet: route.sheet,
    expenseId: route.expenseId,
    more: route.more,
    sub: route.sub,
    doc: route.doc,
    authMode: route.authMode,
    step: route.step,
    aiMode: route.aiMode,
  };
}

export function navKey(snap: NavSnapshot): string {
  return JSON.stringify([
    snap.tab,
    snap.groupId,
    snap.sheet,
    snap.expenseId,
    snap.more,
    snap.sub,
    snap.doc,
    snap.authMode,
    snap.step,
    snap.aiMode,
  ]);
}

export function isNavSnapshot(val: unknown): val is NavSnapshot {
  if (!val || typeof val !== 'object') return false;
  const o = val as Record<string, unknown>;
  return (
    (o.tab === 'home' || o.tab === 'groups' || o.tab === 'settle' || o.tab === 'more') &&
    typeof o.step === 'number' &&
    (o.aiMode === 'ask' || o.aiMode === 'remind')
  );
}

/**
 * Merges a history navigation snapshot back into current RouteState while
 * never restoring admin-only views for unauthorized users or overwriting
 * transient UI fields (flash banners, drafts, chat inputs, previewAdmin).
 */
export function applyNavSnapshot(
  current: RouteState,
  snap: NavSnapshot,
  allowAdmin: boolean
): RouteState {
  const safeMore = snap.more === 'analytics' && !allowAdmin ? null : snap.more;
  return {
    ...current,
    tab: snap.tab,
    groupId: snap.groupId ?? null,
    sheet: snap.sheet ?? null,
    expenseId: snap.sheet === 'detail' || snap.sheet === 'expense' ? snap.expenseId ?? null : null,
    more: safeMore ?? null,
    sub: snap.sub ?? null,
    doc: snap.doc ?? null,
    authMode: snap.authMode ?? null,
    step: Math.max(0, Math.min(2, Math.floor(snap.step))),
    aiMode: snap.aiMode === 'remind' ? 'remind' : 'ask',
    showPlusPop: false,
  };
}

/**
 * Computes the logical in-app parent screen for a route when no explicit
 * history snapshot is present. Returns null only when already at the root screen.
 */
export function parentNav(route: RouteState): NavSnapshot | null {
  const cur = snapshotNav(route);
  if (cur.doc) return { ...cur, doc: null };
  if (cur.authMode === 'verify_otp') return { ...cur, authMode: 'signup' };
  if (cur.authMode) return { ...cur, authMode: null };
  if (cur.sheet) return { ...cur, sheet: null, expenseId: null };
  if (cur.sub) return { ...cur, sub: null };
  if (cur.more) return { ...cur, more: null };
  if (cur.groupId) return { ...cur, groupId: null };
  if (cur.tab !== 'home') return { ...cur, tab: 'home' };
  if (cur.step > 0) return { ...cur, step: cur.step - 1 };
  return null;
}
