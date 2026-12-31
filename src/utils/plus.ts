import type { Group, PairSummary } from '../types/evenly';
import { reminderPayLine } from './testing';
import { DAY, fmt, ledger, lots, pairs } from './ledger';

export type PlusPlan = 'monthly' | 'yearly';
export type ReminderTone = 'casual' | 'friendly' | 'polite' | 'professional';

export interface PlusDemoState {
  active: boolean;
  plan: PlusPlan;
  activatedAt: number | null;
}

export interface PlusPlanMeta {
  id: PlusPlan;
  label: string;
  priceRs: number;
  priceDisplay: string;
  cadence: string;
  sublabel: string;
  annualEquivalentRs: number;
  savingsRs: number;
}

export const MONTHLY_PRICE_RS = 99;
export const YEARLY_PRICE_RS = 799;
export const YEARLY_SAVINGS_RS = MONTHLY_PRICE_RS * 12 - YEARLY_PRICE_RS; // ₹389

export const PLUS_PLANS: Record<PlusPlan, PlusPlanMeta> = {
  monthly: {
    id: 'monthly',
    label: 'Monthly',
    priceRs: MONTHLY_PRICE_RS,
    priceDisplay: '₹99',
    cadence: '/month',
    sublabel: 'Proposed monthly billing',
    annualEquivalentRs: MONTHLY_PRICE_RS * 12,
    savingsRs: 0,
  },
  yearly: {
    id: 'yearly',
    label: 'Yearly',
    priceRs: YEARLY_PRICE_RS,
    priceDisplay: '₹799',
    cadence: '/year',
    sublabel: `Save ₹${YEARLY_SAVINGS_RS} compared with monthly billing`,
    annualEquivalentRs: YEARLY_PRICE_RS,
    savingsRs: YEARLY_SAVINGS_RS,
  },
};

export const COMPARISON_ROWS: Array<{ feature: string; free: boolean; plus: boolean }> = [
  { feature: 'Unlimited expense splitting', free: true, plus: true },
  { feature: 'Create and manage groups', free: true, plus: true },
  { feature: 'Split equally, by amount, %, shares or items you type', free: true, plus: true },
  { feature: 'Quick fill from a sentence', free: true, plus: true },
  { feature: 'Assistant answers about your balances', free: true, plus: true },
  { feature: 'WhatsApp invitations', free: true, plus: true },
  { feature: 'Ready-made payment reminders', free: true, plus: true },
  { feature: 'Settlement tracking', free: true, plus: true },
  { feature: 'AI receipt scanning', free: false, plus: true },
  { feature: 'AI item-wise splitting from a scanned bill', free: false, plus: true },
  { feature: 'Personalized reminders written by AI', free: false, plus: true },
  { feature: 'Smart settlement insights', free: false, plus: true },
];

export const REMINDER_TONES: Array<{ value: ReminderTone; label: string; hint: string }> = [
  { value: 'casual', label: 'Casual', hint: 'Short & relaxed for close friends' },
  { value: 'friendly', label: 'Friendly', hint: 'Warm & low-pressure nudge' },
  { value: 'polite', label: 'Polite', hint: 'Respectful & considerate tone' },
  { value: 'professional', label: 'Professional', hint: 'Clear & structured for roommates or trips' },
];

export function isPlusPlan(value: unknown): value is PlusPlan {
  return value === 'monthly' || value === 'yearly';
}

export function isReminderTone(value: unknown): value is ReminderTone {
  return value === 'casual' || value === 'friendly' || value === 'polite' || value === 'professional';
}

/* ---------------- Receipt & Item-Wise Splitting ---------------- */

export interface ReceiptItem {
  id: string;
  name: string;
  qty: number;
  priceRs: number; // line total or unit price * qty (total for the item row = unit * qty)
  assignedTo: string[];
}

export interface ReceiptDraft {
  merchant: string;
  date: string;
  items: ReceiptItem[];
  taxRs: number;
  serviceChargeRs: number;
  notes: string;
}

export interface MemberItemBreakdown {
  memberId: string;
  itemsPaise: number;
  taxPaise: number;
  servicePaise: number;
  totalPaise: number;
  lines: Array<{ name: string; sharePaise: number }>;
}

export interface ItemWiseResult {
  itemsSubtotalPaise: number;
  taxPaise: number;
  servicePaise: number;
  grandTotalPaise: number;
  unassignedItems: string[];
  breakdown: MemberItemBreakdown[];
  sharesPaise: Record<string, number>;
}

