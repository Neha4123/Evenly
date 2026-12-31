import { useSyncExternalStore } from 'react';
import { createSampleData } from '../data/sampleData';
import {
  askAi,
  fetchAiStatus,
  generateAiReminder,
  parseExpenseWithAi,
  scanBillWithAi,
} from '../lib/ai';
import {
  fetchBackendConfig,
  isSupabaseConfigured,
  loadRuntimeSupabaseConfig,
  supabase,
} from '../lib/supabase';
import { apiUrl } from '../lib/api';
import type {
  PilotNumbers,
  AdminNotificationOverview,
  DataState,
  Expense,
  ExpenseDraft,
  Group,
  JoinRequest,
  MyJoinRequest,
  Member,
  NavTab,
  NotificationPreferences,
  PairSummary,
  RouteState,
  Settlement,
  SplitMode,
  ToneKey,
} from '../types/evenly';
import {
  aiProblemNote,
  amountToAsk,
  answerLocally,
  buildAiFacts,
  buildReminderFallback,
  checkAiAnswer,
  checkAiReminder,
  type ChatTopic,
  clip,
  focusGroup,
  pickRemindTarget,
  remindTargets,
} from '../utils/assistant';
import { AVATARS } from '../utils/avatarsData';
import { TERMS_DATE } from '../utils/constants';
import {
  checkUpi,
  clone,
  genCode,
  isValidEmail,
  isValidIsoDate,
  normalizeCode,
  prefOn,
  sanitizeText,
  secureRandomInt,
  setPref,
  todayIso,
  uid,
  waPhone,
} from '../utils/format';
import { INVITED_KEY, noteJustMade } from '../utils/invited';
import {
  canUseSamplePreview,
  canViewAdminFeatures,
  isAuthorizedAdminIdentity,
  sanitizeAdminOnlyProfileFlags,
} from '../utils/adminAuth';
import { alerts, computeShares, DAY, fmt, itemShares, ledger, pairs, rupees } from '../utils/ledger';
import { billPaiseError, parseBillAmount } from '../utils/bill';
import { reminderPayLine } from '../utils/testing';
import { chimeOnce, prepareSound, showOnDevice } from '../lib/notify';
import { countUsage, setUsageReady } from '../lib/usage';
import {
  applyNavSnapshot,
  isNavSnapshot,
  navKey,
  navToPath,
  parentNav,
  pathToNav,
  snapshotNav,
} from '../utils/navigation';
import {
  type ConsentRecord,
  type ConsentSource,
  getConsentGateReason,
  hasCurrentConsent,
  parseMetadataConsent,
  parseProfileAgreement,
  PRIVACY_VERSION,
  shouldSkipDuplicateConsentWrite,
  SUPPORT_EMAIL,
  TERMS_VERSION,
  validateSignupConsent,
} from '../utils/legal';
import {
  canResendOtp,
  DEFAULT_NOTIFICATION_PREFS,
  getResendRemainingSec,
  normalizeOptionalPhone,
  requirePhone,
  OTP_RESEND_COOLDOWN_SEC,
  validateOtpCode,
  validateWhatsAppConsentUpdate,
} from '../utils/onboarding';
import {
  isPlusPlan,
  type PlusDemoState,
  type PlusPlan,
} from '../utils/plus';
import { completeRow, diffGroup, diffLabels, fromRow, GROUP_SELECT, rebaseGroup, ROWS, stampVersions } from '../utils/sync';
import {
  DEFAULT_INIT_TIMEOUT_MS,
  type InitStatus,
  formatInitErrorMessage,
  isTransientInitFailure,
  nextInitState,
} from '../utils/init';

const STORAGE_KEY = 'evenly_state_v1';
const THEME_KEY = 'evenly_theme';
const PLUS_DEMO_KEY = 'evenly_plus_demo_v1';
const NOTIF_PREFS_KEY = 'evenly_notif_prefs_v1';

function loadPlusDemo(): PlusDemoState {
  try {
    const raw = localStorage.getItem(PLUS_DEMO_KEY);
    if (!raw) return { active: false, plan: 'yearly', activatedAt: null };
    const parsed = JSON.parse(raw) as Partial<PlusDemoState>;
    const plan: PlusPlan = isPlusPlan(parsed.plan) ? parsed.plan : 'yearly';
    return {
      active: Boolean(parsed.active),
      plan,
      activatedAt: typeof parsed.activatedAt === 'number' ? parsed.activatedAt : null,
    };
  } catch {
    return { active: false, plan: 'yearly', activatedAt: null };
  }
}

function savePlusDemo(next: PlusDemoState) {
  try {
    localStorage.setItem(PLUS_DEMO_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function loadLocalNotifPrefs(): NotificationPreferences {
  const base: NotificationPreferences = {
    emailEnabled: DEFAULT_NOTIFICATION_PREFS.emailEnabled,
    whatsappEnabled: DEFAULT_NOTIFICATION_PREFS.whatsappEnabled,
    whatsappConsentAt: null,
    whatsappWithdrawnAt: null,
    phoneE164: '',
    groupInvites: DEFAULT_NOTIFICATION_PREFS.groupInvites,
    expenseUpdates: DEFAULT_NOTIFICATION_PREFS.expenseUpdates,
    settlementReminders: DEFAULT_NOTIFICATION_PREFS.settlementReminders,
  };
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_KEY);
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      emailEnabled: p.emailEnabled !== false,
      whatsappEnabled: Boolean(p.whatsappEnabled && p.phoneE164),
      whatsappConsentAt: typeof p.whatsappConsentAt === 'string' ? p.whatsappConsentAt : null,
      whatsappWithdrawnAt: typeof p.whatsappWithdrawnAt === 'string' ? p.whatsappWithdrawnAt : null,
      phoneE164: typeof p.phoneE164 === 'string' ? p.phoneE164 : '',
      groupInvites: p.groupInvites !== false,
      expenseUpdates: p.expenseUpdates !== false,
      settlementReminders: p.settlementReminders !== false,
    };
  } catch {
    return base;
  }
}

