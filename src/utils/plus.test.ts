import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSampleData } from '../data/sampleData.ts';
import {
  buildPersonalizedReminder,
  calculateItemWiseBreakdown,
  COMPARISON_ROWS,
  computeSmartInsights,
  createSampleReceipt,
  isPlusPlan,
  isReminderTone,
  localDayKey,
  PLUS_PLANS,
  shouldShowDailyPlusPopup,
  YEARLY_SAVINGS_RS,
} from './plus.ts';

describe('Evenly Plus pricing and tools logic', () => {
  it('calculates exact proposed pricing and ₹389 yearly savings', () => {
    assert.equal(PLUS_PLANS.monthly.priceRs, 99);
    assert.equal(PLUS_PLANS.yearly.priceRs, 799);
    assert.equal(YEARLY_SAVINGS_RS, 389);
    assert.equal(PLUS_PLANS.yearly.savingsRs, 389);
    assert.equal(COMPARISON_ROWS.length, 12);
    assert.equal(COMPARISON_ROWS.filter((r) => r.free).length, 8);
    assert.equal(COMPARISON_ROWS.filter((r) => r.plus).length, 12);
    assert.equal(isPlusPlan('monthly'), true);
    assert.equal(isPlusPlan('yearly'), true);
    assert.equal(isPlusPlan('lifetime'), false);
  });

  it('splits receipt items accurately with proportional tax & service charge', () => {
    const sample = createSampleReceipt(['a', 'b', 'c']);
    // Pizza 600 / 3 = 200 each; Pasta 300 to b; Drinks 400 / 2 = 200 each to a & c
    // Subtotals: a=400, b=500, c=400 (sum=1300). Tax=65 (5%), Service=130 (10%) => Grand total = 1495
    const res = calculateItemWiseBreakdown(sample, ['a', 'b', 'c']);
    assert.equal(res.itemsSubtotalPaise, 130000);
    assert.equal(res.taxPaise, 6500);
    assert.equal(res.servicePaise, 13000);
    assert.equal(res.grandTotalPaise, 149500);
    assert.equal(res.unassignedItems.length, 0);

    const sumTotals = res.breakdown.reduce((s, row) => s + row.totalPaise, 0);
    assert.equal(sumTotals, 149500);
    assert.equal(res.sharesPaise.a, 46000); // 400 + 20 + 40
    assert.equal(res.sharesPaise.b, 57500); // 500 + 25 + 50
    assert.equal(res.sharesPaise.c, 46000); // 400 + 20 + 40
  });

  it('flags unassigned receipt items and rejects invalid members', () => {
    const res = calculateItemWiseBreakdown(
      {
        merchant: 'Cafe',
        date: '2026-12-29',
        items: [{ id: '1', name: 'Garlic Bread', qty: 1, priceRs: 250, assignedTo: ['ghost'] }],
        taxRs: 0,
        serviceChargeRs: 0,
        notes: '',
      },
      ['a', 'b']
    );
    assert.deepEqual(res.unassignedItems, ['Garlic Bread']);
    assert.equal(res.breakdown.length, 0);
  });

  it('generates respectful personalized reminders across all 4 tones', () => {
    const tones = ['casual', 'friendly', 'polite', 'professional'] as const;
    for (const tone of tones) {
      assert.equal(isReminderTone(tone), true);
      const msg = buildPersonalizedReminder({
        friendName: 'Kabir',
        groupName: 'Goa Trip',
        amountPaise: 120000,
        daysOpen: 9,
        tone,
        senderName: 'Asha',
        upiId: 'asha@okaxis',
      });
      assert.match(msg, /Kabir/);
      assert.match(msg, /Goa Trip/);
      assert.match(msg, /₹1,200/);
      assert.match(msg, /9 days/);
      assert.doesNotMatch(msg, /asha@okaxis/);
      assert.doesNotMatch(msg, /test mode|real money|simulat/i);
    }
    assert.equal(isReminderTone('aggressive'), false);
  });

  it('computes Smart Settlement Insights accurately on sample data', () => {
    const now = Date.now();
    const data = createSampleData(now);
    const ins = computeSmartInsights(data.groups, (g) => g.me, now);
    assert.equal(ins.groupTrends.length, 3);
    assert.ok(ins.overdueCount >= 1);
    assert.ok(ins.totalOutstandingPaise > 0);
    assert.ok(ins.suggestedActions.length >= 1);
    assert.ok(ins.upcomingDeadlines.length >= 1);
  });

  it('shows the daily Evenly Plus popup once per local calendar day unless Plus is active', () => {
    const day1 = new Date(2026, 11, 30, 9, 0, 0).getTime();
    const day1Later = new Date(2026, 11, 30, 23, 30, 0).getTime();
    const day2 = new Date(2026, 11, 31, 0, 5, 0).getTime();

    assert.equal(localDayKey(day1), '2026-12-30');
    assert.equal(localDayKey(day2), '2026-12-31');

    // First visit on day 1 -> show
    assert.equal(shouldShowDailyPlusPopup(null, false, day1), true);
    // Already shown earlier on day 1 -> hide
    assert.equal(shouldShowDailyPlusPopup('2026-12-30', false, day1Later), false);
    // Next calendar day -> show again
    assert.equal(shouldShowDailyPlusPopup('2026-12-30', false, day2), true);
    // Plus already active -> never show
    assert.equal(shouldShowDailyPlusPopup(null, true, day2), false);
  });
});