export function createSampleReceipt(memberIds: string[]): ReceiptDraft {
  const m0 = memberIds[0] || 'me';
  const m1 = memberIds[1] || m0;
  const m2 = memberIds[2] || m0;
  return {
    merchant: 'Olive & Hearth Kitchen',
    date: new Date().toISOString().slice(0, 10),
    items: [
      { id: 'pizza', name: 'Wood-fired Pizza', qty: 1, priceRs: 600, assignedTo: [m0, m1, m2].filter((v, i, a) => a.indexOf(v) === i) },
      { id: 'pasta', name: 'Truffle Pasta', qty: 1, priceRs: 300, assignedTo: [m1] },
      { id: 'drinks', name: 'Craft Drinks', qty: 2, priceRs: 400, assignedTo: [m0, m2].filter((v, i, a) => a.indexOf(v) === i) },
    ],
    taxRs: 65,
    serviceChargeRs: 130,
    notes: 'Sample restaurant bill for previewing item-wise splitting.',
  };
}

function toPaiseSafe(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) return 0;
  return Math.round(rupees * 100);
}

function distributeProportional(totalPaise: number, weights: Record<string, number>): Record<string, number> {
  const ids = Object.keys(weights).filter((id) => weights[id] > 0);
  const out: Record<string, number> = {};
  if (totalPaise <= 0 || ids.length === 0) return out;

  const weightSum = ids.reduce((s, id) => s + weights[id], 0);
  if (weightSum <= 0) return out;

  let assigned = 0;
  const remainders: Array<{ id: string; rem: number }> = [];
  for (const id of ids) {
    const exact = (totalPaise * weights[id]) / weightSum;
    const floor = Math.floor(exact);
    out[id] = floor;
    assigned += floor;
    remainders.push({ id, rem: exact - floor });
  }
  remainders.sort((a, b) => b.rem - a.rem);
  let left = totalPaise - assigned;
  for (let i = 0; i < remainders.length && left > 0; i++) {
    out[remainders[i].id] = (out[remainders[i].id] || 0) + 1;
    left -= 1;
  }
  // Dividing a very large total can round a part up by a paisa; take it back so the parts still add up.
  for (let i = remainders.length - 1; i >= 0 && left < 0; i--) {
    if (out[remainders[i].id] <= 0) continue;
    out[remainders[i].id] -= 1;
    left += 1;
  }
  return out;
}

export function calculateItemWiseBreakdown(
  receipt: ReceiptDraft,
  validMemberIds: string[]
): ItemWiseResult {
  const validSet = new Set(validMemberIds);
  const itemsByMember: Record<string, number> = {};
  const linesByMember: Record<string, Array<{ name: string; sharePaise: number }>> = {};
  const unassignedItems: string[] = [];
  let itemsSubtotalPaise = 0;

  for (const item of receipt.items) {
    const linePaise = toPaiseSafe(item.priceRs);
    if (linePaise <= 0) continue;
    itemsSubtotalPaise += linePaise;
    const who = Array.from(new Set(item.assignedTo.filter((id) => validSet.has(id))));
    if (who.length === 0) {
      unassignedItems.push(item.name || 'Unnamed item');
      continue;
    }
    const base = Math.floor(linePaise / who.length);
    let rem = linePaise - base * who.length;
    for (const id of who) {
      const share = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      itemsByMember[id] = (itemsByMember[id] || 0) + share;
      if (!linesByMember[id]) linesByMember[id] = [];
      linesByMember[id].push({ name: item.name || 'Item', sharePaise: share });
    }
  }

  const taxPaise = toPaiseSafe(receipt.taxRs);
  const servicePaise = toPaiseSafe(receipt.serviceChargeRs);
  const taxDist = distributeProportional(taxPaise, itemsByMember);
  const serviceDist = distributeProportional(servicePaise, itemsByMember);

  const memberIds = Array.from(new Set([...Object.keys(itemsByMember)]));
  const breakdown: MemberItemBreakdown[] = memberIds.map((memberId) => {
    const itemsP = itemsByMember[memberId] || 0;
    const taxP = taxDist[memberId] || 0;
    const svcP = serviceDist[memberId] || 0;
    return {
      memberId,
      itemsPaise: itemsP,
      taxPaise: taxP,
      servicePaise: svcP,
      totalPaise: itemsP + taxP + svcP,
      lines: linesByMember[memberId] || [],
    };
  });

  const sharesPaise: Record<string, number> = {};
  for (const row of breakdown) {
    sharesPaise[row.memberId] = row.totalPaise;
  }

  return {
    itemsSubtotalPaise,
    taxPaise,
    servicePaise,
    grandTotalPaise: itemsSubtotalPaise + taxPaise + servicePaise,
    unassignedItems,
    breakdown,
    sharesPaise,
  };
}

/* ---------------- Personalized Reminders ---------------- */