function saveLocalNotifPrefs(prefs: NotificationPreferences) {
  try {
    localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export interface ScoreboardTotals {
  users_onboarded: number;
  real_groups: number;
  real_expenses: number;
  confirmed_paid_paise: number;
  within7_confirmed_paid_paise: number;
  plus_answers: Record<string, number>;
}

export interface StoreSnapshot {
  data: DataState;
  route: RouteState;
  draft: ExpenseDraft | null;
  requests: JoinRequest[];
  myRequests: MyJoinRequest[];
  /** The newest thing that just arrived, shown for a few seconds. */
  toast: { key: string; text: string; more: number } | null;
  syncState: 'preview' | 'saved' | 'saving' | 'offline' | 'error';
  syncError: string;
  aiAvailable: boolean;
  userId: string | null;
  userEmail: string | null;
  emailConfirmed: boolean;
  isAnonymous: boolean;
  isAdmin: boolean;
  viewingAsRegularUser: boolean;
  samplePreviewActive: boolean;
  authChecked: boolean;
  consentRecord: ConsentRecord | null;
  consentGateReason: 'none' | 'missing' | 'updated';
  consentCheckDone: boolean;
  pendingOtpEmail: string;
  otpSentAt: number | null;
  notificationPrefs: NotificationPreferences;
  notificationOverview: AdminNotificationOverview | null;
  scoreboard: ScoreboardTotals | null;
  plusDemo: PlusDemoState;
  undoAvailable: boolean;
  enterTick: number;
  theme: 'system' | 'light' | 'dark';
  initStatus: InitStatus;
  initError: string;
  initRetrying: boolean;
  version: number;
}

function createEmptyData(): DataState {
  return {
    profile: {
      name: '',
      upi: '',
      phone: '',
      tone: 'friendly',
      onboarded: false,
      createdAt: Date.now(),
      prefs: {},
      read: {},
      avatar: { k: secureRandomInt(AVATARS.count) },
    },
    groups: [],
  };
}

function loadInitialData(): DataState {
  if (isSupabaseConfigured) {
    // Never seed fake sample groups into a real Supabase-configured session
    return createEmptyData();
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DataState;
      if (parsed && parsed.profile && Array.isArray(parsed.groups)) {
        // Never trust demo/admin flags stored in browser localStorage
        return {
          ...parsed,
          profile: sanitizeAdminOnlyProfileFlags(parsed.profile, false),
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return createEmptyData();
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

let aiServerAvailable = false;
let aiAuthRequired = false;

function computeAiAvailable(uid: string | null): boolean {
  return aiServerAvailable && (!aiAuthRequired || Boolean(uid));
}

let state: StoreSnapshot = {
  data: loadInitialData(),
  route: { ...initialRoute },
  draft: null,
  requests: [],
  myRequests: [],
  toast: null,
  syncState: isSupabaseConfigured ? 'saved' : 'preview',
  syncError: '',
  aiAvailable: false,
  userId: null,
  userEmail: null,
  emailConfirmed: false,
  isAnonymous: false,
  isAdmin: false,
  viewingAsRegularUser: false,
  samplePreviewActive: false,
  authChecked: !isSupabaseConfigured,
  consentRecord: null,
  consentGateReason: 'none',
  consentCheckDone: !isSupabaseConfigured,
  pendingOtpEmail: '',
  otpSentAt: null,
  notificationPrefs: loadLocalNotifPrefs(),
  notificationOverview: null,
  scoreboard: null,
  plusDemo: loadPlusDemo(),
  undoAvailable: false,
  enterTick: 0,
  theme: loadTheme(),
  initStatus: 'loading',
  initError: '',
  initRetrying: false,
  version: 0,
};

export interface SignupFormDraft {
  name: string;
  email: string;
  phone: string;
  password: string;
  whatsappConsent: boolean;
  legalAccepted: boolean;
}

// Held strictly in JS memory (never localStorage/sessionStorage) so navigating to
// Terms of Use or Privacy Policy and back preserves the in-progress signup form safely.
let signupDraft: SignupFormDraft = {
  name: '',
  email: '',
  phone: '',
  password: '',
  whatsappConsent: false,
  legalAccepted: false,
};

export function getSignupDraft(): SignupFormDraft {
  return { ...signupDraft };
}

export function updateSignupDraft(patch: Partial<SignupFormDraft>) {
  signupDraft = { ...signupDraft, ...patch };
}

export function clearSignupDraft() {
  signupDraft = {
    name: '',
    email: '',
    phone: '',
    password: '',
    whatsappConsent: false,
    legalAccepted: false,
  };
}

let undoSnapshot: DataState | null = null;
let undoGroupId: string | null = null;
let sampleBackupData: DataState | null = null;
let consentWriteInFlight = false;
let flashTimer: ReturnType<typeof setTimeout> | null = null;
let undoTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncedGroups: Record<string, Group> = {};
const groupSyncQueues: Record<string, Promise<void>> = {};
let authSubscribed = false;
let hashSubscribed = false;
let historySubscribed = false;
let listenerRefs = 0;
let activeBootPromise: Promise<void> | null = null;
let isInitialBootRunning = false;
let isApplyingPopstate = false;
let inAppHistoryDepth = 0;
let lastHistoryKey = '';
let lastHistoryUrl = '';
let pendingHistoryMode: 'push' | 'replace' = 'push';
let plusPopOverlayActive = false;
let uiOverlaySeq = 1;
const uiOverlayStack: Array<{ id: number; onClose: () => void }> = [];
const HISTORY_STATE_KEY = 'evenlyNav';
const SCROLL_STATE_KEY = 'evenlyScrollY';
const OVERLAY_STATE_KEY = 'evenlyOverlay';
let lastExpenseSubmitAt = 0;
let lastSettlementSubmitKey = '';
let lastSettlementSubmitAt = 0;
const listeners = new Set<() => void>();

function currentUrlForSnap(snap: ReturnType<typeof snapshotNav>): string {
  const path = navToPath(snap);
  if (typeof window === 'undefined') return path;
  return `${path}${window.location.search || ''}${window.location.hash || ''}`;
}

function saveCurrentScrollToHistory() {
  if (typeof window === 'undefined') return;
  try {
    const cur = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    window.history.replaceState({ ...cur, [SCROLL_STATE_KEY]: window.scrollY || 0 }, '');
  } catch {
    // ignore restricted history API environments
  }
}

function restoreScrollPosition(y: number) {
  if (typeof window === 'undefined') return;
  const target = Number.isFinite(y) && y > 0 ? y : 0;
  window.requestAnimationFrame(() => {
    window.scrollTo({ top: target, behavior: 'auto' });
  });
}

function syncBrowserHistory() {
  if (!historySubscribed || isApplyingPopstate || typeof window === 'undefined') return;
  const snap = snapshotNav(state.route);
  const key = navKey(snap);
  const targetUrl = currentUrlForSnap(snap);

  // Sync the daily Evenly Plus popup modal as a lightweight overlay history entry.
  if (state.route.showPlusPop && !plusPopOverlayActive && key === lastHistoryKey) {
    plusPopOverlayActive = true;
    saveCurrentScrollToHistory();
    try {
      window.history.pushState(
        {
          ...(window.history.state || {}),
          [HISTORY_STATE_KEY]: snap,
          [OVERLAY_STATE_KEY]: 'plus_pop',
          [SCROLL_STATE_KEY]: window.scrollY || 0,
        },
        '',
        targetUrl
      );
    } catch {
      // ignore
    }
    return;
  }

  if (key === lastHistoryKey) {
    // Popup closed programmatically (e.g. "Not now" / X) while overlay entry is on top.
    if (!state.route.showPlusPop && plusPopOverlayActive) {
      plusPopOverlayActive = false;
      try {
        if ((window.history.state as Record<string, unknown> | null)?.[OVERLAY_STATE_KEY] === 'plus_pop') {
          isApplyingPopstate = true;
          window.history.back();
          window.setTimeout(() => {
            isApplyingPopstate = false;
          }, 80);
        }
      } catch {
        // ignore
      }
    }
    pendingHistoryMode = 'push';
    return;
  }

  const mode = plusPopOverlayActive ? 'replace' : pendingHistoryMode;
  plusPopOverlayActive = false;
  pendingHistoryMode = 'push';

  if (mode === 'push') {
    saveCurrentScrollToHistory();
  }

  lastHistoryKey = key;
  lastHistoryUrl = targetUrl;
  try {
    const nextState: Record<string, unknown> = {
      ...(window.history.state || {}),
      [HISTORY_STATE_KEY]: snap,
      [SCROLL_STATE_KEY]: mode === 'replace' ? window.scrollY || 0 : 0,
    };
    delete nextState[OVERLAY_STATE_KEY];
    if (mode === 'replace') {
      window.history.replaceState(nextState, '', targetUrl);
    } else {
      window.history.pushState(nextState, '', targetUrl);
      inAppHistoryDepth += 1;
    }
  } catch {
    // ignore restricted history API environments
  }
}

export function goBack(fallback?: () => void) {
  if (typeof window !== 'undefined' && historySubscribed && inAppHistoryDepth > 0) {
    window.history.back();
    return;
  }
  if (fallback) {
    fallback();
    return;
  }
  const parent = parentNav(state.route);
  if (parent) {
    state = { ...state, route: applyNavSnapshot(state.route, parent, effectiveIsAdmin()) };
    pendingHistoryMode = 'replace';
    emit(true);
  }
}

export function pushUiOverlay(onClose: () => void): number {
  const id = uiOverlaySeq++;
  uiOverlayStack.push({ id, onClose });
  if (typeof window !== 'undefined' && historySubscribed) {
    saveCurrentScrollToHistory();
    try {
      window.history.pushState(
        {
          ...(window.history.state || {}),
          [HISTORY_STATE_KEY]: snapshotNav(state.route),
          [OVERLAY_STATE_KEY]: `ui_${id}`,
          [SCROLL_STATE_KEY]: 0,
        },
        '',
        lastHistoryUrl || currentUrlForSnap(snapshotNav(state.route))
      );
    } catch {
      // ignore
    }
  }
  return id;
}

export function dropUiOverlay(id: number, popHistory = false): void {
  const idx = uiOverlayStack.findIndex((x) => x.id === id);
  if (idx >= 0) uiOverlayStack.splice(idx, 1);
  if (popHistory && typeof window !== 'undefined') {
    try {
      if ((window.history.state as Record<string, unknown> | null)?.[OVERLAY_STATE_KEY] === `ui_${id}`) {
        isApplyingPopstate = true;
        window.history.back();
        window.setTimeout(() => {
          isApplyingPopstate = false;
        }, 80);
      }
    } catch {
      // ignore
    }
  }
}

export function disposeStoreListeners(): void {
  listenerRefs = Math.max(0, listenerRefs - 1);
  if (listenerRefs > 0 || typeof window === 'undefined') return;
  if (hashSubscribed) {
    window.removeEventListener('hashchange', readJoinHash);
    hashSubscribed = false;
  }
  if (historySubscribed) {
    window.removeEventListener('popstate', handlePopState);
    historySubscribed = false;
  }
}

function handlePopState(ev: PopStateEvent) {
  if (typeof window === 'undefined') return;

  // 1) Dismiss the daily Evenly Plus popup overlay first before stepping back a screen.
  if (state.route.showPlusPop || plusPopOverlayActive) {
    plusPopOverlayActive = false;
    state = { ...state, route: { ...state.route, showPlusPop: false } };
    isApplyingPopstate = true;
    try {
      emit(false);
    } finally {
      isApplyingPopstate = false;
    }
    return;
  }

  // 2) Close any active local sub-screen / modal / drawer overlay (e.g. Plus plan/checkout steps).
  if (uiOverlayStack.length > 0) {
    const top = uiOverlayStack.pop();
    if (top) {
      isApplyingPopstate = true;
      try {
        top.onClose();
      } finally {
        isApplyingPopstate = false;
      }
      return;
    }
  }

  // 3) Restore previous/next screen snapshot (or step to logical parent if history state is absent).
  const evState = (ev.state || null) as Record<string, unknown> | null;
  const rawSnap = evState?.[HISTORY_STATE_KEY];
  const allowAdmin = effectiveIsAdmin();
  const target = isNavSnapshot(rawSnap)
    ? rawSnap
    : pathToNav(window.location.pathname) || parentNav(state.route);
  if (!target) return;

  const nextRoute = applyNavSnapshot(state.route, target, allowAdmin);
  const nextSnap = snapshotNav(nextRoute);
  lastHistoryKey = navKey(nextSnap);
  lastHistoryUrl = currentUrlForSnap(nextSnap);
  inAppHistoryDepth = Math.max(0, inAppHistoryDepth - 1);
  const savedY = typeof evState?.[SCROLL_STATE_KEY] === 'number' ? (evState[SCROLL_STATE_KEY] as number) : 0;

  isApplyingPopstate = true;
  try {
    state = {
      ...state,
      draft: nextRoute.sheet ? state.draft : null,
      route: nextRoute,
    };
    emit(true);
    restoreScrollPosition(savedY);
  } finally {
    isApplyingPopstate = false;
  }
}

applyTheme(state.theme);

function mapAuthError(err: unknown): string {
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  if (msg.includes('captcha')) {
    return 'The security check did not go through. Please try again, or reload the page if it keeps happening.';
  }
  if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
    return 'Incorrect email or password. Please try again.';
  }
  if (msg.includes('already registered') || msg.includes('already exists') || msg.includes('user already')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Please verify your email using the 6-digit code we sent before signing in.';
  }
  if (msg.includes('token has expired') || msg.includes('otp_expired') || msg.includes('expired')) {
    return 'That verification code has expired. Tap Resend code to get a new one.';
  }
  if (msg.includes('invalid token') || msg.includes('invalid otp') || msg.includes('token is invalid')) {
    return 'That 6-digit code is incorrect. Please check your email and try again.';
  }
  if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('security purposes')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (msg.includes('password')) {
    return 'Choose a stronger password (at least 8 characters).';
  }
  if (msg.includes('network') || msg.includes('fetch')) {
    return 'Network error. Check your connection and try again.';
  }
  return 'Could not complete that account action right now. Please try again.';
}

function emit(bumpEnter = false) {
  state = {
    ...state,
    aiAvailable: computeAiAvailable(state.userId),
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
  syncBrowserHistory();
  listeners.forEach((fn) => fn());
}

function setFlash(msg: string, withUndo?: DataState, label = 'Undo', touchedGroupId?: string) {
  if (flashTimer) clearTimeout(flashTimer);
  if (undoTimer) clearTimeout(undoTimer);
  undoSnapshot = withUndo || null;
  undoGroupId = touchedGroupId || null;
  state = { ...state, route: { ...state.route, flash: msg, undoLabel: withUndo ? label : '' } };
  flashTimer = setTimeout(() => {
    state = { ...state, route: { ...state.route, flash: '', undoLabel: '' } };
    undoSnapshot = null;
    undoGroupId = null;
    emit();
  }, withUndo ? 10000 : 7000);
  if (withUndo) {
    undoTimer = setTimeout(() => {
      undoSnapshot = null;
      undoGroupId = null;
      emit();
    }, 10000);
  }
  emit();
}

export function clearFlash() {
  if (flashTimer) clearTimeout(flashTimer);
  state = { ...state, route: { ...state.route, flash: '', undoLabel: '' } };
  undoSnapshot = null;
  undoGroupId = null;
  emit();
}

export function performUndo() {
  if (!undoSnapshot) return;
  const prev = undoSnapshot;
  const gid = undoGroupId;
  const now = state.data.groups.find((x) => x.id === gid);
  undoSnapshot = null;
  undoGroupId = null;
  if (flashTimer) clearTimeout(flashTimer);
  if (undoTimer) clearTimeout(undoTimer);
  state = {
    ...state,
    data: prev,
    route: { ...state.route, flash: 'Undone.', undoLabel: '' },
  };
  if (gid) {
    const g = prev.groups.find((x) => x.id === gid);
    // A recorded receipt is final for the database, so undoing it marks it "not received" instead of removing it.
    const me = g ? meOf(g) : '';
    const receipt = now?.settlements.find(
      (s) => s.status === 'confirmed' && s.to === me && !g?.settlements.some((x) => x.id === s.id)
    );
    if (g && receipt) g.settlements.push({ ...receipt, status: 'rejected', rejectedAt: Date.now(), confirmedAt: undefined });
    if (g) enqueueGroupSync(g);
  }
  flashTimer = setTimeout(() => {
    state = { ...state, route: { ...state.route, flash: '' } };
    emit();
  }, 3500);
  emit();
}

function enqueueGroupSync(next: Group) {
  if (!supabase || !state.userId || state.samplePreviewActive) return;
  const snapshot = clone(next);
  const prevQueue = groupSyncQueues[snapshot.id] || Promise.resolve();
  groupSyncQueues[snapshot.id] = prevQueue
    .catch(() => {})
    .then(() => syncGroupToSupabase(snapshot));
}

/** Loads the rest of a long history: one request returns at most 1,000 expenses or payments per group. */
async function withFullHistory(row: any): Promise<any> {
  await completeRow(row, async (list, from, to) => {
    const { data, error } = await supabase!
      .from(list)
      .select(ROWS[list])
      .eq('group_id', row.id)
      .order('at')
      .order('id')
      .range(from, to);
    if (error) throw error;
    return data || [];
  });
  return row;
}

async function saveLabels(groupId: string, labels: NonNullable<ReturnType<typeof diffLabels>>): Promise<boolean> {
  try {
    const { error } = await supabase!.rpc('set_group_labels', {
      p_group: groupId,
      p_categories: labels.categories,
      p_picture: labels.picture,
    });
    if (error) countUsage('save_failed');
    return !error;
  } catch {
    return false;
  }
}

async function syncGroupToSupabase(next: Group) {
  if (!supabase || !state.userId || state.samplePreviewActive) return;
  const prev = lastSyncedGroups[next.id];
  if (!prev) return;
  const ops = diffGroup(prev, next);
  const labels = diffLabels(prev, next);
  if (!ops.length && !labels) return;
  state = { ...state, syncState: 'saving', syncError: '' };
  emit();
  try {
    const { data: reply, error } = ops.length
      ? await supabase.rpc('change_group', { p_group: next.id, p_ops: ops })
      : { data: null, error: null };
    if (error) {
      // Attempt conflict recovery by reloading remote and rebasing cleanly
      const { data: row } = await supabase
        .from('groups')
        .select(GROUP_SELECT)
        .eq('id', next.id)
        .maybeSingle();
      if (row) {
        const remote = fromRow(await withFullHistory(row));
        // P0001 is one of the database's own rules saying no: show the real state and its reason, do not keep the change.
        if (error.code === 'P0001' && !error.message.startsWith('Conflict')) {
          lastSyncedGroups[next.id] = clone(remote);
          remote.me = state.data.groups.find((g) => g.id === next.id)?.me ?? remote.me;
          state = {
            ...state,
            data: { ...state.data, groups: state.data.groups.map((g) => (g.id === next.id ? remote : g)) },
            syncState: 'saved',
            syncError: '',
          };
          setFlash(`Not saved: ${error.message.replace(/\.$/, '')}.`);
          return;
        }
        const rebased = rebaseGroup(remote, prev, next);
        lastSyncedGroups[next.id] = clone(remote);
        const idx = state.data.groups.findIndex((g) => g.id === next.id);
        if (idx >= 0) {
          const updated = clone(state.data);
          rebased.group.me = updated.groups[idx].me;
          updated.groups[idx] = rebased.group;
          state = { ...state, data: updated };
        }
        if (rebased.lost.length) {
          setFlash(`Someone else updated ${rebased.lost[0]}. Showing the latest version.`);
        }
      }
      throw error;
    }
    lastSyncedGroups[next.id] = clone(next);
    stampVersions(lastSyncedGroups[next.id], reply);
    if (labels && !(await saveLabels(next.id, labels))) {
      // The money part is saved. Only the category or picture is tried again with the next change.
      const synced = lastSyncedGroups[next.id];
      synced.pic = prev.pic;
      synced.expenses.forEach((e) => {
        if (labels.categories[e.id]) e.category = prev.expenses.find((x) => x.id === e.id)?.category;
      });
      setFlash(labels.picture != null ? 'The group picture could not be saved. Please try again.' : 'Saved, but without the category. Please try again.');
    }
    state = { ...state, syncState: 'saved', syncError: '' };
  } catch {
    countUsage('save_failed');
    state = {
      ...state,
      syncState: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
      syncError: 'Could not save your latest change to the server. Please check your connection and try again.',
    };
    setFlash(state.syncError);
  }
  emit();
}

async function syncProfileToSupabase() {
  if (!supabase || !state.userId || state.samplePreviewActive) return;
  try {
    const { error } = await supabase.from('private_docs').upsert({
      user_id: state.userId,
      doc_id: 'profile',
      data: state.data.profile,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  } catch {
    state = {
      ...state,
      syncState: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
      syncError: 'Could not sync your profile settings.',
    };
    emit();
  }
}

function updateData(
  mutator: (draft: DataState) => void,
  options?: { undoMsg?: string; touchedGroupId?: string }
) {
  const before = options?.undoMsg ? clone(state.data) : undefined;
  const next = clone(state.data);
  mutator(next);
  state = { ...state, data: next };
  if (options?.touchedGroupId) {
    const g = next.groups.find((x) => x.id === options.touchedGroupId);
    if (g) {
      g.updatedAt = Date.now();
      enqueueGroupSync(g);
    }
  }
  if (options?.undoMsg && before) {
    setFlash(options.undoMsg, before, 'Undo', options.touchedGroupId);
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

export function isAuthorizedAdmin(): boolean {
  return isAuthorizedAdminIdentity({
    serverVerifiedAdmin: state.isAdmin,
    email: state.userEmail,
    emailConfirmed: state.emailConfirmed,
  });
}

export function canUseSampleDataPreview(): boolean {
  return canUseSamplePreview({
    serverVerifiedAdmin: state.isAdmin,
    email: state.userEmail,
    emailConfirmed: state.emailConfirmed,
  });
}

export function effectiveIsAdmin(): boolean {
  return canViewAdminFeatures({
    serverVerifiedAdmin: state.isAdmin,
    email: state.userEmail,
    emailConfirmed: state.emailConfirmed,
    viewingAsRegularUser: state.viewingAsRegularUser,
  });
}

export function getAlerts(now = Date.now(), groups = state.data.groups) {
  const raw = alerts(groups, now, meOf);
  const reqAlerts = state.requests.map((r) => ({
    key: `req:${r.id}`,
    type: 'request' as const,
    at: r.at,
    g: r.groupId,
    text: `${r.name} asked to join ${r.groupName}.`,
  }));
  const mine = state.myRequests
    .filter((r) => r.status !== 'pending' && now - r.at < 14 * DAY)
    .map((r) => ({
      key: `mr:${r.id}:${r.status}`,
      type: 'invite' as const,
      at: r.at,
      g: '',
      text:
        r.status === 'accepted'
          ? `You were let into ${r.groupName}.`
          : `Your request to join ${r.groupName} was declined.`,
    }));
  const account = (state.data.profile.events || []).map((e) => ({ ...e, type: 'security' as const, g: '' }));
  const all = [...reqAlerts, ...mine, ...account, ...raw].sort((a, b) => b.at - a.at);
  return all.filter((a) => prefOn(state.data.profile.prefs, a.type === 'request' ? 'invite' : a.type));
}

export function getUnreadCount(): number {
  const read = state.data.profile.read || {};
  return getAlerts().filter((a) => !read[a.key]).length;
}

function readJoinHash() {
  if (typeof window === 'undefined') return;
  const match = /^#join=([A-Za-z0-9-]{6,12})$/.exec(window.location.hash || '');
  if (match) {
    const code = normalizeCode(match[1]);
    if (code.length >= 6) {
      state = {
        ...state,
        route: { ...state.route, tab: 'groups', groupId: null, joinCode: code },
      };
      emit();
    }
  }
}

type JoinRow = { id: string; group_id: string; user_id: string; name: string; note: string | null; at: number };

/** Requests for me to answer. My own requests to join other groups are not for me to answer. */
async function loadJoinRequests(userId: string) {
  return supabase!
    .from('join_requests')
    .select('id,group_id,user_id,name,note,at,status')
    .eq('status', 'pending')
    .neq('user_id', userId);
}

function toJoinRequests(rows: JoinRow[], groups: Group[]): JoinRequest[] {
  return rows.map((r) => ({
    id: r.id,
    groupId: r.group_id,
    groupName: groups.find((g) => g.id === r.group_id)?.name || 'Group',
    userId: r.user_id,
    name: r.name,
    note: r.note || '',
    at: Number(r.at) || Date.now(),
  }));
}

/** Null when it could not be loaded, for example before live_updates.sql is installed. */
async function loadMyRequests(): Promise<MyJoinRequest[] | null> {
  const { data, error } = await supabase!.rpc('my_join_requests');
  if (error || !Array.isArray(data)) return null;
  return data.map((r: { id: string; group_name: string; status: MyJoinRequest['status']; at: number }) => ({
    id: r.id,
    groupName: r.group_name,
    status: r.status,
    at: Number(r.at) || Date.now(),
  }));
}

/* ---------------- Live updates ---------------- */

let liveUser = '';
let stopLiveNow: (() => void) | null = null;
let announced: Set<string> | null = null;
let liveBusy = false;
let liveAgain = false;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

/** Tells the person about anything new. The first call after signing in only learns what is already there. */
function announceNew(list: ReturnType<typeof getAlerts>) {
  if (state.samplePreviewActive) return;
  const first = announced === null;
  const known = (announced = announced || new Set<string>());
  const read = state.data.profile.read || {};
  const fresh = list.filter((a) => !known.has(a.key) && !read[a.key]);
  list.forEach((a) => known.add(a.key));
  if (first || !fresh.length) return;
  countUsage('note_shown');
  const [newest] = fresh;
  const muted = !prefOn(state.data.profile.prefs, 'sound');
  if (document.hidden && prefOn(state.data.profile.prefs, 'device')) {
    void showOnDevice(newest.text, newest.key, muted).then((shown) => {
      if (!shown && !muted) void chimeOnce(newest.key);
    });
  } else if (!muted) void chimeOnce(newest.key);
  state = { ...state, toast: { key: newest.key, text: newest.text, more: fresh.length - 1 } };
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(dismissToast, 7000);
  emit();
}

export function dismissToast() {
  if (!state.toast) return;
  state = { ...state, toast: null };
  emit();
}

export function openToast() {
  // The change may still be held back so that Undo stays correct. Looking at it matters more now.
  undoSnapshot = null;
  undoGroupId = null;
  state = { ...state, toast: null };
  countUsage('note_opened');
  openAlerts();
  void refreshLive();
}

/** Loads what changed for me. Runs one at a time, and never replaces something that is still being saved. */
async function refreshLive(): Promise<void> {
  if (liveBusy) {
    liveAgain = true;
    return;
  }
  const uidNow = state.userId;
  if (!supabase || !uidNow || uidNow !== liveUser || state.samplePreviewActive) return;
  liveBusy = true;
  const groupsNow = state.data.groups;
  try {
    const [groups, reqRes, myRequests] = await Promise.all([fetchGroups(uidNow), loadJoinRequests(uidNow), loadMyRequests()]);
    if (state.userId !== uidNow) return;
    if (!reqRes.error) state = { ...state, requests: toJoinRequests(reqRes.data || [], groups || state.data.groups) };
    if (myRequests) state = { ...state, myRequests };
    if (groups) {
      announceNew(getAlerts(Date.now(), groups));
      // Undo puts back everything as it was, so newer data waits until Undo is gone.
      // The same goes for a change made here in the meantime.
      if (undoSnapshot || state.data.groups !== groupsNow || state.syncState === 'saving') liveAgain = true;
      else applyGroups(groups);
    }
    emit();
  } catch {
    // Offline or a slow connection: the next change, or the regular check, tries again.
  } finally {
    liveBusy = false;
    if (liveAgain) {
      liveAgain = false;
      setTimeout(() => void refreshLive(), 1500);
    }
  }
}

function startLive(userId: string) {
  if (!supabase || typeof window === 'undefined' || liveUser === userId) return;
  stopLive();
  liveUser = userId;
  setUsageReady(!state.samplePreviewActive);
  countUsage('app_open');
  let soon: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    if (soon) clearTimeout(soon);
    soon = setTimeout(() => void refreshLive(), 250);
  };
  const client = supabase;
  const channel = client
    .channel(`pulse:${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_pulse', filter: `user_id=eq.${userId}` }, check)
    // Anything that changed while the connection was down is picked up when it is back.
    .subscribe((status) => status === 'SUBSCRIBED' && check());
  const whenVisible = () => !document.hidden && check();
  const timer = setInterval(whenVisible, 30_000); // also covers a blocked live connection and the 7-day marks
  const fromDevice = (e: MessageEvent) => e.data === 'open-alerts' && openToast();
  const unprepare = prepareSound();
  document.addEventListener('visibilitychange', whenVisible);
  window.addEventListener('online', check);
  navigator.serviceWorker?.addEventListener('message', fromDevice);
  stopLiveNow = () => {
    if (soon) clearTimeout(soon);
    clearInterval(timer);
    unprepare();
    document.removeEventListener('visibilitychange', whenVisible);
    window.removeEventListener('online', check);
    navigator.serviceWorker?.removeEventListener('message', fromDevice);
    void client.removeChannel(channel);
  };
}

function stopLive() {
  setUsageReady(false);
  stopLiveNow?.();
  stopLiveNow = null;
  liveUser = '';
  announced = null;
  liveAgain = false;
  if (toastTimer) clearTimeout(toastTimer);
  if (state.toast) state = { ...state, toast: null };
}

/** Keeps the last few account events, such as a new password, in the notification history. */
function noteAccountEvent(text: string) {
  if (!state.userId) return;
  const at = Date.now();
  updateData((d) => {
    d.profile.events = [...(d.profile.events || []), { key: `s:${at}`, at, text }].slice(-10);
  });
  void syncProfileToSupabase();
  announceNew(getAlerts());
}

export function answerNotifyQuestion() {
  updateData((d) => {
    d.profile.askedNotify = true;
  });
  void syncProfileToSupabase();
}

/** When the signed-in account was made, as the sign-in service reports it. */
let signUp: { id: string; at: number } | null = null;

async function hydrateSupabaseUser(
  user: {
    id: string;
    email?: string | null;
    email_confirmed_at?: string | null;
    is_anonymous?: boolean;
    created_at?: string;
  },
  opts: { initialBoot?: boolean; markReadyOnComplete?: boolean } = {}
) {
  if (!supabase) return;
  const madeAt = Date.parse(user.created_at || '');
  if (madeAt) signUp = { id: user.id, at: madeAt };
  const emailConfirmed = Boolean(user.email_confirmed_at);
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  state = {
    ...state,
    userId: user.id,
    userEmail: user.email || null,
    emailConfirmed,
    isAnonymous: Boolean(user.is_anonymous),
    syncState: 'saving',
    syncError: '',
  };
  try {
    const [profileRes, groupsRes, adminRes, reqRes, myRequests] = await Promise.all([
      supabase
        .from('private_docs')
        .select('data')
        .eq('user_id', user.id)
        .eq('doc_id', 'profile')
        .maybeSingle(),
      supabase.from('groups').select(GROUP_SELECT),
      supabase.rpc('is_admin'),
      loadJoinRequests(user.id),
      loadMyRequests(),
    ]);

    if (opts.initialBoot) {
      if (profileRes.error) {
        const errObj = { ...profileRes.error, status: profileRes.status };
        if (isTransientInitFailure(errObj, isOnline)) throw errObj;
      }
      if (groupsRes.error) {
        const errObj = { ...groupsRes.error, status: groupsRes.status };
        if (isTransientInitFailure(errObj, isOnline)) throw errObj;
      }
    }

    const nextData = clone(state.data);
    if (profileRes.data?.data && typeof profileRes.data.data === 'object') {
      nextData.profile = { ...nextData.profile, ...(profileRes.data.data as Partial<DataState['profile']>) };
    }

    if (signUp?.id === user.id) nextData.profile.createdAt = signUp.at;

    lastSyncedGroups = {};
    if (Array.isArray(groupsRes.data)) {
      const parsed = (await Promise.all(groupsRes.data.map(withFullHistory))).map(fromRow);
      parsed.forEach((g) => {
        const myMem = g.members.find((m) => m.uid === user.id);
        g.me = myMem?.id || g.members[0]?.id || 'me';
        lastSyncedGroups[g.id] = clone(g);
      });
      nextData.groups = parsed;
    }

    const serverVerifiedAdmin = adminRes.error ? false : Boolean(adminRes.data);
    const verifiedAdmin = isAuthorizedAdminIdentity({
      serverVerifiedAdmin,
      email: user.email,
      emailConfirmed,
    });
    nextData.profile = sanitizeAdminOnlyProfileFlags(nextData.profile, verifiedAdmin);

    const joinRequests = toJoinRequests(reqRes.data || [], nextData.groups);

    const userMeta = (user as { user_metadata?: Record<string, unknown> }).user_metadata;
    let resolvedConsent: ConsentRecord | null =
      parseMetadataConsent(userMeta) || parseProfileAgreement(nextData.profile.agreed);

    // Check authoritative user_consents table when migration has been applied.
    try {
      const { data: cData, error: cErr } = await supabase
        .from('user_consents')
        .select('terms_version, privacy_version, accepted_at, consent_status, age_confirmed, source')
        .eq('user_id', user.id)
        .eq('consent_status', 'accepted')
        .order('accepted_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!cErr && cData) {
        resolvedConsent = {
          termsVersion: String(cData.terms_version || ''),
          privacyVersion: String(cData.privacy_version || ''),
          acceptedAt: cData.accepted_at,
          consentStatus: cData.consent_status === 'withdrawn' ? 'withdrawn' : 'accepted',
          ageConfirmed: cData.age_confirmed === true,
          source: cData.source,
        };
      }
    } catch {
      // Gracefully fall back to metadata/profile agreement if user_consents table isn't migrated yet
    }

    const gateReason = getConsentGateReason(resolvedConsent);

    state = {
      ...state,
      data: state.samplePreviewActive ? state.data : nextData,
      isAdmin: verifiedAdmin,
      viewingAsRegularUser: verifiedAdmin ? state.viewingAsRegularUser : false,
      samplePreviewActive: verifiedAdmin ? state.samplePreviewActive : false,
      consentRecord: resolvedConsent,
      consentGateReason: gateReason,
      consentCheckDone: true,
      authChecked: true,
      requests: joinRequests,
      myRequests: myRequests || state.myRequests,
      syncState: state.samplePreviewActive ? 'preview' : 'saved',
      syncError: '',
    };
    if (!verifiedAdmin) {
      sampleBackupData = null;
    }
    await loadNotificationPreferences(user.id, { skipEmit: true });
    startLive(user.id);
    announceNew(getAlerts());
    if (verifiedAdmin) {
      void fetchScoreboardTotals();
      void fetchAdminNotificationOverview();
    }
    if (opts.markReadyOnComplete) {
      state = {
        ...state,
        initStatus: nextInitState(state.initStatus, 'boot_success'),
        initError: '',
        initRetrying: false,
      };
    }
  } catch (err) {
    if (opts.initialBoot) {
      throw err;
    }
    state = {
      ...state,
      authChecked: true,
      consentCheckDone: true,
      syncState: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
      syncError: 'Could not load your latest groups. Please refresh or check your connection.',
    };
  }
  emit();
}

export async function fetchPilotNumbers(): Promise<PilotNumbers | null> {
  if (!supabase || !isAuthorizedAdmin()) return null;
  const { data, error } = await supabase.rpc('admin_pilot_numbers');
  return error ? null : (data as PilotNumbers);
}

export async function fetchScoreboardTotals() {
  if (!supabase || !isAuthorizedAdmin()) return;
  try {
    const { data, error } = await supabase.rpc('scoreboard_totals');
    if (!error && data) {
      state = { ...state, scoreboard: data as ScoreboardTotals };
      emit();
    }
  } catch {
    // ignore
  }
}

export async function loadNotificationPreferences(
  targetUserId?: string,
  opts: { skipEmit?: boolean } = {}
) {
  const uid = targetUserId ?? state.userId;
  if (!supabase || !uid) {
    state = { ...state, notificationPrefs: loadLocalNotifPrefs() };
    if (!opts.skipEmit) emit();
    return;
  }
  try {
    const { data, error } = await supabase
      .from('notification_preferences')
      .select(
        'email_enabled, whatsapp_enabled, whatsapp_consent_at, whatsapp_withdrawn_at, phone_e164, group_invites, expense_updates, settlement_reminders'
      )
      .eq('user_id', uid)
      .maybeSingle();
    if (!error && data) {
      const next: NotificationPreferences = {
        emailEnabled: data.email_enabled !== false,
        whatsappEnabled: Boolean(data.whatsapp_enabled),
        whatsappConsentAt: data.whatsapp_consent_at || null,
        whatsappWithdrawnAt: data.whatsapp_withdrawn_at || null,
        phoneE164: String(data.phone_e164 || ''),
        groupInvites: data.group_invites !== false,
        expenseUpdates: data.expense_updates !== false,
        settlementReminders: data.settlement_reminders !== false,
      };
      state = { ...state, notificationPrefs: next };
      if (!opts.skipEmit) emit();
    }
  } catch {
    // graceful fallback when migration has not yet been applied
  }
}

export async function saveNotificationPreferences(
  patch: Partial<NotificationPreferences> & { phoneRaw?: string }
): Promise<{ ok: boolean; error: string }> {
  const merged: NotificationPreferences = {
    ...state.notificationPrefs,
    ...patch,
  };
  const phoneInput = patch.phoneRaw !== undefined ? patch.phoneRaw : merged.phoneE164;
  const check = validateWhatsAppConsentUpdate({
    whatsappEnabled: merged.whatsappEnabled,
    phone: phoneInput,
  });
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const nowIso = new Date().toISOString();
  const prevWa = state.notificationPrefs.whatsappEnabled;
  const next: NotificationPreferences = {
    ...merged,
    phoneE164: check.phoneE164,
    whatsappConsentAt:
      merged.whatsappEnabled && !prevWa ? nowIso : state.notificationPrefs.whatsappConsentAt,
    whatsappWithdrawnAt:
      !merged.whatsappEnabled && prevWa ? nowIso : state.notificationPrefs.whatsappWithdrawnAt,
  };

  if (!supabase || !state.userId) {
    saveLocalNotifPrefs(next);
    state = { ...state, notificationPrefs: next };
    emit();
    setFlash('Notification preferences saved in this browser.');
    return { ok: true, error: '' };
  }

  try {
    const { data, error } = await supabase.rpc('upsert_notification_preferences', {
      p_email_enabled: next.emailEnabled,
      p_whatsapp_enabled: next.whatsappEnabled,
      p_phone_e164: next.phoneE164,
      p_group_invites: next.groupInvites,
      p_expense_updates: next.expenseUpdates,
      p_settlement_reminders: next.settlementReminders,
    });
    if (error) {
      return {
        ok: false,
        error: 'Could not save notification preferences right now. Make sure the onboarding SQL migration is applied.',
      };
    }
    const saved: NotificationPreferences = data
      ? {
          emailEnabled: data.email_enabled !== false,
          whatsappEnabled: Boolean(data.whatsapp_enabled),
          whatsappConsentAt: data.whatsapp_consent_at || null,
          whatsappWithdrawnAt: data.whatsapp_withdrawn_at || null,
          phoneE164: String(data.phone_e164 || ''),
          groupInvites: data.group_invites !== false,
          expenseUpdates: data.expense_updates !== false,
          settlementReminders: data.settlement_reminders !== false,
        }
      : next;
    state = { ...state, notificationPrefs: saved };
    emit();
    setFlash(
      !saved.whatsappEnabled && prevWa
        ? 'WhatsApp notifications turned off and consent withdrawn.'
        : 'Notification preferences saved.'
    );
    return { ok: true, error: '' };
  } catch {
    return { ok: false, error: 'Network error while saving preferences. Please try again.' };
  }
}

export async function triggerWelcomeNotifications(): Promise<void> {
  if (!supabase || !state.userId) return;
  try {
    await supabase.functions.invoke('send-welcome-notifications', {
      body: { mode: 'welcome' },
    });
  } catch {
    // Notification delivery failures must never block onboarding or login.
  }
}

export async function fetchAdminNotificationOverview() {
  if (!supabase || !isAuthorizedAdmin()) return;
  try {
    const { data, error } = await supabase.rpc('admin_notification_overview');
    if (!error && data && typeof data === 'object') {
      state = {
        ...state,
        notificationOverview: data as AdminNotificationOverview,
      };
      emit();
    }
  } catch {
    // ignore when migration is pending
  }
}

export async function retryNotificationEvent(
  eventId: string
): Promise<{ ok: boolean; error: string; status?: string }> {
  if (!supabase || !isAuthorizedAdmin()) {
    return { ok: false, error: 'Administrator access required.' };
  }
  try {
    const { data, error } = await supabase.functions.invoke('send-welcome-notifications', {
      body: { mode: 'retry', eventId },
    });
    if (error) {
      return {
        ok: false,
        error: 'Could not retry notification. Confirm the Edge Function and provider secrets are configured.',
      };
    }
    await fetchAdminNotificationOverview();
    const resStatus =
      data?.result?.email || data?.result?.whatsapp || data?.status || 'processed';
    return { ok: true, error: '', status: String(resStatus) };
  } catch {
    return { ok: false, error: 'Network error while retrying notification.' };
  }
}

export function activateDemoPlus(plan: PlusPlan) {
  const safePlan: PlusPlan = isPlusPlan(plan) ? plan : 'yearly';
  const next: PlusDemoState = { active: true, plan: safePlan, activatedAt: Date.now() };
  savePlusDemo(next);
  state = { ...state, plusDemo: next };
  emit();
  setFlash(
    `Evenly Plus Demo (${safePlan === 'yearly' ? 'Yearly · ₹799/yr' : 'Monthly · ₹99/mo'}) unlocked — no real payment collected.`
  );
}

export function switchToFreePlan() {
  const next: PlusDemoState = { active: false, plan: state.plusDemo.plan, activatedAt: null };
  savePlusDemo(next);
  state = { ...state, plusDemo: next };
  emit();
  setFlash('Switched back to Evenly Free. All core splitting features remain free.');
}

export function saveItemizedReceiptExpense(input: {
  groupId: string;
  desc: string;
  paidBy: string;
  date: string;
  sharesPaise: Record<string, number>;
}): { ok: boolean; error?: string } {
  const g = state.data.groups.find((x) => x.id === input.groupId);
  if (!g) return { ok: false, error: 'Pick a group first.' };
  const validIds = new Set(g.members.filter((m) => !m.inactive && !m.erased).map((m) => m.id));
  if (!validIds.has(input.paidBy)) {
    return { ok: false, error: 'Choose who paid for this receipt.' };
  }
  const cleanShares: Record<string, number> = {};
  let total = 0;
  for (const [id, amt] of Object.entries(input.sharesPaise)) {
    if (!validIds.has(id)) continue;
    const p = Math.round(Number(amt) || 0);
    if (p > 0) {
      cleanShares[id] = p;
      total += p;
    }
  }
  if (total <= 0) {
    return { ok: false, error: 'Assign at least one item to a group member.' };
  }
  const amountError = billPaiseError(total);
  if (amountError) return { ok: false, error: amountError };
  const now = Date.now();
  if (now - lastExpenseSubmitAt < 700) {
    return { ok: false, error: 'Already saving this expense. Please wait a moment.' };
  }
  const cleanDesc = sanitizeText(input.desc || 'Receipt expense', 120) || 'Receipt expense';
  const safeDate = isValidIsoDate(input.date) ? input.date : todayIso();
  const dup = g.expenses.some(
    (e) =>
      !e.cancelled &&
      e.amount === total &&
      e.date === safeDate &&
      e.desc.trim().toLowerCase() === cleanDesc.toLowerCase()
  );
  if (dup) {
    return { ok: false, error: 'An identical expense for today already exists in this group.' };
  }
  lastExpenseSubmitAt = now;
  const me = meOf(g);

  updateData(
    (data) => {
      const grp = data.groups.find((x) => x.id === g.id);
      if (!grp) return;
      grp.expenses.push({
        id: uid(),
        desc: cleanDesc,
        amount: total,
        paidBy: input.paidBy,
        by: me,
        mode: 'items',
        shares: cleanShares,
        weights: null,
        pcts: null,
        at: now,
        date: safeDate,
        history: [{ at: now, by: me, what: 'added' }],
      });
    },
    { touchedGroupId: g.id }
  );
  setFlash(`Saved “${cleanDesc}” (${fmt(total)}) to ${g.name}.`);
  return { ok: true };
}

async function runInitialBoot(forceRetry = false): Promise<void> {
  isInitialBootRunning = true;
  try {
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    const [configRes, aiRes] = await Promise.all([
      fetchBackendConfig({ force: forceRetry, timeoutMs: DEFAULT_INIT_TIMEOUT_MS }),
      fetchAiStatus(DEFAULT_INIT_TIMEOUT_MS),
    ]);

    if (!configRes.ok || !aiRes.ok) {
      const errSource = !configRes.ok ? configRes.error : aiRes.error;
      state = {
        ...state,
        initStatus: nextInitState(state.initStatus, 'boot_error'),
        initError: formatInitErrorMessage(errSource, isOnline),
        initRetrying: false,
      };
      emit();
      return;
    }

    aiServerAvailable = aiRes.available;
    aiAuthRequired = aiRes.authRequired;

    if (!supabase) {
      state = {
        ...state,
        aiAvailable: computeAiAvailable(state.userId),
        authChecked: true,
        consentCheckDone: true,
        syncState: isSupabaseConfigured ? 'saved' : 'preview',
        initStatus: nextInitState(state.initStatus, 'boot_success'),
        initError: '',
        initRetrying: false,
      };
      emit();
      return;
    }

    if (!authSubscribed) {
      authSubscribed = true;
      supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          state = {
            ...state,
            userId: session?.user?.id || null,
            userEmail: session?.user?.email || null,
            route: { ...state.route, authMode: 'new' },
            authChecked: true,
            initStatus: nextInitState(state.initStatus, 'boot_success'),
            initError: '',
            initRetrying: false,
          };
          pendingHistoryMode = 'replace';
          emit(true);
          return;
        }
        if (event === 'SIGNED_OUT' || !session?.user) {
          if (isInitialBootRunning && event === 'INITIAL_SESSION') return;
          stopLive();
          lastSyncedGroups = {};
          undoSnapshot = null;
          sampleBackupData = null;
          clearSignupDraft();
          state = {
            ...state,
            data: createEmptyData(),
            requests: [],
            myRequests: [],
            draft: null,
            userId: null,
            userEmail: null,
            emailConfirmed: false,
            isAnonymous: false,
            isAdmin: false,
            viewingAsRegularUser: false,
            samplePreviewActive: false,
            consentRecord: null,
            consentGateReason: 'none',
            consentCheckDone: true,
            pendingOtpEmail: '',
            otpSentAt: null,
            notificationOverview: null,
            scoreboard: null,
            syncState: 'saved',
            syncError: '',
            authChecked: true,
            initStatus: nextInitState(state.initStatus, 'boot_success'),
            route:
              event === 'SIGNED_OUT'
                ? { ...initialRoute, flash: 'Signed out safely.' }
                : state.route,
          };
          pendingHistoryMode = 'replace';
          emit(true);
          return;
        }
        if (isInitialBootRunning && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) {
          return;
        }
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          void hydrateSupabaseUser(session.user);
        }
      });
    }

    const { data: sessionData, error } = await supabase.auth.getSession();
    if (error) throw error;
    const user = sessionData?.session?.user;
    if (!user) {
      state = {
        ...state,
        data: state.userId ? state.data : createEmptyData(),
        userId: null,
        userEmail: null,
        authChecked: true,
        consentCheckDone: true,
        syncState: 'saved',
        syncError: '',
        aiAvailable: computeAiAvailable(null),
        initStatus: nextInitState(state.initStatus, 'boot_success'),
        initError: '',
        initRetrying: false,
        // Profile and first-group setup need an account, so a signed-out visitor starts at welcome.
        route: { ...state.route, step: 0 },
      };
      pendingHistoryMode = 'replace';
      emit();
      return;
    }

    await hydrateSupabaseUser(user, { initialBoot: true, markReadyOnComplete: true });
  } catch (err) {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    state = {
      ...state,
      syncState: online ? 'error' : 'offline',
      syncError: 'Could not reach the server right now.',
      initStatus: nextInitState(state.initStatus, 'boot_error'),
      initError: formatInitErrorMessage(err, online),
      initRetrying: false,
    };
    emit();
  } finally {
    isInitialBootRunning = false;
  }
}

export async function bootStore() {
  listenerRefs += 1;

  if (!hashSubscribed && typeof window !== 'undefined') {
    hashSubscribed = true;
    window.addEventListener('hashchange', readJoinHash);
    readJoinHash();
  }

  if (!historySubscribed && typeof window !== 'undefined') {
    historySubscribed = true;
    const fromUrl = pathToNav(window.location.pathname);
    if (fromUrl && !state.route.joinCode) {
      state = {
        ...state,
        route: applyNavSnapshot(state.route, fromUrl, effectiveIsAdmin()),
      };
    }
    const initialSnap = snapshotNav(state.route);
    lastHistoryKey = navKey(initialSnap);
    lastHistoryUrl = currentUrlForSnap(initialSnap);
    try {
      window.history.replaceState(
        {
          ...(window.history.state || {}),
          [HISTORY_STATE_KEY]: initialSnap,
          [SCROLL_STATE_KEY]: window.scrollY || 0,
        },
        '',
        lastHistoryUrl
      );
    } catch {
      // ignore restricted history API environments
    }
    window.addEventListener('popstate', handlePopState);
  }

  if (state.initStatus === 'ready') return;
  if (activeBootPromise) return activeBootPromise;

  state = {
    ...state,
    initStatus: nextInitState(state.initStatus, 'boot_start'),
    initError: '',
  };
  emit();

  activeBootPromise = runInitialBoot(false).finally(() => {
    activeBootPromise = null;
  });
  return activeBootPromise;
}

export async function retryAppInitialization(): Promise<void> {
  if (state.initStatus === 'ready') return;
  activeBootPromise = null;
  state = {
    ...state,
    initStatus: nextInitState(state.initStatus, 'retry'),
    initError: '',
    initRetrying: true,
  };
  emit();

  activeBootPromise = runInitialBoot(true).finally(() => {
    activeBootPromise = null;
  });
  await activeBootPromise;
}

export async function signInWithEmail(
  email: string,
  password: string,
  captchaToken?: string
): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) return 'Enter a valid email address.';
  if (!password || password.length < 6) return 'Enter your password.';
  if (!supabase) await loadRuntimeSupabaseConfig();
  if (!supabase) return 'Live accounts require Supabase environment variables.';
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
      options: { captchaToken },
    });
    if (error || !data.user) return mapAuthError(error);
    state = { ...state, route: { ...state.route, authMode: null } };
    pendingHistoryMode = 'replace';
    await hydrateSupabaseUser(data.user);
    return '';
  } catch (err) {
    return mapAuthError(err);
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  fullName: string,
  phoneRaw = '',
  whatsappConsent = false,
  legalAccepted = false,
  captchaToken?: string
): Promise<{ error: string; message?: string; needsOtp?: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = sanitizeText(fullName, 80);
  const consentCheck = validateSignupConsent(legalAccepted);
  if (!consentCheck.ok) return { error: consentCheck.error };
  if (!cleanName) return { error: 'Enter your full name to continue.' };
  if (!isValidEmail(cleanEmail)) return { error: 'Enter a valid email address.' };
  const phoneCheck = requirePhone(phoneRaw);
  if (phoneCheck.error) return { error: phoneCheck.error };
  if (!password || password.length < 8) return { error: 'Use a password of at least 8 characters.' };
  if (!supabase) await loadRuntimeSupabaseConfig();
  if (!supabase) return { error: 'Live accounts require Supabase environment variables.' };
  try {
    const acceptedIso = new Date().toISOString();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        captchaToken,
        data: {
          name: cleanName,
          full_name: cleanName,
          phone_e164: phoneCheck.e164,
          whatsapp_consent: Boolean(whatsappConsent && phoneCheck.e164),
          terms_version: TERMS_VERSION,
          privacy_version: PRIVACY_VERSION,
          age_confirmed: true,
          consent_accepted_at: acceptedIso,
          consent_source: 'signup',
        },
      },
    });
    if (error) return { error: mapAuthError(error) };

    // Supabase returns an empty identities array for duplicate emails when enumeration protection is enabled.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return { error: 'An account with this email already exists. Try signing in instead.' };
    }

    clearSignupDraft();

    if (data.session?.user) {
      // Auto-confirmed environment (email verification disabled in project settings).
      updateProfile({
        name: cleanName,
        phone: phoneCheck.e164,
        agreed: {
          version: TERMS_DATE,
          at: Date.now(),
          termsVersion: TERMS_VERSION,
          privacyVersion: PRIVACY_VERSION,
        },
      });
      state = {
        ...state,
        pendingOtpEmail: '',
        otpSentAt: null,
        route: { ...state.route, authMode: null, step: 1 },
      };
      pendingHistoryMode = 'replace';
      await hydrateSupabaseUser(data.session.user);
      void acceptLatestLegalConsent('signup');
      void triggerWelcomeNotifications();
      return { error: '', needsOtp: false };
    }

    state = {
      ...state,
      pendingOtpEmail: cleanEmail,
      otpSentAt: Date.now(),
      route: { ...state.route, authMode: 'verify_otp' },
    };
    emit(true);
    return {
      error: '',
      needsOtp: true,
      message: 'We sent a 6-digit verification code to your email.',
    };
  } catch (err) {
    return { error: mapAuthError(err) };
  }
}

export async function verifyEmailOtp(
  email: string,
  rawToken: string
): Promise<{ error: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const code = rawToken.trim();
  if (!isValidEmail(cleanEmail)) return { error: 'Enter a valid email address.' };
  const otpErr = validateOtpCode(code);
  if (otpErr) return { error: otpErr };
  if (!supabase) await loadRuntimeSupabaseConfig();
  if (!supabase) return { error: 'Live accounts require Supabase environment variables.' };

  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: code,
      type: 'signup',
    });
    if (error || !data.user) return { error: mapAuthError(error) };

    const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
    const metaName = sanitizeText(String(meta.full_name || meta.name || ''), 80);
    const metaPhone = sanitizeText(String(meta.phone_e164 || ''), 24);
    state = {
      ...state,
      pendingOtpEmail: '',
      otpSentAt: null,
      route: { ...state.route, authMode: null, step: 1 },
    };
    pendingHistoryMode = 'replace';
    await hydrateSupabaseUser(data.user);
    updateProfile({
      ...(metaName ? { name: metaName } : {}),
      ...(metaPhone ? { phone: metaPhone } : {}),
      agreed: {
        version: TERMS_DATE,
        at: Date.now(),
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      },
    });
    void acceptLatestLegalConsent('signup');
    // Non-blocking welcome email (+ optional WhatsApp if opted in & configured)
    void triggerWelcomeNotifications();
    noteAccountEvent('Your email address is verified. Welcome to Evenly.');
    setFlash('Email verified! Welcome to Evenly.');
    return { error: '' };
  } catch (err) {
    return { error: mapAuthError(err) };
  }
}

export async function resendEmailOtp(
  email: string,
  captchaToken?: string
): Promise<{ error: string; message?: string; sentAt?: number }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) return { error: 'Enter a valid email address.' };
  if (!canResendOtp(state.otpSentAt, Date.now(), OTP_RESEND_COOLDOWN_SEC)) {
    const wait = getResendRemainingSec(state.otpSentAt, Date.now(), OTP_RESEND_COOLDOWN_SEC);
    return { error: `Please wait ${wait}s before requesting a new code.` };
  }
  if (!supabase) await loadRuntimeSupabaseConfig();
  if (!supabase) return { error: 'Live accounts require Supabase environment variables.' };

  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: { captchaToken },
    });
    if (error) return { error: mapAuthError(error) };
    const sentAt = Date.now();
    state = { ...state, pendingOtpEmail: cleanEmail, otpSentAt: sentAt };
    emit();
    return { error: '', message: 'A new 6-digit code has been sent to your email.', sentAt };
  } catch (err) {
    return { error: mapAuthError(err) };
  }
}

export async function sendPasswordReset(
  email: string,
  captchaToken?: string
): Promise<{ error: string; message?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) return { error: 'Enter a valid email address.' };
  if (!supabase) await loadRuntimeSupabaseConfig();
  if (!supabase) return { error: 'Live accounts require Supabase environment variables.' };
  try {
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo,
      captchaToken,
    });
    if (error) return { error: mapAuthError(error) };
    return { error: '', message: 'If an account exists for that email, a reset link is on its way.' };
  } catch (err) {
    return { error: mapAuthError(err) };
  }
}

export async function updateAccountPassword(password: string): Promise<string> {
  if (!password || password.length < 8) return 'Use a password of at least 8 characters.';
  if (!supabase) return 'Live accounts require Supabase environment variables.';
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return mapAuthError(error);
    state = { ...state, route: { ...state.route, authMode: null, flash: 'Password updated.' } };
    noteAccountEvent('Your password was changed. If that was not you, reset it from the sign-in page.');
    pendingHistoryMode = 'replace';
    emit(true);
    return '';
  } catch (err) {
    return mapAuthError(err);
  }
}

/** Ends the session everywhere. If the server cannot be reached, it is still removed from this device. */
async function endSession() {
  const done = await supabase?.auth.signOut().catch((error: unknown) => ({ error }));
  if (done?.error) await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
  // The next person on this device must not see the last one's phone number and choices.
  localStorage.removeItem(NOTIF_PREFS_KEY);
  localStorage.removeItem(INVITED_KEY);
  state = { ...state, notificationPrefs: loadLocalNotifPrefs() };
}

export async function signOutAccount() {
  await endSession();
  stopLive();
  lastSyncedGroups = {};
  undoSnapshot = null;
  sampleBackupData = null;
  clearSignupDraft();
  state = {
    ...state,
    data: createEmptyData(),
    requests: [],
    myRequests: [],
    draft: null,
    userId: null,
    userEmail: null,
    emailConfirmed: false,
    isAnonymous: false,
    isAdmin: false,
    viewingAsRegularUser: false,
    samplePreviewActive: false,
    consentRecord: null,
    consentGateReason: 'none',
    consentCheckDone: true,
    pendingOtpEmail: '',
    otpSentAt: null,
    notificationOverview: null,
    scoreboard: null,
    route: { ...initialRoute, flash: 'Signed out safely.' },
  };
  pendingHistoryMode = 'replace';
  emit(true);
}

export async function lookupInviteCode(rawCode: string): Promise<{ error?: string; name?: string; memberCount?: number; alreadyIn?: boolean }> {
  const code = normalizeCode(rawCode);
  if (code.length < 6) return { error: 'Enter the 8-character invite code your friend shared.' };
  const existing = state.data.groups.find((g) => normalizeCode(g.code) === code);
  if (existing) {
    return { alreadyIn: true, name: existing.name };
  }
  if (!supabase || !state.userId) {
    return { error: 'Connect Supabase and sign in to join a friend’s shared group.' };
  }
  try {
    const { data, error } = await supabase.rpc('find_group', { p_code: code });
    if (error) return { error: 'Could not check that invite code right now.' };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { error: 'That invite code is invalid, paused, or expired.' };
    return { name: row.group_name, memberCount: row.member_count };
  } catch {
    return { error: 'Could not check that invite code right now.' };
  }
}

export async function requestToJoinGroup(rawCode: string, note = ''): Promise<string> {
  const code = normalizeCode(rawCode);
  if (!supabase || !state.userId) {
    return 'Connect Supabase and sign in to request to join a group.';
  }
  try {
    const { error } = await supabase.rpc('request_join_group', {
      p_code: code,
      p_name: sanitizeText(state.data.profile.name, 80) || 'Friend',
      p_note: sanitizeText(note, 200),
    });
    if (error) {
      const m = String(error.message || '').toLowerCase();
      if (m.includes('already')) return 'You are already in this group.';
      if (m.includes('expired') || m.includes('invalid')) return 'That invite code is invalid or expired.';
      return 'Could not send the join request right now.';
    }
    setFlash('Join request sent to the group owner.');
    void refreshLive();
    return '';
  } catch {
    return 'Could not send the join request right now.';
  }
}

/** memberId: the person already added by name who is now joining, so they are not listed twice. */
export async function answerJoinRequest(reqId: string, accept: boolean, memberId = ''): Promise<string> {
  const req = state.requests.find((r) => r.id === reqId);
  if (!req) return 'Join request not found.';

  if (supabase && state.userId && !state.samplePreviewActive) {
    try {
      const { error } = await supabase.rpc('answer_request', {
        p_req_id: reqId,
        p_accept: accept,
        ...(accept && memberId ? { p_member_id: memberId } : {}),
      });
      if (error) {
        const msg = 'Could not review that join request right now.';
        setFlash(msg);
        return msg;
      }
      if (accept) {
        const { data: row } = await supabase
          .from('groups')
          .select(GROUP_SELECT)
          .eq('id', req.groupId)
          .maybeSingle();
        if (row) {
          const refreshed = fromRow(await withFullHistory(row));
          const myMem = refreshed.members.find((m) => m.uid === state.userId);
          refreshed.me =
            myMem?.id ||
            state.data.groups.find((g) => g.id === req.groupId)?.me ||
            refreshed.members[0]?.id ||
            'me';
          lastSyncedGroups[req.groupId] = clone(refreshed);
          const nextData = clone(state.data);
          const idx = nextData.groups.findIndex((g) => g.id === req.groupId);
          if (idx >= 0) nextData.groups[idx] = refreshed;
          else nextData.groups.unshift(refreshed);
          state = {
            ...state,
            data: nextData,
            requests: state.requests.filter((r) => r.id !== reqId),
          };
          setFlash(`Let ${req.name} into ${req.groupName}.`);
          return '';
        }
      }
    } catch {
      const msg = 'Could not review that join request right now.';
      setFlash(msg);
      return msg;
    }
  }

  state = {
    ...state,
    requests: state.requests.filter((r) => r.id !== reqId),
  };
  setFlash(accept ? `Let ${req.name} into ${req.groupName}.` : `Declined ${req.name}’s request.`);
  return '';
}

export function openJoinInviteRoute() {
  state = {
    ...state,
    draft: null,
    route: {
      ...state.route,
      tab: 'groups',
      groupId: null,
      sheet: null,
      expenseId: null,
      more: null,
      sub: null,
      doc: null,
      authMode: null,
      step: 0,
    },
  };
  scrollTop();
  emit(true);
}

export function clearJoinInvite() {
  if (typeof window !== 'undefined' && /^#join=/i.test(window.location.hash || '')) {
    try {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${window.location.search}`
      );
    } catch {
      // ignore
    }
  }
  if (state.route.joinCode) {
    state = { ...state, route: { ...state.route, joinCode: null } };
    emit();
  }
}

export async function leaveGroup(groupId: string): Promise<string> {
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  if (!gCheck) return 'Group not found.';
  if (gCheck.owner && (!state.userId || gCheck.owner === state.userId)) {
    return 'Group owners cannot leave. Delete the group instead.';
  }
  if (supabase && state.userId && !state.samplePreviewActive) {
    try {
      const { error } = await supabase.rpc('leave_group', { p_group_id: groupId });
      if (error) {
        const raw = String(error.message || '').toLowerCase();
        if (raw.includes('pending payment confirmations')) {
          return 'Resolve payments waiting for confirmation before leaving this group.';
        }
        return 'Could not leave this group right now.';
      }
    } catch {
      return 'Could not leave this group right now.';
    }
  }
  delete lastSyncedGroups[groupId];
  updateData((d) => {
    d.groups = d.groups.filter((g) => g.id !== groupId);
  });
  navTo('groups');
  setFlash(`Left “${gCheck.name}”.`);
  return '';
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
  const exists = state.data.groups.some((g) => g.id === groupId);
  if (!exists) {
    navTo('groups');
    setFlash('That group is unavailable or you no longer have access.');
    return;
  }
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
  const g = state.data.groups.find((x) => x.id === groupId);
  if (!g || !g.expenses.some((e) => e.id === expenseId)) {
    setFlash('That expense is no longer available.');
    return;
  }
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
  if (!state.data.groups.some((g) => g.id === groupId)) return;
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

export function openMoreSub(sub: 'plus' | 'settings' | 'guide' | 'calc' | 'analytics') {
  if (sub === 'analytics' && !effectiveIsAdmin()) {
    setFlash('Product analytics is restricted to authorized administrators.');
    return;
  }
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
  if (sub === 'analytics' && supabase && state.isAdmin) {
    void fetchScoreboardTotals();
  }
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
  const targetP = pickRemindTarget(remindTargets(state.data.groups, meOf), rGroup, rOther)?.p;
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

export function openAuthMode(mode: RouteState['authMode']) {
  state = { ...state, route: { ...state.route, authMode: mode } };
  scrollTop();
  emit(true);
}

export function setRoute(patch: Partial<RouteState>, opts?: { replace?: boolean }) {
  if (opts?.replace) pendingHistoryMode = 'replace';
  state = { ...state, route: { ...state.route, ...patch } };
  emit();
}

export function togglePreviewAdmin() {
  if (!isAuthorizedAdmin()) return;
  const nextViewingRegular = !state.viewingAsRegularUser;
  state = {
    ...state,
    viewingAsRegularUser: nextViewingRegular,
    route: {
      ...state.route,
      previewAdmin: !nextViewingRegular,
      more: nextViewingRegular && state.route.more === 'analytics' ? null : state.route.more,
    },
  };
  emit(true);
}

export function toggleSamplePreviewMode() {
  if (!canUseSampleDataPreview()) {
    setFlash('Sample preview is available exclusively to the authorized administrator.');
    return;
  }
  if (state.samplePreviewActive) {
    exitSamplePreviewMode();
    return;
  }
  sampleBackupData = clone(state.data);
  const sample = createSampleData();
  undoSnapshot = null;
  state = {
    ...state,
    data: sample,
    draft: null,
    samplePreviewActive: true,
    syncState: 'preview',
    route: { ...initialRoute, flash: 'Previewing with sample data (live data paused).' },
  };
  emit(true);
}

export function exitSamplePreviewMode() {
  if (!state.samplePreviewActive) return;
  const restored = sampleBackupData ? clone(sampleBackupData) : createEmptyData();
  sampleBackupData = null;
  undoSnapshot = null;
  state = {
    ...state,
    data: restored,
    draft: null,
    samplePreviewActive: false,
    syncState: isSupabaseConfigured ? 'saved' : 'preview',
    route: { ...initialRoute, flash: 'Exited sample preview. Back to your live data.' },
  };
  emit(true);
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
  void syncProfileToSupabase();
}

export function markAlertUnread(key: string) {
  updateData((d) => {
    d.profile.read = { ...(d.profile.read || {}) };
    delete d.profile.read[key];
  });
  void syncProfileToSupabase();
}

export function markAlertRead(key: string) {
  updateData((d) => {
    d.profile.read = { ...(d.profile.read || {}), [key]: Date.now() };
  });
  void syncProfileToSupabase();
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
    category: existing?.category || 'other',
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

/** Rebuilds the expense form when its address is opened without a draft in memory (e.g. a refresh). */
export function reopenExpenseFromUrl() {
  const { groupId, expenseId } = state.route;
  pendingHistoryMode = 'replace';
  if (!state.data.groups.length) {
    navTo('groups');
    setFlash('Create or join a group first, then add an expense.');
    return;
  }
  const g = groupId ? state.data.groups.find((x) => x.id === groupId) : state.data.groups[0];
  if (!g) {
    openGroup(groupId || '');
    return;
  }
  if (expenseId && !g.expenses.some((e) => e.id === expenseId && !e.cancelled)) {
    openGroup(g.id);
    setFlash('That expense is no longer available.');
    return;
  }
  openExpenseSheet(g.id, expenseId || undefined);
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
  next.category = state.draft.category;
  next.mode = state.draft.mode;
  state = { ...state, draft: next };
  emit();
}

export function changeDraftMode(mode: SplitMode) {
  if (!state.draft) return;
  const total = parseBillAmount(state.draft.amount).paise;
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
    const each = Math.floor(10000 / activeIds.length) / 100;
    const rem = Math.round((100 - each * activeIds.length) * 100) / 100;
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

/** The form the AI was started from may be closed, or on another group, by the time it answers. */
function sameDraftWaiting(groupId: string): boolean {
  if (!state.draft?.aiBusy) return false;
  if (state.draft.groupId === groupId) return true;
  patchDraft({ aiBusy: false, aiError: 'You changed the group, so nothing was filled in. Please try again.' });
  return false;
}

function applyParsedDraft(
  g: Group,
  parsed: Awaited<ReturnType<typeof parseExpenseWithAi>>['draft'],
  fromText = false
) {
  const cur = state.draft;
  if (!cur) return;
  const nextParts = clone(cur.parts);
  const activeIds = Object.keys(nextParts);
  const findMemberId = (name: string | null) =>
    name ? g.members.find((m) => m.name.toLowerCase() === name.toLowerCase())?.id : undefined;

  const matchedPaidBy = findMemberId(parsed.paidBy);
  if (parsed.participants.length > 0) {
    const allowed = new Set(parsed.participants.map((n) => findMemberId(n)).filter(Boolean) as string[]);
    if (allowed.size > 0) {
      activeIds.forEach((id) => {
        nextParts[id].on = allowed.has(id);
      });
    }
  }

  const typed = cur.aiText.replace(/,/g, '');
  const notes = ['Filled from AI. Please review every amount and person before saving.'];
  if (parsed.amount == null) notes.push('I found no total, so please type the amount.');
  else if (fromText && !typed.includes(String(parsed.amount))) notes.push(`I read the total as ${fmt(Math.round(parsed.amount * 100))}. Is that right?`);
  if (parsed.unknownPeople?.length) notes.push(`${parsed.unknownPeople.join(', ')} ${parsed.unknownPeople.length === 1 ? 'is' : 'are'} not in this group, so not included.`);
  if (parsed.uneven) notes.push('The amounts look different per person. Set them under the split below.');

  const nextItems =
    parsed.items.length > 0
      ? parsed.items.map((it) => ({
          id: uid(),
          name: it.name,
          price: String(it.price),
          who: activeIds.filter((id) => nextParts[id].on),
        }))
      : cur.items;

  patchDraft({
    desc: parsed.desc || cur.desc,
    amount: parsed.amount != null ? String(parsed.amount) : cur.amount,
    paidBy: matchedPaidBy || cur.paidBy,
    date: parsed.date && isValidIsoDate(parsed.date) ? parsed.date : cur.date,
    mode: parsed.items.length > 0 ? 'items' : cur.mode,
    parts: nextParts,
    items: nextItems,
    aiBusy: false,
    aiError: '',
    aiNote: notes.join(' '),
  });
}

export async function runAiParseExpense() {
  const d = state.draft;
  if (!d) return;
  if (!state.aiAvailable) {
    patchDraft({ aiError: 'Sign in with server AI enabled to auto-fill from text.' });
    return;
  }
  const g = state.data.groups.find((x) => x.id === d.groupId);
  if (!g) return;
  const note = d.aiText.trim();
  if (!note) {
    patchDraft({ aiError: 'Type a short note like “Dinner ₹1200 paid by Asha split equally”.' });
    return;
  }
  patchDraft({ aiBusy: true, aiError: '', aiNote: '' });
  try {
    const res = await parseExpenseWithAi(note, g.members.map((m) => m.name), memberOf(g, meOf(g)).name, todayIso());
    if (sameDraftWaiting(g.id)) applyParsedDraft(g, res.draft, true);
  } catch (err) {
    if (!sameDraftWaiting(g.id)) return;
    const message = (err as { message?: string })?.message || 'Could not parse that expense right now.';
    patchDraft({ aiBusy: false, aiError: message });
  }
}

export async function runAiScanBill(file: File) {
  const d = state.draft;
  if (!d) return;
  if (!state.aiAvailable) {
    patchDraft({ aiError: 'Sign in with server AI enabled to scan receipt photos.' });
    return;
  }
  const g = state.data.groups.find((x) => x.id === d.groupId);
  if (!g) return;
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type.toLowerCase())) {
    patchDraft({ aiError: 'Upload a JPEG, PNG, or WebP photo of your receipt.' });
    return;
  }
  if (file.size > 3.5 * 1024 * 1024) {
    patchDraft({ aiError: 'That image is too large. Please pick a photo under 3.5 MB.' });
    return;
  }
  patchDraft({ aiBusy: true, aiError: '', aiNote: '' });
  try {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the selected image.'));
      reader.readAsDataURL(file);
    });
    const res = await scanBillWithAi(base64, file.type.toLowerCase(), g.members.map((m) => m.name));
    if (sameDraftWaiting(g.id)) applyParsedDraft(g, res.draft);
  } catch (err) {
    if (!sameDraftWaiting(g.id)) return;
    const message = (err as { message?: string })?.message || 'Could not scan that bill right now.';
    patchDraft({ aiBusy: false, aiError: message });
  }
}

export function saveExpenseDraft(): boolean {
  const d = state.draft;
  if (!d) return false;

  // Prevent accidental double-click duplicate submissions
  const now = Date.now();
  if (now - lastExpenseSubmitAt < 700) return false;

  const g = state.data.groups.find((x) => x.id === d.groupId);
  if (!g) return false;

  const { paise: total, error: amountError } = parseBillAmount(d.amount);
  if (amountError) {
    patchDraft({ error: amountError, bad: 'amount', tries: d.tries + 1 });
    return false;
  }
  const cleanDesc = sanitizeText(d.desc, 140);
  if (!cleanDesc) {
    patchDraft({ error: 'Add a short description (like Dinner or Rent).', bad: 'desc', tries: d.tries + 1 });
    return false;
  }
  const memberIds = new Set(g.members.map((m) => m.id));
  if (!memberIds.has(d.paidBy)) {
    patchDraft({ error: 'Pick a valid person who paid this bill.', bad: 'paidBy', tries: d.tries + 1 });
    return false;
  }
  const safeDate = isValidIsoDate(d.date) ? d.date : todayIso();
  if (!isValidIsoDate(d.date)) {
    patchDraft({ error: 'Enter a valid date for this expense.', bad: 'date', tries: d.tries + 1 });
    return false;
  }

  let computed: { shares?: Record<string, number>; error?: string };
  if (d.mode === 'items') {
    const sanitizedItems = d.items.map((it) => ({
      ...it,
      name: sanitizeText(it.name, 80),
      who: it.who.filter((id) => memberIds.has(id)),
    }));
    computed = itemShares(total, sanitizedItems);
  } else {
    const list = Object.keys(d.parts)
      .filter((id) => memberIds.has(id))
      .map((id) => ({ id, on: d.parts[id].on, val: d.parts[id].val }));
    computed = computeShares(total, d.mode, list);
  }
  if (computed.error || !computed.shares) {
    patchDraft({ error: computed.error || 'Check the split.', bad: 'shares', tries: d.tries + 1 });
    return false;
  }

  // Reconcile invariant: sum of shares must strictly equal total paise
  const shareSum = Object.values(computed.shares).reduce((a, b) => a + b, 0);
  if (shareSum !== total) {
    patchDraft({ error: 'The split does not match the bill total. Please review.', bad: 'shares', tries: d.tries + 1 });
    return false;
  }

  // Duplicate check for new expenses
  if (!d.id && !d.dupOk) {
    const dup = g.expenses.some(
      (e) =>
        !e.cancelled &&
        e.amount === total &&
        e.date === safeDate &&
        e.desc.trim().toLowerCase() === cleanDesc.toLowerCase()
    );
    if (dup) {
      patchDraft({ dupOk: true, bad: '', error: 'This looks identical to another expense on the same day. Press Save again to add it anyway.' });
      return false;
    }
  }

  lastExpenseSubmitAt = now;
  const me = meOf(g);
  const weights: Record<string, number> | null =
    d.mode === 'shares'
      ? Object.fromEntries(
          Object.keys(d.parts)
            .filter((id) => memberIds.has(id) && d.parts[id].on)
            .map((id) => [id, Math.max(0, Number(d.parts[id].val) || 0)])
        )
      : null;
  const pcts: Record<string, number> | null =
    d.mode === 'percent'
      ? Object.fromEntries(
          Object.keys(d.parts)
            .filter((id) => memberIds.has(id) && d.parts[id].on)
            .map((id) => [id, Math.max(0, Number(d.parts[id].val) || 0)])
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
          exp.desc = cleanDesc;
          exp.amount = total;
          exp.paidBy = d.paidBy;
          exp.date = safeDate;
          exp.category = d.category;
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
          desc: cleanDesc,
          amount: total,
          paidBy: d.paidBy,
          by: me,
          mode: d.mode,
          shares: computed.shares!,
          weights,
          pcts,
          at: now,
          date: safeDate,
          category: d.category,
          history: [{ at: now, by: me, what: 'added' }],
        });
      }
    },
    { undoMsg: d.id ? `Updated “${cleanDesc}”.` : `Added “${cleanDesc}” (${fmt(total)}).`, touchedGroupId: g.id }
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
      if (!g || !e || e.cancelled) return;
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
      if (!g || !e || e.cancelled) return;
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
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    setFlash('Enter a valid amount above zero.');
    return;
  }
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  if (!gCheck) return;
  const me = meOf(gCheck);
  if (me === otherId || !gCheck.members.some((m) => m.id === otherId)) {
    setFlash('Choose a valid group member to settle with.');
    return;
  }
  const now = Date.now();
  const dedupKey = `pay:${groupId}:${me}:${otherId}:${amountPaise}`;
  if (dedupKey === lastSettlementSubmitKey && now - lastSettlementSubmitAt < 2000) return;

  const limitErr = paymentLimitMessage(gCheck, me, otherId, amountPaise);
  if (limitErr) {
    setFlash(limitErr);
    return;
  }
  const hasDuplicateClaim = gCheck.settlements.some(
    (s) => s.status === 'claimed' && s.from === me && s.to === otherId && s.amount === amountPaise
  );
  if (hasDuplicateClaim) {
    setFlash('You already have an identical payment waiting for confirmation.');
    return;
  }

  lastSettlementSubmitKey = dedupKey;
  lastSettlementSubmitAt = now;
  const cleanNote = sanitizeText(note, 240);

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      const s: Settlement = {
        id: uid(),
        from: me,
        to: otherId,
        amount: amountPaise,
        status: 'claimed',
        at: now,
        note: cleanNote,
      };
      g.settlements.push(s);
    },
    { undoMsg: `Marked ${fmt(amountPaise)} as paid. Waiting for confirmation.`, touchedGroupId: groupId }
  );
}

/** Same rule as the database: a payment cannot be more than what is still open and not already waiting. */
export function paymentLimitMessage(g: Group, from: string, to: string, amountPaise: number): string {
  const led = ledger(g);
  const waiting = led.claimed(from, to);
  const open = led.net(from, to) - waiting;
  if (amountPaise <= open) return '';
  if (waiting > 0) return 'A payment for this balance is already waiting for confirmation.';
  return open > 0 ? `Only ${fmt(open)} is still owed. Enter that amount or less.` : 'Nothing is owed here right now.';
}

export function recordReceived(groupId: string, otherId: string, amountPaise: number) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    setFlash('Enter a valid amount above zero.');
    return;
  }
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  if (!gCheck) return;
  const me = meOf(gCheck);
  if (me === otherId || !gCheck.members.some((m) => m.id === otherId)) {
    setFlash('Choose a valid group member.');
    return;
  }
  const limitErr = paymentLimitMessage(gCheck, otherId, me, amountPaise);
  if (limitErr) {
    setFlash(limitErr);
    return;
  }
  const now = Date.now();
  const dedupKey = `recv:${groupId}:${otherId}:${me}:${amountPaise}`;
  if (dedupKey === lastSettlementSubmitKey && now - lastSettlementSubmitAt < 2000) return;
  lastSettlementSubmitKey = dedupKey;
  lastSettlementSubmitAt = now;

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      const ps = pairs(g, me);
      const p = ps.find((x) => x.other === otherId);
      const s: Settlement = {
        id: uid(),
        from: otherId,
        to: me,
        amount: amountPaise,
        status: 'confirmed',
        at: now,
        confirmedAt: now,
        ageDays: p?.days ?? 0,
        within7: p ? p.state !== 'overdue' : true,
      };
      g.settlements.push(s);
    },
    { undoMsg: `Recorded ${fmt(amountPaise)} as received.`, touchedGroupId: groupId }
  );
}

