import React from 'react';
import type { PairSummary } from '../../types/evenly';
import { Avatar } from './Avatar';
import { DotGrid } from './MotionBits';
import { Amount, Card, DueChip, StatusChip, WeekBar } from './Shared';

const DAY = 86400000;

function examplePair(name: string, net: number, days: number): PairSummary {
  const since = Date.now() - days * DAY;
  const left = 7 - days;
  return {
    other: name,
    name,
    upi: '',
    net,
    inClaim: 0,
    outClaim: 0,
    since,
    date: '',
    dueAt: since + 7 * DAY,
    days,
    daysLeft: left,
    dueIn: left,
    state: net === 0 ? 'even' : left <= 2 ? 'soon' : 'open',
    status: net === 0 ? 'settled' : 'pending',
    age: 'within',
    paid: 0,
    original: Math.abs(net),
  };
}

const EXAMPLE = [
  { avatar: 14, pair: examplePair('Riya', 110000, 2) },
  { avatar: 0, pair: examplePair('Kabir', 75000, 5) },
  { avatar: 1, pair: examplePair('Meera', 0, 0) },
];

/** A made-up group drawn with the app's own parts, so it always matches the real group screen. */
export function LandingPreview() {
  return (
    <figure
      className="landing-shot"
      role="img"
      aria-label="Example group in Evenly, Goa trip. You are owed ₹1,850. Riya owes ₹1,100 on day 3 of 7, Kabir owes ₹750 due in 2 days, and Meera is settled."
    >
      <div className="landing-shot__in" aria-hidden="true">
        <div className="line landing-shot__head">
          <strong>Goa trip</strong>
          <span className="small muted">4 people</span>
        </div>
        <div className="hero">
          <DotGrid className="dotsbg" />
          <div className="eyebrow">You are owed in this group</div>
          <div className="fig num">₹1,850</div>
        </div>
        <Card>
          <div className="list">
            {EXAMPLE.map(({ avatar, pair }) => (
              <div className="item" key={pair.name}>
                <div className="line" style={{ alignItems: 'center' }}>
                  <div className="who2">
                    <Avatar avatar={avatar} size="sm" />
                    <strong>{pair.name}</strong>
                  </div>
                  {pair.net ? (
                    <div style={{ textAlign: 'right' }}>
                      <Amount value={pair.net} />
                      <div className="small muted">owes you</div>
                    </div>
                  ) : (
                    <StatusChip status="settled" />
                  )}
                </div>
                {pair.net ? (
                  <div className="prog">
                    <WeekBar pair={pair} />
                    <DueChip pair={pair} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </figure>
  );
}
