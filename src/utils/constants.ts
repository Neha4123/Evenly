import { TEST_MODE } from './testing';
import type { NavTab, PairStatus, ToneKey } from '../types/evenly';

export const TONES: Record<ToneKey, string> = {
  friendly: 'Friendly',
  casual: 'Casual',
  firm: 'Polite and firm',
};

export const PREF_LABELS: Record<string, string> = {
  expense: 'Expenses',
  confirm: TEST_MODE ? 'Simulated settlements' : 'Payments',
  reminder: 'Still to pay',
  deadline: '7-day reminders',
  invite: 'Friends joining',
  security: 'Account and security',
  people: TEST_MODE ? 'Name changes' : 'Name and UPI ID changes',
};

export const PREF_GROUPS: Record<string, string[]> = {
  deadline: ['deadline', 'overdue'],
};

export const PREF_FIXED: string[] = ['people', 'security'];

export const STATUS_META: Record<PairStatus, [string, string]> = {
  pending: ['Pending', 'plain'],
  awaiting: ['Awaiting confirmation', 'soon'],
  partial: ['Partially paid', 'part'],
  settled: ['Settled', 'done'],
};

export const PLANS: Record<string, [string, string, string]> = {
  monthly: ['Monthly', '₹99/month', 'Proposed monthly pricing'],
  yearly: ['Yearly', '₹799/year', 'Save 33% vs monthly'],
};

export const NAV_ITEMS: Array<[NavTab, string, string]> = [
  ['home', 'Home', 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'],
  [
    'groups',
    'Groups',
    'M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm8.5 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20v-1.5C2 15.5 5 14 8 14s6 1.5 6 4.5V20zm14 0v-1.5c0-1.3-.4-2.4-1.1-3.3 3.2-.4 7.1.8 7.1 3.6V20z',
  ],
  ['add', 'Add', 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z'],
  [
    'settle',
    'Settle',
    'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.4-5.4 1.4 1.4z',
  ],
  ['more', 'Profile', 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm-8 9v-1.5c0-3.3 3.6-5 8-5s8 1.7 8 5V21z'],
];

export const SPARK_PATH = 'M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z';
export const BELL_PATH =
  'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5a6 6 0 0 0-5-5.9V4a1 1 0 0 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1l-2-2z';

export const SPLIT_COLORS = ['#176B50', '#C9E4D6', '#6A52B8', '#E0B354', '#33486B', '#E9A995'];

export const TERMS_DATE = '2026-12-30';

export const LEGAL_CONFIG = {
  name: 'Neha R',
  about: 'an independent project operator and software developer',
  email: 'neha.r.connect@gmail.com',
  law: 'India',
  minAge: '18',
  termsVersion: 'v1.0',
  privacyVersion: 'v1.0',
  lastUpdated: '30 December 2026',
};

export const IS_MOBILE =
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');

export const ANIMATED_LIST_VARS = {
  '--al-frame': 'transparent',
  '--al-frame-shadow': 'none',
  '--al-frame-edge': 'transparent',
  '--al-frame-highlight': 'transparent',
  '--al-tile': 'var(--surface)',
  '--al-tile-shadow': 'var(--shadow)',
  '--al-tile-edge': 'var(--line)',
  '--al-tile-highlight': 'transparent',
  '--al-well': 'var(--tint)',
  '--al-ink': 'var(--ink)',
  '--al-muted': 'var(--muted)',
  '--al-ring': 'var(--accent)',
  '--al-ring-fill': 'transparent',
  '--al-hover': 'none',
  '--al-active': 'none',
  '--al-press': 'brightness(.97)',
} as Record<string, string>;