export function confirmSettlement(groupId: string, settlementId: string) {
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  const sCheck = gCheck?.settlements.find((x) => x.id === settlementId);
  if (!gCheck || !sCheck) return;
  const me = meOf(gCheck);
  if (sCheck.to !== me) {
    setFlash('Only the person who is owed can confirm this payment.');
    return;
  }
  if (sCheck.status !== 'claimed') return;

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const s = g?.settlements.find((x) => x.id === settlementId);
      if (!g || !s || s.to !== me || s.status !== 'claimed') return;
      const p = pairs(g, me).find((x) => x.other === s.from);
      s.status = 'confirmed';
      s.confirmedAt = Date.now();
      s.ageDays = p?.days ?? 0;
      s.within7 = p ? p.state !== 'overdue' : true;
    },
    { undoMsg: 'Payment confirmed. Balances are updated.', touchedGroupId: groupId }
  );
}

export function rejectSettlement(groupId: string, settlementId: string, note = '') {
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  const sCheck = gCheck?.settlements.find((x) => x.id === settlementId);
  if (!gCheck || !sCheck) return;
  const me = meOf(gCheck);
  if (sCheck.to !== me) {
    setFlash('Only the person who is owed can turn this down.');
    return;
  }
  if (sCheck.status !== 'claimed') return;
  const cleanNote = sanitizeText(note, 240);

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const s = g?.settlements.find((x) => x.id === settlementId);
      if (!g || !s || s.to !== me || s.status !== 'claimed') return;
      s.status = 'rejected';
      s.rejectedAt = Date.now();
      s.note = cleanNote;
    },
    { undoMsg: 'Payment not confirmed.', touchedGroupId: groupId }
  );
}

