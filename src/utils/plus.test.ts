import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computePlusConversion,
  FREE_FEATURES,
  isPlusEventType,
  isPlusPlan,
  normalizePlusAnalytics,
  PLUS_FEATURES,
  PLUS_PLANS,
} from './plus.ts';

describe('Evenly Plus plans & waitlist analytics', () => {
  it('defines proposed pricing and required Free/Plus feature lists', () => {
    assert.equal(PLUS_PLANS.monthly.priceDisplay, '₹99');
    assert.equal(PLUS_PLANS.yearly.priceDisplay, '₹799');
    assert.equal(PLUS_PLANS.yearly.savingsPct, 33);
    assert.equal(FREE_FEATURES.length, 5);
    assert.equal(PLUS_FEATURES.length, 6);
  });

  it('validates allowed plans and event types strictly', () => {
    assert.equal(isPlusPlan('monthly'), true);
    assert.equal(isPlusPlan('yearly'), true);
    assert.equal(isPlusPlan('lifetime'), false);
    assert.equal(isPlusPlan('__proto__'), false);
    assert.equal(isPlusPlan(''), false);

    assert.equal(isPlusEventType('page_visit'), true);
    assert.equal(isPlusEventType('plan_select_monthly'), true);
    assert.equal(isPlusEventType('plan_select_yearly'), true);
    assert.equal(isPlusEventType('subscribe'), false);
  });

  it('computes waitlist conversion percentage safely', () => {
    assert.equal(computePlusConversion(0, 0), null);
    assert.equal(computePlusConversion(0, 5), null);
    assert.equal(computePlusConversion(10, 0), 0);
    assert.equal(computePlusConversion(20, 5), 25);
    assert.equal(computePlusConversion(3, 1), 33.3);
    assert.equal(computePlusConversion(2, 10), 100);
  });

  it('normalizes analytics payload safely and drops unexpected fields', () => {
    const out = normalizePlusAnalytics({
      page_visits: 42,
      unique_page_visitors: 20,
      monthly_selections: 11,
      yearly_selections: 9,
      waitlist_total: 6,
      waitlist_monthly: 2,
      waitlist_yearly: 4,
      emails: ['should-never-appear@example.com'],
      negative: -5,
    });
    assert.deepEqual(out, {
      page_visits: 42,
      unique_page_visitors: 20,
      monthly_selections: 11,
      yearly_selections: 9,
      waitlist_total: 6,
      waitlist_monthly: 2,
      waitlist_yearly: 4,
      conversion_pct: 30,
    });
    assert.equal('emails' in out, false);
  });
});
