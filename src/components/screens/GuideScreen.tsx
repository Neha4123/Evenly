import React from 'react';
import { navTo } from '../../store/evenlyStore';
import { Card, ProfileBack, Title } from '../ui/Shared';

const STEPS = [
  ['Create or join a group', 'Tap “+ Add” in a group to add a friend by WhatsApp number and send them the link.'],
  ['Split any bill your way', 'Equal, exact amount, %, shares, or itemised splits.'],
  ['Track your 7-day window', 'Clear settlement progress without awkward follow-ups.'],
  ['Settle together', 'One friend marks it paid and the other confirms it.'],
];

export function GuideScreen() {
  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />
      <Title text="User guide" focus={false} />
      <Card className="how">
        {STEPS.map(([title, text]) => (
          <div key={title}>
            <span>
              <strong>{title}</strong> — {text}
            </span>
          </div>
        ))}
      </Card>
    </div>
  );
}