export function withdrawSettlement(groupId: string, settlementId: string) {
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  const sCheck = gCheck?.settlements.find((x) => x.id === settlementId);
  if (!gCheck || !sCheck) return;
  const me = meOf(gCheck);
  if (sCheck.from !== me) {
    setFlash('Only the person who marked this as paid can withdraw it.');
    return;
  }
  if (sCheck.status !== 'claimed') return;

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.settlements = g.settlements.filter((s) => !(s.id === settlementId && s.from === me && s.status === 'claimed'));
    },
    { undoMsg: 'Payment mark withdrawn.', touchedGroupId: groupId }
  );
}

export function undoConfirmation(groupId: string, settlementId: string) {
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  const sCheck = gCheck?.settlements.find((x) => x.id === settlementId);
  if (!gCheck || !sCheck) return;
  const me = meOf(gCheck);
  if (sCheck.to !== me || sCheck.status !== 'confirmed') return;
  if (!sCheck.confirmedAt || Date.now() - sCheck.confirmedAt > 3600000) {
    setFlash('Confirmations can only be undone within 1 hour.');
    return;
  }

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const s = g?.settlements.find((x) => x.id === settlementId);
      if (!g || !s || s.to !== me || s.status !== 'confirmed') return;
      const now = Date.now();
      s.status = 'rejected';
      s.undoneAt = now;
      s.rejectedAt = now;
      delete s.confirmedAt;
      delete s.ageDays;
      delete s.within7;
      s.note = 'Confirmed by mistake';
    },
    { undoMsg: 'Confirmation undone.', touchedGroupId: groupId }
  );
}

