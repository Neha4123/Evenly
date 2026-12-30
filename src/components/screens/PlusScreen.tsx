import React, { useEffect, useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  joinPlusWaitlist,
  loadMyPlusWaitlist,
  navTo,
  recordPlusEvent,
  useStore,
} from '../../store/evenlyStore';
import { fmtDateLong } from '../../utils/format';
import { FREE_FEATURES, PLUS_FEATURES, PLUS_PLANS, type PlusPlan } from '../../utils/plus';
import {
  DotGrid,
  FocusIn,
  Magnet,
  RubberSegment,
  ShimmerBlock,
  SpotlightCard,
  StarBorder,
} from '../ui/MotionBits';
import { Card, ProfileBack, SectionTitle } from '../ui/Shared';

const BILLING_OPTIONS: Array<{ value: PlusPlan; label: string }> = [
  { value: 'monthly', label: 'Monthly · ₹99/mo' },
  { value: 'yearly', label: 'Yearly · ₹799/yr' },
];

export function PlusScreen() {
  const { plusWaitlist, plusWaitlistLoaded, userId } = useStore();
  const [selectedPlan, setSelectedPlan] = useState<PlusPlan>(plusWaitlist?.selectedPlan || 'monthly');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'info' | 'err'; text: string } | null>(null);

  useEffect(() => {
    void loadMyPlusWaitlist();
    void recordPlusEvent('page_visit');
  }, [userId]);

  useEffect(() => {
    if (plusWaitlist?.selectedPlan) {
      setSelectedPlan(plusWaitlist.selectedPlan);
    }
  }, [plusWaitlist?.selectedPlan]);

  const handlePlanChange = (plan: PlusPlan) => {
    setSelectedPlan(plan);
    setFeedback(null);
    void recordPlusEvent(plan === 'yearly' ? 'plan_select_yearly' : 'plan_select_monthly');
  };

  const handleJoinWaitlist = async () => {
    if (busy || plusWaitlist) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await joinPlusWaitlist(selectedPlan);
      if (res.status === 'joined') {
        setFeedback({ kind: 'ok', text: res.message });
      } else if (res.status === 'already_joined' || res.status === 'preview') {
        setFeedback({ kind: 'info', text: res.message });
      } else {
        setFeedback({ kind: 'err', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const activePlan = PLUS_PLANS[selectedPlan];
  const joinedPlanMeta = plusWaitlist ? PLUS_PLANS[plusWaitlist.selectedPlan] : null;

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />

      <div className="phero">
        <DotGrid className="dotsbg" />
        <div className="eyebrow" style={{ color: '#9fcdb8' }}>
          Evenly Plus · Optional Upgrade
        </div>
        <h1 className="title" style={{ color: '#f7f7f2', marginTop: 6 }}>
          <FocusIn text="Split free forever. Upgrade for smart speed." />
        </h1>
        <p className="small" style={{ color: '#dcebe1', marginTop: 10 }}>
          Core expense splitting, groups, and 7-day settlement tracking stay completely free.
          Evenly Plus is an optional upcoming plan — join the waitlist to shape what launches first.
        </p>
      </div>

      <Card className="stack" style={{ gap: 10 }}>
        <div className="head">
          <div>
            <SectionTitle>Proposed billing preference</SectionTitle>
            <p className="small muted">
              No payment details collected today. Choosing helps us pick fair launch pricing.
            </p>
          </div>
          {!isSupabaseConfigured ? (
            <span className="plus-badge plus-badge--muted">Preview mode</span>
          ) : (
            <span className="plus-badge plus-badge--ai">Early waitlist</span>
          )}
        </div>
        <RubberSegment
          options={BILLING_OPTIONS}
          value={selectedPlan}
          onChange={handlePlanChange}
          ariaLabel="Choose Monthly or Yearly proposed pricing"
          className="seg"
        />
      </Card>

      <div className="plus-grid">
        <SpotlightCard className="plus-tier">
          <span className="plus-badge plus-badge--muted">Always Free</span>
          <div>
            <h2 style={{ fontSize: 22 }}>Evenly Free</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Everything your group needs to split fairly and settle calmly.
            </p>
          </div>

          <div className="plus-price-row">
            <span className="plus-price num">₹0</span>
            <span className="plus-cadence">forever</span>
          </div>

          <ul className="plus-feats" aria-label="Evenly Free features">
            {FREE_FEATURES.map((feat) => (
              <li key={feat}>
                <span className="plus-check plus-check--soft" aria-hidden="true">
                  ✓
                </span>
                <span>{feat}</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            className="btn ghost wide"
            onClick={() => navTo('home')}
          >
            Continue with Free
          </button>
        </SpotlightCard>

        <SpotlightCard className="plus-tier plus-tier--featured">
          <StarBorder className="starlight" color="#74d6b0" radius={20} />

          <div className="head" style={{ gap: 8 }}>
            <span className="plus-badge">Early Access Waitlist</span>
            {activePlan.savingsPct ? (
              <span className="plus-save">Save {activePlan.savingsPct}%</span>
            ) : null}
          </div>

          <div>
            <h2 style={{ fontSize: 22 }}>Evenly Plus</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Smart AI helpers and deep insights for frequent trips and flatmates.
            </p>
          </div>

          <div>
            <div className="plus-price-row">
              <span className="plus-price num pos">{activePlan.priceDisplay}</span>
              <span className="plus-cadence">{activePlan.cadence}</span>
            </div>
            <p className="small muted" style={{ marginTop: 4 }}>
              {activePlan.sublabel} · Not charged today
            </p>
          </div>

          <ul className="plus-feats" aria-label="Evenly Plus planned features">
            {PLUS_FEATURES.map((feat) => (
              <li key={feat}>
                <span className="plus-check" aria-hidden="true">
                  ✓
                </span>
                <span>{feat}</span>
              </li>
            ))}
          </ul>

          {!plusWaitlistLoaded ? (
            <ShimmerBlock height={46} radius={14} />
          ) : plusWaitlist && joinedPlanMeta ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="ok" role="status" aria-live="polite">
                <span>
                  On the waitlist ({joinedPlanMeta.label} · {joinedPlanMeta.priceDisplay}
                  {joinedPlanMeta.cadence})
                </span>
              </div>
              <p className="small muted">
                Joined {fmtDateLong(plusWaitlist.joinedAt)}.
                {plusWaitlist.synced
                  ? ' No subscription has started and no payment details were collected.'
                  : ' Saved locally in preview mode only.'}
              </p>
              <button type="button" className="btn ghost wide" disabled>
                ✓ Joined Plus Waitlist
              </button>
            </div>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              <Magnet>
                <button
                  type="button"
                  className="btn wide"
                  disabled={busy}
                  onClick={() => void handleJoinWaitlist()}
                >
                  {busy ? 'Joining waitlist…' : 'Join Plus Waitlist'}
                </button>
              </Magnet>
              <p className="small muted" style={{ textAlign: 'center' }}>
                Waitlist only · No payment required · ₹99/mo or ₹799/yr proposed
              </p>
            </div>
          )}

          {feedback ? (
            <div
              role="status"
              aria-live="polite"
              className={feedback.kind === 'err' ? 'err' : feedback.kind === 'ok' ? 'ok' : 'banner small'}
            >
              <span>{feedback.text}</span>
            </div>
          ) : null}
        </SpotlightCard>
      </div>

      <Card className="sage stack">
        <SectionTitle>Waitlist, not a paid charge</SectionTitle>
        <p className="small muted">
          Evenly Plus hasn’t launched yet. Joining the waitlist reserves early access and records
          only your account ID, chosen plan ({PLUS_PLANS.monthly.priceDisplay}/month or{' '}
          {PLUS_PLANS.yearly.priceDisplay}/year), and timestamp so we can measure genuine demand.
          Your core expense-splitting tools remain free for everyone.
        </p>
      </Card>

      <Card className="stack">
        <SectionTitle>The 7-day settlement rhythm</SectionTitle>
        <div className="how">
          <div>
            <span>
              <strong>Day 1</strong> — Add the bill in seconds and split fairly for free.
            </span>
          </div>
          <div>
            <span>
              <strong>Day 5</strong> — A gentle heads-up before the week is up.
            </span>
          </div>
          <div>
            <span>
              <strong>Day 7</strong> — Ready-to-send reminder with your UPI ID.
            </span>
          </div>
          <div>
            <span>
              <strong>Goal</strong> — Everyone settled calmly within a week.
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
