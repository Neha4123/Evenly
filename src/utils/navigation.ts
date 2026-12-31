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

export const DEFAULT_NAV: NavSnapshot = {
  tab: 'home',
  groupId: null,
  sheet: null,
  expenseId: null,
  more: null,
  sub: null,
  doc: null,
  authMode: null,
  step: 0,
  aiMode: 'ask',
};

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

function safeDecode(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return '';
  }
}

function isSafeId(seg: string): boolean {
  return /^[A-Za-z0-9_-]{1,80}$/.test(seg);
}

/**
 * Encodes an internal navigation snapshot into a clean canonical URL pathname.
 */
export function navToPath(snap: NavSnapshot): string {
  if (snap.doc === 'privacy') return '/privacy';
  if (snap.doc === 'terms') return '/terms';

  if (snap.authMode === 'in') return '/login';
  if (snap.authMode === 'signup') return '/signup';
  if (snap.authMode === 'verify_otp') return '/verify-otp';
  if (snap.authMode === 'forgot') return '/forgot-password';
  if (snap.authMode === 'new') return '/reset-password';

  if (snap.sheet === 'expense') {
    if (snap.groupId && snap.expenseId) {
      return `/groups/${encodeURIComponent(snap.groupId)}/expense/${encodeURIComponent(snap.expenseId)}/edit`;
    }
    if (snap.groupId) {
      return `/groups/${encodeURIComponent(snap.groupId)}/add`;
    }
    return '/add';
  }
  if (snap.sheet === 'detail' && snap.groupId && snap.expenseId) {
    return `/groups/${encodeURIComponent(snap.groupId)}/expense/${encodeURIComponent(snap.expenseId)}`;
  }
  if (snap.sheet === 'members' && snap.groupId) {
    return `/groups/${encodeURIComponent(snap.groupId)}/members`;
  }

  if (snap.sub === 'assistant') {
    return snap.aiMode === 'remind' ? '/assistant/remind' : '/assistant';
  }
  if (snap.sub === 'alerts') return '/alerts';

  if (snap.tab === 'groups') {
    return snap.groupId ? `/groups/${encodeURIComponent(snap.groupId)}` : '/groups';
  }
  if (snap.tab === 'settle') return '/settle';
  if (snap.tab === 'more') {
    if (snap.more === 'plus') return '/profile/plus';
    if (snap.more === 'settings') return '/profile/settings';
    if (snap.more === 'guide') return '/profile/guide';
    if (snap.more === 'calc') return '/profile/calc';
    if (snap.more === 'analytics') return '/profile/analytics';
    return '/profile';
  }

  if (snap.step === 1) return '/onboarding/profile';
  if (snap.step === 2) return '/onboarding/group';
  return '/';
}

/**
 * Parses a URL pathname (for direct links and hard refreshes) into a NavSnapshot.
 * Unknown or malformed paths safely return null so the caller keeps the default root view.
 */
export function pathToNav(pathname: string): NavSnapshot | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home' || clean === '/dashboard') {
    return { ...DEFAULT_NAV };
  }
  if (clean === '/privacy') return { ...DEFAULT_NAV, doc: 'privacy' };
  if (clean === '/terms') return { ...DEFAULT_NAV, doc: 'terms' };

  if (clean === '/login') return { ...DEFAULT_NAV, authMode: 'in' };
  if (clean === '/signup') return { ...DEFAULT_NAV, authMode: 'signup' };
  if (clean === '/verify-otp') return { ...DEFAULT_NAV, authMode: 'verify_otp' };
  if (clean === '/forgot-password') return { ...DEFAULT_NAV, authMode: 'forgot' };
  if (clean === '/reset-password') return { ...DEFAULT_NAV, authMode: 'new' };

  if (clean === '/onboarding/profile') return { ...DEFAULT_NAV, step: 1 };
  if (clean === '/onboarding/group') return { ...DEFAULT_NAV, step: 2 };

  if (clean === '/add') return { ...DEFAULT_NAV, sheet: 'expense' };
  if (clean === '/settle') return { ...DEFAULT_NAV, tab: 'settle' };
  if (clean === '/alerts') return { ...DEFAULT_NAV, sub: 'alerts' };
  if (clean === '/assistant') return { ...DEFAULT_NAV, sub: 'assistant', aiMode: 'ask' };
  if (clean === '/assistant/remind') return { ...DEFAULT_NAV, sub: 'assistant', aiMode: 'remind' };

  if (clean === '/profile' || clean === '/more') return { ...DEFAULT_NAV, tab: 'more' };
  if (clean === '/profile/plus' || clean === '/plus') {
    return { ...DEFAULT_NAV, tab: 'more', more: 'plus' };
  }
  if (clean === '/profile/settings' || clean === '/settings') {
    return { ...DEFAULT_NAV, tab: 'more', more: 'settings' };
  }
  if (clean === '/profile/guide' || clean === '/guide') {
    return { ...DEFAULT_NAV, tab: 'more', more: 'guide' };
  }
  if (clean === '/profile/calc' || clean === '/calc') {
    return { ...DEFAULT_NAV, tab: 'more', more: 'calc' };
  }
  if (clean === '/profile/analytics' || clean === '/analytics') {
    return { ...DEFAULT_NAV, tab: 'more', more: 'analytics' };
  }

  const parts = clean.split('/').filter(Boolean);
  if (parts[0] === 'groups') {
    if (parts.length === 1) return { ...DEFAULT_NAV, tab: 'groups' };
    const gid = safeDecode(parts[1]);
    if (!isSafeId(gid)) return { ...DEFAULT_NAV, tab: 'groups' };

    if (parts.length === 2) {
      return { ...DEFAULT_NAV, tab: 'groups', groupId: gid };
    }
    if (parts.length === 3 && parts[2] === 'add') {
      return { ...DEFAULT_NAV, tab: 'groups', groupId: gid, sheet: 'expense' };
    }
    if (parts.length === 3 && parts[2] === 'members') {
      return { ...DEFAULT_NAV, tab: 'groups', groupId: gid, sheet: 'members' };
    }
    if (parts[2] === 'expense' && parts[3]) {
      const eid = safeDecode(parts[3]);
      if (!isSafeId(eid)) return { ...DEFAULT_NAV, tab: 'groups', groupId: gid };
      if (parts.length === 4) {
        return { ...DEFAULT_NAV, tab: 'groups', groupId: gid, sheet: 'detail', expenseId: eid };
      }
      if (parts.length === 5 && parts[4] === 'edit') {
        return { ...DEFAULT_NAV, tab: 'groups', groupId: gid, sheet: 'expense', expenseId: eid };
      }
    }
  }

  return null;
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
