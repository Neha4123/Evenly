import React, { useEffect, useRef, useState } from 'react';
import {
  activateDemoPlus,
  resumeExpenseDraft,
  dropUiOverlay,
  navTo,
  pushUiOverlay,
  switchToFreePlan,
  useStore,
} from '../../store/evenlyStore';
import { fmtDateLong } from '../../utils/format';
import {
  COMPARISON_ROWS,
  PLUS_PLANS,
  YEARLY_SAVINGS_RS,
  type PlusPlan,
} from '../../utils/plus';
import { PlusFeaturesLab } from '../plus/PlusFeaturesLab';
import {
  DotGrid,
  FocusIn,
  Magnet,
  RubberSegment,
  SpotlightCard,
  StarBorder,
} from '../ui/MotionBits';
import { Card, ProfileBack, SectionTitle } from '../ui/Shared';

type FlowStep = 'overview' | 'plan' | 'checkout';

const BILLING_OPTIONS: Array<{ value: PlusPlan; label: string }> = [
  { value: 'monthly', label: 'Monthly · ₹99/mo' },
  { value: 'yearly', label: 'Yearly · ₹799/yr' },
];

export function PlusScreen() {
  const { plusDemo, draft } = useStore();
  const [step, setStep] = useState<FlowStep>('overview');
  const [selectedPlan, setSelectedPlan] = useState<PlusPlan>(plusDemo.plan || 'yearly');

  const activePlan = PLUS_PLANS[selectedPlan];
  const planOverlayId = useRef<number | null>(null);
  const checkoutOverlayId = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (checkoutOverlayId.current !== null) {
        dropUiOverlay(checkoutOverlayId.current, false);
        checkoutOverlayId.current = null;
      }
      if (planOverlayId.current !== null) {
        dropUiOverlay(planOverlayId.current, false);
        planOverlayId.current = null;
      }
    };
  }, []);

  const openUpgradeFlow = () => {
    setStep('plan');
    planOverlayId.current = pushUiOverlay(() => {
      planOverlayId.current = null;
      setStep('overview');
    });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCheckoutStep = () => {
    setStep('checkout');
    checkoutOverlayId.current = pushUiOverlay(() => {
      checkoutOverlayId.current = null;
      setStep('plan');
    });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const backFromPlan = () => {
    if (planOverlayId.current !== null) {
      const id = planOverlayId.current;
      planOverlayId.current = null;
      dropUiOverlay(id, true);
    }
    setStep('overview');
  };

  const backFromCheckout = () => {
    if (checkoutOverlayId.current !== null) {
      const id = checkoutOverlayId.current;
      checkoutOverlayId.current = null;
      dropUiOverlay(id, true);
    }
    setStep('plan');
  };

  const cancelUpgradeFlow = () => {
    if (checkoutOverlayId.current !== null) {
      dropUiOverlay(checkoutOverlayId.current, true);
      checkoutOverlayId.current = null;
    }
    if (planOverlayId.current !== null) {
      dropUiOverlay(planOverlayId.current, false);
      planOverlayId.current = null;
    }
    setStep('overview');
  };

  const handleConfirmDemo = () => {
    activateDemoPlus(selectedPlan);
    if (checkoutOverlayId.current !== null) {
      dropUiOverlay(checkoutOverlayId.current, false);
      checkoutOverlayId.current = null;
    }
    if (planOverlayId.current !== null) {
      dropUiOverlay(planOverlayId.current, false);
      planOverlayId.current = null;
    }
    setStep('overview');
  };

  if (step === 'plan') {
    return (
      <div className="stack">
        <ProfileBack onBack={backFromPlan} label="Back to Evenly Plus" />

        <Card className="stack">
          <div className="steps" aria-label="Step 1 of 2">
            <i className="on" />
            <i />
          </div>
          <span className="plus-badge">Step 1 of 2 · Choose plan</span>
          <h1 className="title" style={{ fontSize: 28 }}>
            Pick your Evenly Plus plan
          </h1>
          <p className="small muted">
            Proposed subscription pricing. Nothing will be charged.
          </p>

          <div className="stack" style={{ gap: 12 }}>
            {(['monthly', 'yearly'] as PlusPlan[]).map((planId) => {
              const meta = PLUS_PLANS[planId];
              const isSelected = selectedPlan === planId;
              return (
                <button
                  key={planId}
                  type="button"
                  className="plus-select-card"
                  data-selected={isSelected ? 'true' : 'false'}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPlan(planId)}
                >
                  <div className="line">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 18, fontFamily: 'var(--display)' }}>
                        {meta.label}
                      </strong>
                      {meta.savingsRs > 0 ? (
                        <span className="plus-badge">Save ₹{meta.savingsRs}</span>
                      ) : null}
                    </div>
                    <b className="num pos" style={{ fontSize: 22, fontFamily: 'var(--display)' }}>
                      {meta.priceDisplay}
                      <span className="small muted" style={{ fontWeight: 600 }}>
                        {meta.cadence}
                      </span>
                    </b>
                  </div>
                  <span className="small muted">{meta.sublabel}</span>
                </button>
              );
            })}
          </div>

          <Magnet>
            <button
              type="button"
              className="btn wide"
              onClick={openCheckoutStep}
            >
              Continue ({activePlan.priceDisplay}
              {activePlan.cadence})
            </button>
          </Magnet>
        </Card>
      </div>
    );
  }

  if (step === 'checkout') {
    return (
      <div className="stack">
        <ProfileBack onBack={backFromCheckout} label="Back to plan selection" />

        <Card className="stack">
          <div className="steps" aria-label="Step 2 of 2">
            <i className="on" />
            <i className="on" />
          </div>
          <span className="plus-badge plus-badge--ai">Step 2 of 2 · No payment</span>
          <h1 className="title" style={{ fontSize: 28 }}>
            Review demo upgrade
          </h1>

          <div className="panel stack" style={{ gap: 8 }}>
            <div className="line">
              <span className="muted">Selected plan</span>
              <strong>Evenly Plus · {activePlan.label}</strong>
            </div>
            <div className="line">
              <span className="muted">Proposed price</span>
              <b className="num pos">
                {activePlan.priceDisplay}
                {activePlan.cadence}
              </b>
            </div>
            {activePlan.savingsRs > 0 ? (
              <div className="line small">
                <span className="muted">Savings vs monthly</span>
                <span className="plus-save">₹{activePlan.savingsRs} saved per year</span>
              </div>
            ) : null}
            <div
              className="line"
              style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}
            >
              <strong>Due today (demo)</strong>
              <b className="num pos" style={{ fontSize: 20 }}>
                ₹0
              </b>
            </div>
          </div>

          <div className="small muted">
            Activating unlocks all four Evenly Plus features in this browser: AI receipt scanning,
            AI item-wise splitting from a scanned bill, reminders written by AI, and smart settlement insights.
            You can switch back to the Free plan at any time.
          </div>

          <Magnet>
            <button type="button" className="btn wide" onClick={handleConfirmDemo}>
              Confirm Demo Upgrade
            </button>
          </Magnet>
          <p className="small muted" style={{ textAlign: 'center', marginTop: -4 }}>
            Demo mode: No payment will be charged.
          </p>
          <button
            type="button"
            className="btn ghost wide"
            onClick={cancelUpgradeFlow}
          >
            Cancel
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />

      <div className="phero">
        <DotGrid className="dotsbg" />
        <div className="eyebrow" style={{ color: '#9fcdb8' }}>
          Evenly Plus
        </div>
        <h1 className="title" style={{ color: '#f7f7f2', marginTop: 6 }}>
          <FocusIn text="Settle faster, smarter, and less awkwardly." />
        </h1>
        <p className="small" style={{ color: '#dcebe1', marginTop: 10 }}>
          Splitting, ready-made reminders and settling up stay free forever. Upgrade to Plus Demo to
          try AI receipt scanning, AI item-wise splits, reminders written by AI, and smart insights.
        </p>
      </div>

      {draft ? (
        <div className="banner small">
          Your expense is still here.{' '}
          <button type="button" className="link" onClick={resumeExpenseDraft}>
            Back to your expense
          </button>
        </div>
      ) : null}

      {plusDemo.active ? (
        <div className="ok" role="status">
          <span>
            <strong>Plus Demo active</strong> ({PLUS_PLANS[plusDemo.plan].label} ·{' '}
            {PLUS_PLANS[plusDemo.plan].priceDisplay}
            {PLUS_PLANS[plusDemo.plan].cadence})
            {plusDemo.activatedAt ? ` · Activated ${fmtDateLong(plusDemo.activatedAt)}` : ''}. No
            real payment was collected.
          </span>
          <button type="button" className="link small" onClick={switchToFreePlan}>
            Switch to Free plan
          </button>
        </div>
      ) : null}

      <Card className="stack" style={{ gap: 10 }}>
        <div className="head">
          <div>
            <SectionTitle>Proposed pricing</SectionTitle>
            <p className="small muted">
              Save <strong>₹{YEARLY_SAVINGS_RS}</strong> per year with yearly billing compared to
              12 months at ₹99/month.
            </p>
          </div>
          <span className="plus-badge">Save ₹{YEARLY_SAVINGS_RS}/yr</span>
        </div>
        <RubberSegment
          options={BILLING_OPTIONS}
          value={selectedPlan}
          onChange={setSelectedPlan}
          ariaLabel="Toggle Monthly or Yearly proposed pricing"
          className="seg"
        />
      </Card>

      <div className="plus-grid">
        <SpotlightCard className="plus-tier">
          <span className="plus-badge plus-badge--muted">Always Free</span>
          <div>
            <h2 style={{ fontSize: 22 }}>Evenly Free</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Everything you need to split bills, remind friends and settle up.
            </p>
          </div>
          <div className="plus-price-row">
            <span className="plus-price num">₹0</span>
            <span className="plus-cadence">forever</span>
          </div>
          <ul className="plus-feats" aria-label="Evenly Free features">
            {COMPARISON_ROWS.filter((r) => r.free).map((r) => (
              <li key={r.feature}>
                <span className="plus-check plus-check--soft" aria-hidden="true">
                  ✓
                </span>
                <span>{r.feature}</span>
              </li>
            ))}
          </ul>
          {plusDemo.active ? (
            <button type="button" className="btn ghost wide" onClick={switchToFreePlan}>
              Switch back to Free
            </button>
          ) : (
            <button type="button" className="btn ghost wide" onClick={() => navTo('home')}>
              Current plan · Continue free
            </button>
          )}
        </SpotlightCard>

        <SpotlightCard className="plus-tier plus-tier--featured">
          <StarBorder className="starlight" color="#74d6b0" radius={20} />

          <div className="head" style={{ gap: 8 }}>
            <span className="plus-badge">
              {plusDemo.active ? 'Plus Demo Active' : 'Recommended'}
            </span>
            {activePlan.savingsRs > 0 ? (
              <span className="plus-save">Save ₹{activePlan.savingsRs}</span>
            ) : null}
          </div>

          <div>
            <h2 style={{ fontSize: 22 }}>Evenly Plus</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Everything in Free, plus four AI-assisted speed &amp; insight upgrades.
            </p>
          </div>

          <div>
            <div className="plus-price-row">
              <span className="plus-price num pos">{activePlan.priceDisplay}</span>
              <span className="plus-cadence">{activePlan.cadence}</span>
            </div>
            <p className="small muted" style={{ marginTop: 4 }}>
              {activePlan.sublabel}
            </p>
          </div>

          <ul className="plus-feats" aria-label="Evenly Plus exclusive features">
            {COMPARISON_ROWS.filter((r) => r.plus && !r.free).map((r) => (
              <li key={r.feature}>
                <span className="plus-check" aria-hidden="true">
                  ✓
                </span>
                <strong>{r.feature}</strong>
              </li>
            ))}
          </ul>

          {plusDemo.active ? (
            <div className="stack" style={{ gap: 8 }}>
              <button type="button" className="btn ghost wide" onClick={openUpgradeFlow}>
                Change demo plan ({PLUS_PLANS[plusDemo.plan].label})
              </button>
              <button type="button" className="link small" onClick={switchToFreePlan}>
                Switch back to Free plan
              </button>
            </div>
          ) : (
            <Magnet>
              <button type="button" className="btn wide" onClick={openUpgradeFlow}>
                Upgrade to Plus
              </button>
            </Magnet>
          )}
        </SpotlightCard>
      </div>

      <PlusFeaturesLab
        unlocked={plusDemo.active}
        onRequestUpgrade={openUpgradeFlow}
      />
    </div>
  );
}