export function createGroup(name: string, friends: Array<{ name: string; phone?: string }>, pic?: number): Group | null {
  const cleanName = sanitizeText(name, 80);
  if (!cleanName) {
    setFlash('Give your group a name.');
    return null;
  }
  if (isSupabaseConfigured && !state.userId) {
    // Without an account the group would exist only on this screen and never be saved.
    openAuthMode('in');
    setFlash('Sign in first, so your group can be saved.');
    return null;
  }
  const now = Date.now();
  const used = new Set([state.data.profile.avatar.k]);
  const nextAvatar = () => {
    for (let i = 0; i < AVATARS.count; i++) {
      const k = secureRandomInt(AVATARS.count);
      if (!used.has(k)) {
        used.add(k);
        return { k };
      }
    }
    return { k: secureRandomInt(AVATARS.count) };
  };

  const members: Member[] = [
    {
      id: 'me',
      name: sanitizeText(state.data.profile.name, 80) || 'You',
      upi: state.data.profile.upi || '',
      phone: state.data.profile.phone || '',
      avatar: state.data.profile.avatar,
      uid: state.userId || 'me',
      joinedAt: now,
    },
    ...friends
      .map((f) => ({ name: sanitizeText(f.name, 80), phone: sanitizeText(f.phone, 24) }))
      .filter((f) => f.name)
      .slice(0, 30)
      .map((f) => ({
        id: uid(),
        name: f.name,
        upi: '',
        phone: f.phone,
        avatar: nextAvatar(),
      })),
  ];

  const g: Group = {
    id: uid(),
    name: cleanName,
    me: 'me',
    // The server gives the real code. Until then there is none, so that nobody shares one that will not work.
    code: supabase && state.userId ? '' : genCode(),
    invite: true,
    inviteUntil: now + 30 * DAY,
    owner: state.userId || 'me',
    pic,
    createdAt: now,
    updatedAt: now,
    members,
    expenses: [],
    settlements: [],
    reminders: [],
  };

  updateData((d) => {
    d.groups.unshift(g);
  });

  if (supabase && state.userId) {
    void supabase
      .rpc('create_group', {
        p_id: g.id,
        p_name: g.name,
        p_members: g.members.map((m) => ({
          id: m.id,
          name: m.name,
          upi: m.upi,
          phone: m.phone,
          avatar: m.avatar,
        })),
      })
      .then(({ data: serverCode, error }) => {
        if (error) {
          state = {
            ...state,
            syncState: 'error',
            syncError: 'Could not save the new group to the server.',
          };
          updateData((d) => {
            d.groups = d.groups.filter((x) => x.id !== g.id);
          });
          if (state.route.groupId === g.id) navTo('groups');
          setFlash(`“${g.name}” could not be saved. Check your connection and create it again.`);
          return;
        }
        if (typeof serverCode === 'string' && serverCode) {
          updateData((d) => {
            const grp = d.groups.find((x) => x.id === g.id);
            if (grp) grp.code = serverCode;
          });
        }
        const saved = state.data.groups.find((x) => x.id === g.id);
        if (saved) {
          lastSyncedGroups[g.id] = { ...clone(saved), pic: undefined };
          if (saved.pic != null) enqueueGroupSync(saved);
        }
        state = { ...state, syncState: 'saved', syncError: '' };
        emit();
      });
  }

  if (members.length > 1) noteJustMade(g.id);
  setFlash(`Created “${g.name}”.`);
  openGroup(g.id);
  return g;
}

