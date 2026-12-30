import React from 'react';
import { answerPlus, navTo, useStore } from '../../store/evenlyStore';
import { PLANS } from '../../utils/constants';
import { DotGrid } from '../ui/MotionBits';
import { Card, ProfileBack, SectionTitle } from '../ui/Shared';

export function PlusScreen() {
  const { data } = useStore();
  const choice = data.profile.plusAnswer;

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />

      <div className="phero">
        <DotGrid className="dotsbg" />
        <div className="eyebrow" style={{ color: '#9fcdb8' }}>
          Evenly Plus
        </div>
        <h1 className="title" style={{ color: '#f7f7f2', marginTop: 4 }}>
          Settle faster without chasing friends.
        </h1>
        <p className="small" style={{ color: '#dcebe1', marginTop: 8 }}>
          Always free to split and settle manually. Plus is an optional helper we’re building next.
        </p>
      </div>

      <Card className="stack">
        <SectionTitle>The 7-day rhythm</SectionTitle>
        <div className="how">
          <div>
            <span>
              <strong>Day 1</strong> — Add the bill in seconds and split fairly.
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

      <div className="banner">
        <strong>Plus is not available yet.</strong> You will not be charged today — we’re just checking which plan makes sense.
      </div>

      <Card className="stack">
        <SectionTitle>Planned in Plus</SectionTitle>
        <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
          <li>Photo bill scanning straight into itemised splits</li>
          <li>Natural-language expense entry (“Dinner ₹1,800 paid by Kabir”)</li>
          <li>Calm reminder schedules tailored to each group</li>
          <li>Trip spending insights &amp; exportable summaries</li>
        </ul>
      </Card>

      <Card className="sage stack">
        <SectionTitle>Always free</SectionTitle>
        <div className="stack" style={{ gap: 6 }}>
          <span>✓ Unlimited groups &amp; friends</span>
          <span>✓ Equal, amount, %, share &amp; itemised splits</span>
          <span>✓ UPI links, claims &amp; confirmations</span>
          <span>✓ 7-day settlement tracking &amp; manual reminders</span>
        </div>
      </Card>

      <Card className="stack">
        <SectionTitle>Would you pay for Plus?</SectionTitle>
        {choice ? (
          <div className="stack" style={{ gap: 10 }}>
            <div className="ok">
              <span>
                Thanks for sharing! You picked:{' '}
                {choice === 'no' ? 'Not now' : PLANS[choice]?.[0] || choice}.
              </span>
            </div>
            <button type="button" className="link small" style={{ justifySelf: 'start' }} onClick={() => answerPlus('')}>
              Change my answer
            </button>
          </div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {Object.entries(PLANS).map(([id, [title, price, desc]]) => (
              <button
                key={id}
                type="button"
                className="panel rowbtn"
                onClick={() => answerPlus(id)}
              >
                <div className="line">
                  <strong>{title}</strong>
                  <b className="num pos">{price}</b>
                </div>
                <span className="small muted">{desc}</span>
              </button>
            ))}
            <button type="button" className="btn ghost wide" onClick={() => answerPlus('no')}>
              Not now
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
