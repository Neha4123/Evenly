import React from 'react';
import { navTo, useStore } from '../../store/evenlyStore';
import { pct } from '../../utils/format';
import { fmt, metrics } from '../../utils/ledger';
import { Card, ProfileBack, SectionTitle, Title } from '../ui/Shared';

export function AnalyticsScreen() {
  const { data } = useStore();
  const m = metrics(data.groups, Date.now());

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />
      <Title text="Product analytics" focus={false} />

      <div className="bento">
        <Card className="tile">
          <span className="eyebrow">Settled within 7 days</span>
          <div className="v num pos">{pct(m.rate7)}</div>
          <span className="small muted">by value</span>
        </Card>
        <Card className="tile">
          <span className="eyebrow">Overdue rate</span>
          <div className="v num owe">{pct(m.overdueRate)}</div>
          <span className="small muted">past 7 days</span>
        </Card>
        <Card className="tile">
          <span className="eyebrow">Active groups</span>
          <div className="v num">
            {m.activeGroups}/{m.groups}
          </div>
          <span className="small muted">this week</span>
        </Card>
        <Card className="tile">
          <span className="eyebrow">Repeat groups</span>
          <div className="v num">{m.repeatGroups}</div>
          <span className="small muted">2+ active days</span>
        </Card>
      </div>

      <Card className="stack">
        <SectionTitle>How it is going</SectionTitle>
        <table className="table">
          <tbody>
            <tr>
              <td className="muted">Total expenses</td>
              <td>{m.expenses}</td>
            </tr>
            <tr>
              <td className="muted">Total spent</td>
              <td>{fmt(m.spent)}</td>
            </tr>
            <tr>
              <td className="muted">Expenses per group</td>
              <td>{m.perGroup != null ? m.perGroup.toFixed(1) : '—'}</td>
            </tr>
            <tr>
              <td className="muted">Confirmed settlements</td>
              <td>{m.confirmed}</td>
            </tr>
            <tr>
              <td className="muted">Pending claims</td>
              <td>{m.claims}</td>
            </tr>
            <tr>
              <td className="muted">Rejected claims</td>
              <td>{m.rejected}</td>
            </tr>
            <tr>
              <td className="muted">Avg days to settle</td>
              <td>{m.avgDays != null ? m.avgDays.toFixed(1) : '—'}</td>
            </tr>
            <tr>
              <td className="muted">Reminders sent</td>
              <td>{m.reminders}</td>
            </tr>
            <tr>
              <td className="muted">Reminder conversion</td>
              <td>{pct(m.reminderRate)}</td>
            </tr>
          </tbody>
        </table>
      </Card>

      <Card className="stack">
        <SectionTitle>Evenly Plus interest</SectionTitle>
        <p className="small muted">
          Your answer: <strong>{data.profile.plusAnswer || 'Not answered yet'}</strong>
        </p>
        <p className="small muted">
          Connect Supabase environment variables to aggregate answers, test accounts, admins, and error reports across all users.
        </p>
      </Card>
    </div>
  );
}
