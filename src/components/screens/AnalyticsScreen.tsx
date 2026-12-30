import React from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import { effectiveIsAdmin, navTo, useStore } from '../../store/evenlyStore';
import { pct } from '../../utils/format';
import { fmt, metrics } from '../../utils/ledger';
import { Card, ProfileBack, SectionTitle, Title } from '../ui/Shared';

export function AnalyticsScreen() {
  const { data, scoreboard, userId } = useStore();

  if (!effectiveIsAdmin()) {
    return (
      <div className="stack">
        <ProfileBack onBack={() => navTo('more')} />
        <Card>
          <p className="muted">Product analytics is available only to authorized administrators.</p>
        </Card>
      </div>
    );
  }

  const m = metrics(data.groups, Date.now(), userId || '');
  const serverRate7 =
    scoreboard && scoreboard.confirmed_paid_paise > 0
      ? scoreboard.within7_confirmed_paid_paise / scoreboard.confirmed_paid_paise
      : null;

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />
      <Title text="Product analytics" focus={false} />

      {!isSupabaseConfigured ? (
        <div className="banner small">
          Preview figures below come from local sample data in this browser only — no live user metrics are collected here.
        </div>
      ) : (
        <div className="banner small">
          Live metrics exclude admin accounts and flagged test/demo groups on the server.
        </div>
      )}

      <div className="bento">
        <Card className="tile">
          <span className="eyebrow">Settled within 7 days</span>
          <div className="v num pos">{pct(scoreboard ? serverRate7 : m.rate7)}</div>
          <span className="small muted">confirmed paid value</span>
        </Card>
        <Card className="tile">
          <span className="eyebrow">Users onboarded</span>
          <div className="v num">{scoreboard ? scoreboard.users_onboarded : m.users}</div>
          <span className="small muted">{scoreboard ? 'real linked accounts' : 'preview groups'}</span>
        </Card>
        <Card className="tile">
          <span className="eyebrow">Active groups</span>
          <div className="v num">
            {scoreboard ? scoreboard.real_groups : `${m.activeGroups}/${m.groups}`}
          </div>
          <span className="small muted">{scoreboard ? 'non-test groups' : 'this week'}</span>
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
              <td>{scoreboard ? scoreboard.real_expenses : m.expenses}</td>
            </tr>
            <tr>
              <td className="muted">Total spent (your groups)</td>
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
              <td className="muted">Overdue rate</td>
              <td>{pct(m.overdueRate)}</td>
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
        {scoreboard?.plus_answers && Object.keys(scoreboard.plus_answers).length > 0 ? (
          <table className="table small">
            <tbody>
              {Object.entries(scoreboard.plus_answers).map(([choice, count]) => (
                <tr key={choice}>
                  <td className="muted">{choice}</td>
                  <td>{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="small muted">
            {isSupabaseConfigured
              ? 'No non-admin responses recorded yet.'
              : 'Connect Supabase environment variables to aggregate real answers, admins, and error reports across users.'}
          </p>
        )}
      </Card>
    </div>
  );
}