export function renameGroup(groupId: string, name: string) {
  const cleanName = sanitizeText(name, 80);
  if (!cleanName) return;
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (g) g.name = cleanName;
    },
    { touchedGroupId: groupId }
  );
  setFlash('Group renamed.');
}

export function setGroupPicture(groupId: string, k: number) {
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (g) g.pic = k;
    },
    { touchedGroupId: groupId }
  );
}

export function addMember(groupId: string, name: string, phone: string, upi = ''): string {
  const cleanName = sanitizeText(name, 80);
  if (!cleanName) return 'Enter your friend’s name.';
  const phoneCheck = requirePhone(phone, 'their');
  if (phoneCheck.error) return phoneCheck.error;
  const cleanUpi = sanitizeText(upi, 80);
  const err = checkUpi(cleanUpi);
  if (err) return err;
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  if (!gCheck) return 'Group not found.';
  if (gCheck.members.length >= 50) return 'Groups can have up to 50 people.';
  if (gCheck.members.some((m) => !m.inactive && m.name.trim().toLowerCase() === cleanName.toLowerCase())) {
    return `${cleanName} is already in this group. Add a last initial to tell them apart.`;
  }
  const sameNumber = gCheck.members.find((m) => !m.inactive && waPhone(m.phone) === waPhone(phoneCheck.e164));
  if (sameNumber) return `${sameNumber.name} is already in this group with that number.`;

  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      const used = new Set(g.members.map((m) => m.avatar?.k));
      let k = 0;
      while (used.has(k) && k < AVATARS.count) k++;
      g.members.push({
        id: uid(),
        name: cleanName,
        phone: phoneCheck.e164,
        upi: cleanUpi,
        avatar: { k: k % AVATARS.count },
      });
    },
    { touchedGroupId: groupId }
  );
  setFlash(`Added ${cleanName}.`);
  return '';
}

