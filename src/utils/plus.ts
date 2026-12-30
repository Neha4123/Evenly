export type PlusPlan = 'monthly' | 'yearly';
export type PlusEventType = 'page_visit' | 'plan_select_monthly' | 'plan_select_yearly';

export interface PlusPlanMeta {
  id: PlusPlan;
  label: string;
  priceRs: number;
  priceDisplay: string;
  cadence: string;
  sublabel: string;
  savingsPct: number | null;
}

export const PLUS_PLANS: Record<PlusPlan, PlusPlanMeta> = {
  monthly: {
    id: 'monthly',
    label: 'Monthly',
    priceRs: 99,
    priceDisplay: '₹99',
    cadence: '/month',
    sublabel: 'Proposed monthly pricing',
    savingsPct: null,
  },
  yearly: {
    id: 'yearly',
    label: 'Yearly',
    priceRs: 799,
    priceDisplay: '₹799',
    cadence: '/year',
    sublabel: 'About ₹67/month billed yearly',
    savingsPct: Math.round((1 - 799 / (99 * 12)) * 100), // 33%
  },
};

export const FREE_FEATURES: string[] = [
  'Unlimited groups',
  'Unlimited expense splitting',
  'Settlement tracking',
  'Basic reminders',
  'Limited AI assistance',
];

export const PLUS_FEATURES: string[] = [
  'Advanced AI expense assistant',
  'Smart spending insights',
  'Receipt scanning',
  'Custom reminders',
  'Expense history export',
  'Premium group analytics',
];

export const PLUS_EVENT_TYPES: readonly PlusEventType[] = [
  'page_visit',
  'plan_select_monthly',
  'plan_select_yearly',
];

export interface PlusWaitlistEntry {
  selectedPlan: PlusPlan;
  joinedAt: number;
  synced: boolean;
}

export interface PlusAnalyticsSnapshot {
  page_visits: number;
  unique_page_visitors: number;
  monthly_selections: number;
  yearly_selections: number;
  waitlist_total: number;
  waitlist_monthly: number;
  waitlist_yearly: number;
  conversion_pct: number | null;
}

export function isPlusPlan(value: unknown): value is PlusPlan {
  return value === 'monthly' || value === 'yearly';
}

export function isPlusEventType(value: unknown): value is PlusEventType {
  return value === 'page_visit' || value === 'plan_select_monthly' || value === 'plan_select_yearly';
}

export function computePlusConversion(uniqueVisitors: number, conversions: number): number | null {
  if (!Number.isFinite(uniqueVisitors) || uniqueVisitors <= 0) return null;
  if (!Number.isFinite(conversions) || conversions <= 0) return 0;
  const raw = (conversions / uniqueVisitors) * 100;
  return Math.min(100, Math.round(raw * 10) / 10);
}

function toSafeCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function normalizePlusAnalytics(raw: unknown): PlusAnalyticsSnapshot {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const page_visits = toSafeCount(obj.page_visits);
  const unique_page_visitors = toSafeCount(obj.unique_page_visitors);
  const monthly_selections = toSafeCount(obj.monthly_selections);
  const yearly_selections = toSafeCount(obj.yearly_selections);
  const waitlist_total = toSafeCount(obj.waitlist_total);
  const waitlist_monthly = toSafeCount(obj.waitlist_monthly);
  const waitlist_yearly = toSafeCount(obj.waitlist_yearly);
  const computed = computePlusConversion(unique_page_visitors, waitlist_total);
  return {
    page_visits,
    unique_page_visitors,
    monthly_selections,
    yearly_selections,
    waitlist_total,
    waitlist_monthly,
    waitlist_yearly,
    conversion_pct: computed,
  };
}