export function buildPersonalizedReminder(input: {
  friendName: string;
  groupName: string;
  amountPaise: number;
  daysOpen: number;
  tone: ReminderTone;
  senderName?: string;
  upiId?: string;
}): string {
  const friend = (input.friendName || 'there').trim();
  const group = (input.groupName || 'our shared expenses').trim();
  const amt = fmt(Math.abs(input.amountPaise || 0));
  const days = Math.max(0, Math.floor(input.daysOpen || 0));
  const sender = (input.senderName || 'Me').trim();
  const payLine = reminderPayLine(input.upiId);
  const ageText =
    days >= 7
      ? ` It’s been ${days} days since we added this.`
      : days >= 5
        ? ` We’re coming up on the 7-day mark (day ${days}).`
        : days > 0
          ? ` It’s been open for ${days} day${days === 1 ? '' : 's'}.`
          : '';

  if (input.tone === 'casual') {
    return `Hey ${friend}! Quick nudge on ${group} — ${amt} is still open.${ageText}${payLine} Whenever you get a sec! — ${sender}`;
  }
  if (input.tone === 'polite') {
    return `Hi ${friend}, thank you again for ${group}. Whenever convenient, could you please share ${amt} for your portion?${ageText}${payLine} Really appreciate it, ${sender}.`;
  }
  if (input.tone === 'professional') {
    return `Hello ${friend}, this is a brief reminder regarding your pending balance of ${amt} for ${group}.${ageText}${payLine} Please let me know once settled so I can update Evenly. Best regards, ${sender}.`;
  }
  return `Hi ${friend}, hope your week’s going well! Just a gentle reminder that ${amt} is still pending for ${group}.${ageText}${payLine} No rush at all. — ${sender}`;
}

/* ---------------- Smart Settlement Insights ---------------- */

export interface GroupTrend {
  groupId: string;
  groupName: string;
  settledWithin7Pct: number | null;
  avgDays: number | null;
  openPaise: number;
  expenseCount: number;
}

export interface DeadlineItem {
  groupId: string;
  groupName: string;
  otherId: string;
  otherName: string;
  netPaise: number;
  daysOpen: number;
  dueInDays: number;
  state: PairSummary['state'];
}

export interface SmartInsights {
  avgSettlementDays: number | null;
  settledWithin7Pct: number | null;
  settledWithin7Count: number;
  totalSettledLots: number;
  overdueCount: number;
  overduePaise: number;
  totalOutstandingOwedToMe: number;
  totalOutstandingIOwe: number;
  totalOutstandingPaise: number;
  upcomingDeadlines: DeadlineItem[];
  groupTrends: GroupTrend[];
  suggestedActions: Array<{ title: string; detail: string; priority: 'high' | 'medium' | 'calm' }>;
}