export function updateMember(groupId: string, memberId: string, patch: Partial<Member>): string {
  if (patch.upi !== undefined) {
    const err = checkUpi(patch.upi);
    if (err) return err;
  }
  if (patch.name !== undefined && !sanitizeText(patch.name, 80)) {
    return 'Name cannot be empty.';
  }
  if (patch.phone !== undefined) {
    const check = requirePhone(patch.phone, 'their');
    if (check.error) return check.error;
    patch = { ...patch, phone: check.e164 };
  }
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      const m = g?.members.find((x) => x.id === memberId);
      if (!g || !m) return;
      if (patch.name !== undefined) {
        const cleanName = sanitizeText(patch.name, 80);
        if (cleanName && cleanName !== m.name) {
          g.log = [...(g.log || []), { at: Date.now(), by: meOf(g), what: 'name', m: m.id, was: m.name, became: cleanName }];
          m.name = cleanName;
        }
      }
      if (patch.upi !== undefined) {
        const cleanUpi = sanitizeText(patch.upi, 80);
        if (cleanUpi !== (m.upi || '')) {
          g.log = [...(g.log || []), { at: Date.now(), by: meOf(g), what: 'upi', m: m.id, was: m.upi || '', became: cleanUpi }];
          m.upi = cleanUpi;
          m.upiBy = meOf(g);
        }
      }
      if (patch.phone !== undefined) m.phone = sanitizeText(patch.phone, 24);
      if (patch.avatar !== undefined) m.avatar = patch.avatar;
      if (patch.inactive !== undefined) m.inactive = patch.inactive;
    },
    { touchedGroupId: groupId }
  );
  setFlash('Saved changes.');
  return '';
}

export function removeMember(groupId: string, memberId: string): string {
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  if (!gCheck) return 'Group not found.';
  if (memberId === meOf(gCheck)) {
    const msg = 'You cannot remove yourself from the group here.';
    setFlash(msg);
    return msg;
  }
  const hasExpenses = gCheck.expenses.some(
    (e) => e.paidBy === memberId || Boolean(e.shares[memberId]) || Boolean(e.disputed?.[memberId])
  );
  const hasSettlements = gCheck.settlements.some((s) => s.from === memberId || s.to === memberId);
  if (hasExpenses || hasSettlements) {
    const msg = 'This person is part of existing expenses or payments. Mark them as “Has left the group” instead so balances stay accurate.';
    setFlash(msg);
    return msg;
  }
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.members = g.members.filter((m) => m.id !== memberId);
    },
    { undoMsg: 'Person removed.', touchedGroupId: groupId }
  );
  return '';
}

export function toggleInvite(groupId: string, on: boolean) {
  if (supabase && state.userId) {
    const gCheck = state.data.groups.find((x) => x.id === groupId);
    if (!gCheck) return;
    if (gCheck.owner && gCheck.owner !== state.userId) {
      setFlash('Only the group owner can manage invite links.');
      return;
    }
    void supabase
      .rpc('new_invite', {
        p_group_id: groupId,
        p_enable: on,
        p_rotate: false,
        p_days: 30,
      })
      .then(({ data, error }) => {
        if (error || !data) {
          setFlash('Could not update the invite link right now.');
          return;
        }
        const res = data as { code?: string; invite?: boolean; inviteUntil?: number };
        updateData((d) => {
          const g = d.groups.find((x) => x.id === groupId);
          if (!g) return;
          if (res.code) g.code = res.code;
          g.invite = Boolean(res.invite);
          if (typeof res.inviteUntil === 'number') g.inviteUntil = res.inviteUntil;
        });
        setFlash(on ? 'Invite link is on.' : 'Invite link paused.');
      });
    return;
  }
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
  if (supabase && state.userId) {
    const gCheck = state.data.groups.find((x) => x.id === groupId);
    if (!gCheck) return;
    if (gCheck.owner && gCheck.owner !== state.userId) {
      setFlash('Only the group owner can manage invite links.');
      return;
    }
    void supabase
      .rpc('new_invite', {
        p_group_id: groupId,
        p_enable: true,
        p_rotate: true,
        p_days: 30,
      })
      .then(({ data, error }) => {
        if (error || !data) {
          setFlash('Could not make a new invite code right now.');
          return;
        }
        const res = data as { code?: string; invite?: boolean; inviteUntil?: number };
        updateData((d) => {
          const g = d.groups.find((x) => x.id === groupId);
          if (!g) return;
          if (res.code) g.code = res.code;
          g.invite = true;
          if (typeof res.inviteUntil === 'number') g.inviteUntil = res.inviteUntil;
        });
        setFlash('Made a new invite code.');
      });
    return;
  }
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
  const gCheck = state.data.groups.find((x) => x.id === groupId);
  if (!gCheck) return;
  if (supabase && state.userId && gCheck.owner && gCheck.owner !== state.userId) {
    setFlash('Only the group owner can delete this group.');
    return;
  }
  updateData(
    (d) => {
      d.groups = d.groups.filter((g) => g.id !== groupId);
    },
    { undoMsg: supabase ? undefined : 'Group deleted.' }
  );
  if (supabase && state.userId) {
    void supabase.rpc('delete_group', { p_group_id: groupId }).then(({ error }) => {
      if (error) {
        setFlash('Could not delete this group from the server.');
        void hydrateSupabaseUser({
          id: state.userId!,
          email: state.userEmail,
          is_anonymous: state.isAnonymous,
        });
      } else {
        delete lastSyncedGroups[groupId];
        setFlash('Group deleted.');
      }
    });
  }
  navTo('groups');
}

export function updateProfile(patch: Partial<DataState['profile']>): string {
  if (patch.upi !== undefined) {
    const err = checkUpi(patch.upi);
    if (err) return err;
  }
  const cleanPatch = { ...patch };
  if (cleanPatch.name !== undefined) {
    cleanPatch.name = sanitizeText(cleanPatch.name, 80);
  }
  if (cleanPatch.upi !== undefined) {
    cleanPatch.upi = sanitizeText(cleanPatch.upi, 80);
  }
  if (cleanPatch.phone !== undefined) {
    cleanPatch.phone = sanitizeText(cleanPatch.phone, 24);
  }
  const touchedGroupIds: string[] = [];
  updateData((d) => {
    d.profile = { ...d.profile, ...cleanPatch };
    d.groups.forEach((g) => {
      const me = g.members.find((m) => m.id === meOf(g));
      if (!me) return;
      let changed = false;
      if (cleanPatch.name && cleanPatch.name !== me.name) {
        me.name = cleanPatch.name;
        changed = true;
      }
      if (cleanPatch.upi !== undefined && cleanPatch.upi !== (me.upi || '')) {
        me.upi = cleanPatch.upi;
        changed = true;
      }
      if (cleanPatch.phone !== undefined && cleanPatch.phone !== (me.phone || '')) {
        me.phone = cleanPatch.phone;
        changed = true;
      }
      if (cleanPatch.avatar && cleanPatch.avatar.k !== me.avatar?.k) {
        me.avatar = cleanPatch.avatar;
        changed = true;
      }
      if (changed) {
        g.updatedAt = Date.now();
        touchedGroupIds.push(g.id);
      }
    });
  });
  touchedGroupIds.forEach((gid) => {
    const updatedGroup = state.data.groups.find((x) => x.id === gid);
    if (updatedGroup) enqueueGroupSync(updatedGroup);
  });
  void syncProfileToSupabase();
  setFlash('Profile saved.');
  return '';
}

export function togglePref(type: string, val: boolean) {
  updateData((d) => {
    d.profile.prefs = setPref(d.profile.prefs, type, val);
  });
  void syncProfileToSupabase();
}

export function answerPlus(plan: string) {
  const cleanPlan = sanitizeText(plan, 60);
  if (!cleanPlan) return;
  updateData((d) => {
    d.profile.plusAnswer = cleanPlan;
    d.profile.plusAt = Date.now();
  });
  if (supabase && state.userId) {
    void supabase
      .from('plus_answers')
      .upsert({ user_id: state.userId, choice: cleanPlan, at: Date.now() })
      .then(({ error }) => {
        if (error) setFlash('Could not save your preference to the server right now.');
      });
  }
}

export function setDemoMode(on: boolean) {
  if (!isAuthorizedAdmin() || !effectiveIsAdmin()) return;
  updateData((d) => {
    d.profile.demo = on;
  });
}

export function setActingAs(groupId: string, memberId: string) {
  if (!isAuthorizedAdmin() || !state.samplePreviewActive || !state.data.profile.demo) return;
  updateData((d) => {
    const g = d.groups.find((x) => x.id === groupId);
    if (g && g.members.some((m) => m.id === memberId)) g.me = memberId;
  });
}

