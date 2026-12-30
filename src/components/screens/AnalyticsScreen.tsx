import React, { useEffect } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  effectiveIsAdmin,
  fetchPlusAnalytics,
  fetchScoreboardTotals,
  navTo,
  useStore,
} from '../../store/evenlyStore';
import { pct } from '../../utils/format';
import { fmt, metrics } from '../../utils/ledger';
import { ShimmerBlock, SpotlightCard } from '../ui/MotionBits';
import { Card, ProfileBack, SectionTitle, Title } from '../ui/Shared';

export function AnalyticsScreen() {
  const {
    data,
    scoreboard,
    plusAnalytics,
    plusAnalyticsLoading,
    plusAnalyticsError,
    userId,
  } = useStore();

  const isAdmin = effectiveIsAdmin();

  useEffect(() => {
    if (isAdmin && isSupabaseConfigured) {
      void fetchScoreboardTotals();
    }
  }, [isAdmin]);

  if (!isAdmin) {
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

  const convPct = plusAnalytics?.conversion_pct ?? null;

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
          Live metrics exclude admin accounts and flagged test/demo groups on the server. No personal user emails, phone numbers, or IDs are shown here.
        </div>
      )}

      <div className="bento">
        <SpotlightCard className="card tile">
          <span className="eyebrow">Settled within 7 days</span>
          <div className="v num pos">{pct(scoreboard ? serverRate7 : m.rate7)}</div>
          <span className="small muted">confirmed paid value</span>
        </SpotlightCard>
        <SpotlightCard className="card tile">
          <span className="eyebrow">Users onboarded</span>
          <div className="v num">{scoreboard ? scoreboard.users_onboarded : m.users}</div>
          <span className="small muted">{scoreboard ? 'real linked accounts' : 'preview groups'}</span>
        </SpotlightCard>
        <SpotlightCard className="card tile">
          <span className="eyebrow">Active groups</span>
          <div className="v num">
            {scoreboard ? scoreboard.real_groups : `${m.activeGroups}/${m.groups}`}
          </div>
          <span className="small muted">{scoreboard ? 'non-test groups' : 'this week'}</span>
        </SpotlightCard>
        <SpotlightCard className="card tile">
          <span className="eyebrow">Repeat groups</span>
          <div className="v num">{m.repeatGroups}</div>
          <span className="small muted">2+ active days</span>
        </SpotlightCard>
      </div>

      <Card className="stack">
        <div className="head">
          <div>
            <SectionTitle>Evenly Plus Waitlist &amp; WTP</SectionTitle>
            <p className="small muted">Aggregated willingness-to-pay experiment metrics (non-admin accounts).</p>
          </div>
          {isSupabaseConfigured ? (
            <button
              type="button"
              className="btn ghost sm"
              disabled={plusAnalyticsLoading}
              onClick={() => void fetchPlusAnalytics()}
            >
              {plusAnalyticsLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          ) : null}
        </div>

        {!isSupabaseConfigured ? (
          <p className="small muted">
            Connect Supabase and apply <code>supabase/plus_waitlist.sql</code> to track live waitlist visits, plan selections, and conversion rates across real users.
          </p>
        ) : plusAnalyticsLoading && !plusAnalytics ? (
          <div className="stack" style={{ gap: 10 }}>
            <ShimmerBlock height={68} radius={16} />
            <ShimmerBlock height={120} radius={16} />
          </div>
        ) : plusAnalyticsError ? (
          <div className="err small">{plusAnalyticsError}</div>
        ) : plusAnalytics ? (
          <div className="stack" style={{ gap: 14 }}>
            <div className="bento">
              <div className="panel">
                <span className="small muted">Plus page visits</span>
                <b className="num" style={{ fontSize: 26, fontFamily: 'var(--display)' }}>
                  {plusAnalytics.page_visits}
                </b>
                <span className="small muted">{plusAnalytics.unique_page_visitors} unique visitors</span>
              </div>
              <div className="panel">
                <span className="small muted">Waitlist conversions</span>
                <b className="num pos" style={{ fontSize: 26, fontFamily: 'var(--display)' }}>
                  {plusAnalytics.waitlist_total}
                </b>
                <span className="small muted">unique sign-ups</span>
              </div>
              <div className="panel">
                <span className="small muted">Monthly selections</span>
                <b className="num" style={{ fontSize: 26, fontFamily: 'var(--display)' }}>
                  {plusAnalytics.monthly_selections}
                </b>
                <span className="small muted">{plusAnalytics.waitlist_monthly} on waitlist</span>
              </div>
              <div className="panel">
                <span className="small muted">Yearly selections</span>
                <b className="num" style={{ fontSize: 26, fontFamily: 'var(--display)' }}>
                  {plusAnalytics.yearly_selections}
                </b>
                <span className="small muted">{plusAnalytics.waitlist_yearly} on waitlist</span>
              </div>
            </div>

            <div className="stack" style={{ gap: 6 }}>
              <div className="line small">
                <span className="muted">Conversion percentage (waitlist / unique visitors)</span>
                <b className="num pos">{convPct != null ? `${convPct}%` : '—'}</b>
              </div>
              <div className="plus-meter" aria-hidden="true">
                <i style={{ width: `${convPct != null ? convPct : 0}%` }} />
              </div>
            </div>

            <table className="table small">
              <tbody>
                <tr>
                  <td className="muted">Waitlist split — Monthly (₹99/mo)</td>
                  <td>{plusAnalytics.waitlist_monthly}</td>
                </tr>
                <tr>
                  <td className="muted">Waitlist split — Yearly (₹799/yr)</td>
                  <td>{plusAnalytics.waitlist_yearly}</td>
                </tr>
                <tr>
                  <td className="muted">Total plan toggles — Monthly</td>
                  <td>{plusAnalytics.monthly_selections}</td>
                </tr>
                <tr>
                  <td className="muted">Total plan toggles — Yearly</td>
                  <td>{plusAnalytics.yearly_selections}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="small muted">No waitlist metrics recorded yet.</p>
        )}
      </Card>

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
    </div>
  );
}