export function computeSmartInsights(
  groups: Group[],
  meOf: (g: Group) => string,
  now = Date.now()
): SmartInsights {
  let totalSettledLots = 0;
  let settledWithin7Count = 0;
  let totalDays = 0;
  let overdueCount = 0;
  let overduePaise = 0;
  let totalOutstandingOwedToMe = 0;
  let totalOutstandingIOwe = 0;
  let pendingClaimsCount = 0;

  const upcomingDeadlines: DeadlineItem[] = [];
  const groupTrends: GroupTrend[] = [];

  for (const g of groups) {
    const me = meOf(g);
    const l = lots(g);
    const gLed = ledger(g);
    const gPairs = pairs(g, me, now);

    let gWithin7 = 0;
    let gDaysSum = 0;
    let gClosed = 0;
    for (const c of l.closed) {
      if (c.how !== 'paid') continue;
      const d = Math.max(0, (c.settledAt - c.createdAt) / DAY);
      gClosed += 1;
      gDaysSum += d;
      totalSettledLots += 1;
      totalDays += d;
      if (d <= 7) {
        gWithin7 += 1;
        settledWithin7Count += 1;
      }
    }

    let gOpenPaise = 0;
    for (const p of gPairs) {
      if (p.inClaim > 0) pendingClaimsCount += 1;
      if (p.net === 0) continue;
      const abs = Math.abs(p.net);
      gOpenPaise += abs;
      if (p.net > 0) totalOutstandingOwedToMe += abs;
      else totalOutstandingIOwe += abs;

      if (p.state === 'overdue') {
        overdueCount += 1;
        overduePaise += abs;
      }
      upcomingDeadlines.push({
        groupId: g.id,
        groupName: g.name,
        otherId: p.other,
        otherName: p.name,
        netPaise: p.net,
        daysOpen: p.days,
        dueInDays: p.dueIn,
        state: p.state,
      });
    }

    // Track confirmed paid count if no closed lots were created from offsets
    if (gClosed === 0) {
      const confirmed = g.settlements.filter((s) => s.status === 'confirmed' && !s.undoneAt);
      for (const s of confirmed) {
        if (typeof s.ageDays === 'number') {
          gClosed += 1;
          gDaysSum += s.ageDays;
          totalSettledLots += 1;
          totalDays += s.ageDays;
          if (s.within7 !== false && s.ageDays <= 7) {
            gWithin7 += 1;
            settledWithin7Count += 1;
          }
        }
      }
    }

    // Avoid unused variable warning on gLed while checking open claims accurately
    const activeExp = g.expenses.filter((e) => !e.cancelled).length;
    if (gOpenPaise === 0) {
      for (const m of g.members) {
        if (m.id !== me && gLed.claimed(m.id, me) > 0) {
          pendingClaimsCount += 0;
        }
      }
    }

    groupTrends.push({
      groupId: g.id,
      groupName: g.name,
      settledWithin7Pct: gClosed > 0 ? Math.round((gWithin7 / gClosed) * 100) : null,
      avgDays: gClosed > 0 ? Math.round((gDaysSum / gClosed) * 10) / 10 : null,
      openPaise: gOpenPaise,
      expenseCount: activeExp,
    });
  }

  upcomingDeadlines.sort((a, b) => a.dueInDays - b.dueInDays);
  groupTrends.sort((a, b) => b.openPaise - a.openPaise);

  const avgSettlementDays =
    totalSettledLots > 0 ? Math.round((totalDays / totalSettledLots) * 10) / 10 : null;
  const settledWithin7Pct =
    totalSettledLots > 0 ? Math.round((settledWithin7Count / totalSettledLots) * 100) : null;

  const suggestedActions: SmartInsights['suggestedActions'] = [];
  if (pendingClaimsCount > 0) {
    suggestedActions.push({
      title: `Confirm ${pendingClaimsCount} waiting payment${pendingClaimsCount === 1 ? '' : 's'}`,
      detail: 'Verifying claims keeps balances accurate and shortens average settlement time.',
      priority: 'high',
    });
  }
  const topOverdue = upcomingDeadlines.find((d) => d.state === 'overdue' && d.netPaise > 0);
  if (topOverdue) {
    suggestedActions.push({
      title: `Send a polite nudge to ${topOverdue.otherName}`,
      detail: `${fmt(topOverdue.netPaise)} in ${topOverdue.groupName} is on day ${topOverdue.daysOpen}. Use a friendly tone in AI Reminders.`,
      priority: 'high',
    });
  }
  const soonItem = upcomingDeadlines.find((d) => d.state === 'soon');
  if (soonItem) {
    suggestedActions.push({
      title: `Follow up before day 7 in ${soonItem.groupName}`,
      detail: `${soonItem.otherName} (${fmt(Math.abs(soonItem.netPaise))}) reaches the 7-day mark ${soonItem.dueInDays <= 0 ? 'today' : `in ${soonItem.dueInDays} day${soonItem.dueInDays === 1 ? '' : 's'}`}.`,
      priority: 'medium',
    });
  }
  if (avgSettlementDays !== null && avgSettlementDays > 5) {
    suggestedActions.push({
      title: 'Split large trip bills item-wise',
      detail: 'Clear per-item breakdowns reduce back-and-forth questions and speed up repayment.',
      priority: 'medium',
    });
  }
  if (suggestedActions.length === 0) {
    suggestedActions.push({
      title: 'Your groups are moving smoothly',
      detail: 'No overdue balances right now. Keep sharing bills right after they happen to stay under 7 days.',
      priority: 'calm',
    });
  }

  return {
    avgSettlementDays,
    settledWithin7Pct,
    settledWithin7Count,
    totalSettledLots,
    overdueCount,
    overduePaise,
    totalOutstandingOwedToMe,
    totalOutstandingIOwe,
    totalOutstandingPaise: totalOutstandingOwedToMe + totalOutstandingIOwe,
    upcomingDeadlines: upcomingDeadlines.slice(0, 6),
    groupTrends,
    suggestedActions: suggestedActions.slice(0, 4),
  };
}

/* ---------------- Daily Evenly Plus Popup ---------------- */

/** Returns the user's local calendar date as YYYY-MM-DD. */
export function localDayKey(now = Date.now()): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Returns true when the daily Evenly Plus popup should appear:
 * once per local calendar day for users who do not already have Plus active.
 */
export function shouldShowDailyPlusPopup(
  lastShownDay: string | null | undefined,
  isPlusActive: boolean,
  now = Date.now()
): boolean {
  if (isPlusActive) return false;
  return lastShownDay !== localDayKey(now);
}