export async function acceptLatestLegalConsent(
  source: ConsentSource = 'policy_update'
): Promise<{ ok: boolean; error: string }> {
  if (
    shouldSkipDuplicateConsentWrite({
      inFlight: consentWriteInFlight,
      existing: state.consentRecord,
    })
  ) {
    if (hasCurrentConsent(state.consentRecord)) {
      return { ok: true, error: '' };
    }
    return { ok: false, error: 'Already saving your consent. Please wait a moment.' };
  }

  consentWriteInFlight = true;
  try {
    const nowMs = Date.now();
    const record: ConsentRecord = {
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
      acceptedAt: new Date(nowMs).toISOString(),
      consentStatus: 'accepted',
      ageConfirmed: true,
      source,
    };

    if (supabase && state.userId) {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) {
        return { ok: false, error: 'Please sign in again before accepting the policies.' };
      }

      let storedRemotely = false;
      try {
        const resp = await fetch(apiUrl('/api/consent'), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            termsVersion: TERMS_VERSION,
            privacyVersion: PRIVACY_VERSION,
            ageConfirmed: true,
            source,
          }),
        });
        if (resp.ok) {
          storedRemotely = true;
        } else if (resp.status !== 501) {
          const payload = (await resp.json().catch(() => ({}))) as { message?: string };
          return {
            ok: false,
            error: payload.message || 'Could not save your consent record right now. Please try again.',
          };
        }
      } catch {
        // Fallback to direct Supabase RPC when backend proxy is unreachable
      }

      if (!storedRemotely) {
        const { error: rpcErr } = await supabase.rpc('record_user_consent', {
          p_terms_version: TERMS_VERSION,
          p_privacy_version: PRIVACY_VERSION,
          p_age_confirmed: true,
          p_source: source,
        });
        if (rpcErr) {
          const msg = String(rpcErr.message || '').toLowerCase();
          const code = String((rpcErr as { code?: string }).code || '');
          const tableMissing =
            code === '42883' || code === 'PGRST202' || msg.includes('record_user_consent');
          if (!tableMissing) {
            return {
              ok: false,
              error: 'Could not save your consent record right now. Please try again.',
            };
          }
          // When legal_consent_migration.sql hasn't been executed yet, persist on user metadata + profile doc.
          await supabase.auth
            .updateUser({
              data: {
                terms_version: TERMS_VERSION,
                privacy_version: PRIVACY_VERSION,
                age_confirmed: true,
                consent_accepted_at: record.acceptedAt,
                consent_source: source,
              },
            })
            .catch(() => {});
        }
      }
    }

    updateData((d) => {
      d.profile.agreed = {
        version: TERMS_DATE,
        at: nowMs,
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      };
    });
    if (supabase && state.userId) {
      await syncProfileToSupabase();
    }
    state = {
      ...state,
      consentRecord: record,
      consentGateReason: 'none',
      consentCheckDone: true,
    };
    pendingHistoryMode = 'replace';
    emit(true);
    return { ok: true, error: '' };
  } catch {
    return { ok: false, error: 'Could not save your consent record right now. Please try again.' };
  } finally {
    consentWriteInFlight = false;
  }
}

export function agreeToTerms() {
  void acceptLatestLegalConsent('policy_update');
}

export function resetSampleData() {
  if (!canUseSampleDataPreview()) {
    setFlash('Sample preview is available exclusively to the authorized administrator.');
    return;
  }
  if (!sampleBackupData) {
    sampleBackupData = clone(state.data);
  }
  const sample = createSampleData();
  undoSnapshot = null;
  state = {
    ...state,
    data: sample,
    draft: null,
    samplePreviewActive: true,
    syncState: 'preview',
    route: { ...initialRoute, flash: 'Sample data loaded for preview (live data paused).' },
  };
  emit(true);
}

export interface DeleteAccountResult {
  ok: boolean;
  profileErased: boolean;
  authDeleted: boolean;
  message: string;
  supportEmail?: string;
}

export async function deleteMyAccount(): Promise<DeleteAccountResult> {
  if (supabase && state.userId) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) {
        return {
          ok: false,
          profileErased: false,
          authDeleted: false,
          message: 'Please sign in again before deleting your account.',
        };
      }
      const resp = await fetch(apiUrl('/api/account/delete'), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ confirmed: true }),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        profileErased?: boolean;
        authDeleted?: boolean;
        message?: string;
        supportEmail?: string;
      };
      if (!resp.ok || !payload.ok) {
        return {
          ok: false,
          profileErased: Boolean(payload.profileErased),
          authDeleted: false,
          supportEmail: payload.supportEmail || SUPPORT_EMAIL,
          message:
            payload.message ||
            `Could not complete automatic deletion right now. Please contact ${SUPPORT_EMAIL}.`,
        };
      }
      await endSession();
  stopLive();
      lastSyncedGroups = {};
      undoSnapshot = null;
      sampleBackupData = null;
      clearSignupDraft();
      state = {
        ...state,
        data: createEmptyData(),
        draft: null,
        requests: [],
        userId: null,
        userEmail: null,
        emailConfirmed: false,
        isAdmin: false,
        viewingAsRegularUser: false,
        samplePreviewActive: false,
        consentRecord: null,
        consentGateReason: 'none',
        consentCheckDone: true,
        pendingOtpEmail: '',
        otpSentAt: null,
        notificationOverview: null,
        scoreboard: null,
        route: {
          ...initialRoute,
          step: 0,
          flash:
            payload.message ||
            (payload.authDeleted
              ? 'Your Evenly account was deleted and you were signed out.'
              : `Your profile data was erased and anonymised. Email ${SUPPORT_EMAIL} to complete login removal.`),
        },
      };
      pendingHistoryMode = 'replace';
      emit(true);
      return {
        ok: true,
        profileErased: true,
        authDeleted: Boolean(payload.authDeleted),
        supportEmail: payload.supportEmail || SUPPORT_EMAIL,
        message: payload.message || 'Account removal processed.',
      };
    } catch {
      return {
        ok: false,
        profileErased: false,
        authDeleted: false,
        supportEmail: SUPPORT_EMAIL,
        message: `Could not reach the server to delete your account. Email ${SUPPORT_EMAIL} for assistance.`,
      };
    }
  }

  // Local browser preview mode (no Supabase account attached)
  await eraseAllData();
  return {
    ok: true,
    profileErased: true,
    authDeleted: true,
    message: 'Your local Evenly data was removed from this browser.',
  };
}

export async function eraseAllData() {
  if (supabase && state.userId) {
    try {
      const { error } = await supabase.rpc('erase_me');
      if (error) throw error;
      await endSession();
  stopLive();
    } catch {
      setFlash('Could not erase account data from the server right now.');
      return;
    }
  }
  lastSyncedGroups = {};
  undoSnapshot = null;
  sampleBackupData = null;
  clearSignupDraft();
  const fresh = createEmptyData();
  if (!isSupabaseConfigured) {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  state = {
    ...state,
    data: fresh,
    draft: null,
    requests: [],
    userId: null,
    userEmail: null,
    emailConfirmed: false,
    isAdmin: false,
    viewingAsRegularUser: false,
    samplePreviewActive: false,
    consentRecord: null,
    consentGateReason: 'none',
    consentCheckDone: true,
    pendingOtpEmail: '',
    otpSentAt: null,
    notificationOverview: null,
    scoreboard: null,
    route: {
      ...initialRoute,
      step: 0,
      flash: supabase ? 'Your account data was erased and you were signed out.' : 'Your data was erased from this browser.',
    },
  };
  pendingHistoryMode = 'replace';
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

/**
 * Fetches the groups again before the assistant speaks, so a payment confirmed on another phone counts.
 * Never replaces anything that is still being saved. Returns false when the check failed.
 */
async function refreshGroups(): Promise<boolean> {
  const uidNow = state.userId;
  const groupsNow = state.data.groups;
  if (!supabase || !uidNow || state.samplePreviewActive) return true;
  if (!canReplaceGroups()) return true;
  try {
    const groups = await fetchGroups(uidNow);
    if (!groups) return false;
    // Something changed here, or someone signed out, while we were waiting.
    if (state.userId === uidNow && state.data.groups === groupsNow && applyGroups(groups)) emit();
    return true;
  } catch {
    return false;
  }
}

async function fetchGroups(userId: string): Promise<Group[] | null> {
  const { data, error } = await supabase!.from('groups').select(GROUP_SELECT).abortSignal(AbortSignal.timeout(6000));
  if (error || !Array.isArray(data)) return null;
  const groups = (await Promise.all(data.map(withFullHistory))).map(fromRow);
  groups.forEach((g) => {
    g.me = g.members.find((m) => m.uid === userId)?.id || g.members[0]?.id || 'me';
  });
  return groups;
}

/** False while something here still has to be saved: it must not be overwritten. */
function canReplaceGroups(): boolean {
  return state.syncState === 'saved' && state.data.groups.every((g) => lastSyncedGroups[g.id]);
}

function applyGroups(groups: Group[]): boolean {
  if (!canReplaceGroups()) return false;
  lastSyncedGroups = Object.fromEntries(groups.map((g) => [g.id, clone(g)]));
  state = { ...state, data: { ...state.data, groups } };
  return true;
}

// After the AI service says its limit is reached, it is left alone for a minute.
let aiRestUntil = 0;
function noteAiFailure(err: unknown) {
  if ((err as { code?: string })?.code === 'ai_quota') aiRestUntil = Date.now() + 60_000;
}

export async function generateReminder() {
  if (state.route.remindBusy) return;
  const uidNow = state.userId;
  const chosen = pickRemindTarget(remindTargets(state.data.groups, meOf), state.route.remindGroup, state.route.remindOther);
  if (!chosen) return;
  const remindGroup = chosen.g.id;
  const remindOther = chosen.p.other;
  const { remindTone } = state.route;
  const limitErr = remindLimitMessage(chosen.g, remindOther);
  if (limitErr) {
    setRoute({ remindError: limitErr });
    return;
  }

  setRoute({ remindGroup, remindOther, remindBusy: true, remindError: '' });
  // The person may pick someone else, change the tone or sign out while this is being written.
  const stillWanted = () => {
    if (state.userId !== uidNow || !state.route.remindBusy) return false;
    const r = state.route;
    if (r.remindGroup === remindGroup && r.remindOther === remindOther && r.remindTone === remindTone) return true;
    setRoute({ remindBusy: false });
    return false;
  };

  await refreshGroups();
  if (!stillWanted()) return;
  const now = remindTargets(state.data.groups, meOf).find((t) => t.g.id === remindGroup && t.p.other === remindOther);
  if (!now) {
    setRoute({ remindBusy: false, remindDraft: '', remindError: `${chosen.p.name} has nothing open to remind about any more.` });
    return;
  }
  const { g, p } = now;
  const due = amountToAsk(p);
  const myUpi = state.data.profile.upi || '';
  let problem = '';
  if (state.aiAvailable) {
    try {
      if (Date.now() < aiRestUntil) throw { code: 'ai_quota' };
      const res = await generateAiReminder({
        group: g.name,
        to: p.name,
        from: state.data.profile.name || 'Me',
        amount: fmt(due),
        days: p.days,
        state: p.state,
        tone: remindTone,
      });
      if (!stillWanted()) return;
      if (checkAiReminder(res.text, { name: p.name, paise: due, days: p.days, group: g.name })) {
        setRoute({
          remindDraft: `${res.text}${reminderPayLine(myUpi)}`,
          remindAi: true,
          remindBusy: false,
          remindEdit: false,
          remindError: '',
        });
        return;
      }
      // An unusable AI text needs no error: the template says the right thing.
    } catch (err) {
      if (!stillWanted()) return;
      noteAiFailure(err);
      problem = aiProblemNote(err).split('. ')[0].replace(/, so this comes straight from your records\.?$/, '').replace(/\.$/, '');
    }
  }

  setRoute({
    remindDraft: buildReminderFallback(g, p, remindTone, state.data.profile.name || 'Me', myUpi),
    remindAi: false,
    remindBusy: false,
    remindEdit: false,
    remindError: problem ? `${problem}. Here is Evenly’s own template.` : '',
  });
}

export function logReminder(groupId: string, toId: string, tone: ToneKey, via: string) {
  const current = state.data.groups.find((x) => x.id === groupId);
  // Copying and then opening WhatsApp is one reminder, not two.
  if (!current || remindLimitMessage(current, toId)) return;
  updateData(
    (d) => {
      const g = d.groups.find((x) => x.id === groupId);
      if (!g) return;
      g.reminders = g.reminders || [];
      g.reminders.push({ id: uid(), to: toId, tone, via, at: Date.now() });
    },
    { touchedGroupId: groupId }
  );
  setFlash(
    via === 'wa'
      ? 'Opened WhatsApp with your reminder. Remember to press send there.'
      : via === 'in_app'
        ? 'Reminder sent in Evenly.'
        : 'Reminder copied.'
  );
}

const CHAT_KEEP = 40;
let chatTopic: ChatTopic | null = null;

export async function sendChatQuestion(question: string) {
  const q = sanitizeText(question, 500);
  if (!q || state.route.chatBusy) return;
  const before = state.route.chat;
  if (!before.length) chatTopic = null;
  const history = [...before, { role: 'me' as const, text: q }].slice(-CHAT_KEEP);
  setRoute({ chat: history, chatInput: '', chatBusy: true });

  // Signing out or switching to sample data replaces the chat, and a late answer must not follow it there.
  const reply = (text: string) => {
    if (state.route.chat !== history) return;
    setRoute({ chat: [...history, { role: 'bot' as const, text }], chatBusy: false });
  };

  const fresh = await refreshGroups();
  if (state.route.chat !== history) return;
  const groups = state.data.groups;
  const stale = fresh ? '' : '\n\nI could not check for newer changes just now.';
  if (supabase && state.userId && signUp?.id !== state.userId) {
    const { data } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
    const at = Date.parse(data.user?.created_at || '');
    if (data.user && at) signUp = { id: data.user.id, at };
    if (state.route.chat !== history) return;
  }
  const local = answerLocally(q, groups, meOf, chatTopic, Date.now(), {
    name: state.data.profile.name,
    email: state.userEmail,
    joinedAt: state.userId ? signUp?.id === state.userId ? signUp.at : null : state.data.profile.createdAt,
  });
  const focus = focusGroup(q, groups, chatTopic);
  chatTopic = local.topic || (focus && chatTopic ? { ...chatTopic, groupId: focus.id } : chatTopic);
  const exact = local.sure || local.cannot ? local.text : `I can’t work that one out exactly, but here is where you stand.\n${local.text}`;
  if (local.sure || !state.aiAvailable) {
    reply(exact + stale);
    return;
  }

  try {
    if (Date.now() < aiRestUntil) throw { code: 'ai_quota' };
    const res = await askAi(q, buildAiFacts(groups, meOf, focus), before.slice(-6));
    const text = clip(res.text.replace(/\*\*/g, ''));
    if (!checkAiAnswer(text, groups, meOf, focus).ok) throw { code: 'mismatch' };
    countUsage('ai_answer');
    reply(text + stale);
  } catch (err) {
    noteAiFailure(err);
    countUsage('ai_failed');
    const wrong = (err as { code?: string })?.code === 'mismatch';
    reply(local.cannot && wrong ? local.text : `${aiProblemNote(err)}\n${local.text}${stale}`);
  }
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
