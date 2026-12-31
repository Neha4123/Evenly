import React, { useEffect, useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  effectiveIsAdmin,
  fetchAdminNotificationOverview,
  fetchPilotNumbers,
  fetchScoreboardTotals,
  navTo,
  retryNotificationEvent,
  useStore,
} from '../../store/evenlyStore';
import { fmtTimeAgo, pct } from '../../utils/format';
import { fmt, metrics } from '../../utils/ledger';
import type { PilotNumbers } from '../../types/evenly';
import { categoryLabel } from '../../utils/categories';
import { SpotlightCard } from '../ui/MotionBits';
import { Card, FieldError, ProfileBack, SectionTitle, Title } from '../ui/Shared';

function statusChipClass(status: string): string {
  if (status === 'delivered') return 'done';
  if (status === 'submitted') return 'part';
  if (status === 'failed') return 'over';
  if (status === 'pending') return 'soon';
  return 'plain';
}

const share = (part: number, whole: number) => (whole ? `${part} of ${whole} (${pct(part / whole)})` : '—');

/** Everyone in the pilot, administrators included. Totals only, never who. */
function PilotCard({ p }: { p: PilotNumbers }) {
  const used = (kind: string) => p.usage[kind] || 0;
  const asked = used('ai_answer') + used('ai_failed');
  const rows: Array<[string, string | number]> = [
    ['Registered users', p.users],
    ['New users, last 7 days', p.new_users],
    ['Active users, last 7 days', p.active_users],
    ['Activated: shared a bill with a friend', share(p.activated_users, p.users)],
    ['Groups created', p.groups],
    ['Invitations copied or shared', p.invites_shared],
    ['Requests to join, accepted', share(p.join_accepted, p.join_requests)],
    ['Expenses', p.expenses],
    ['Expense value', fmt(p.expense_value)],
    ['Payments waiting for confirmation', p.settlements_pending],
    ['Payments confirmed', p.settlements_done],
    ['Average days to settle', p.settlement_days ?? '—'],
    ['Settled within 7 days', share(p.settled_within7, p.settlements_done)],
    ['Reminders, all and last 7 days', `${p.reminders} and ${p.reminders_week}`],
    ['Live notifications opened', share(used('note_opened'), used('note_shown'))],
    ['Assistant questions answered by AI', share(used('ai_answer'), asked)],
    ['Changes that could not be saved', used('save_failed')],
    ['App errors', used('app_error')],
  ];
  const top = Object.entries(p.categories).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <Card className="stack">
      <SectionTitle>Everyone in numbers</SectionTitle>
      <p className="small muted">Totals for everyone, including your own test accounts.</p>
      <table className="table">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <td className="muted">{label}</td>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {top.length ? (
        <p className="small muted">Top categories: {top.map(([id, n]) => `${categoryLabel(id)} ${n}`).join(', ')}</p>
      ) : null}
    </Card>
  );
}

export function AnalyticsScreen() {
  const { data, scoreboard, notificationOverview, userId } = useStore();
  const isAdmin = effectiveIsAdmin();
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [pilot, setPilot] = useState<PilotNumbers | null>(null);
  const [retryMsg, setRetryMsg] = useState('');
  const [retryErr, setRetryErr] = useState('');

  useEffect(() => {
    if (isAdmin && isSupabaseConfigured) {
      void fetchScoreboardTotals();
      void fetchAdminNotificationOverview();
      void fetchPilotNumbers().then(setPilot);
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

  const handleRetry = async (eventId: string) => {
    setRetryMsg('');
    setRetryErr('');
    setRetryingId(eventId);
    try {
      const res = await retryNotificationEvent(eventId);
      if (!res.ok) setRetryErr(res.error);
      else setRetryMsg(`Retry processed (status: ${res.status || 'updated'}).`);
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />
      <Title text="Product analytics" focus={false} />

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

      {pilot ? <PilotCard p={pilot} /> : null}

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
        <SectionTitle
          right={
            isSupabaseConfigured ? (
              <button
                type="button"
                className="link small"
                onClick={() => void fetchAdminNotificationOverview()}
              >
                Refresh
              </button>
            ) : null
          }
        >
          Notification Overview
        </SectionTitle>
        <p className="small muted">
          Provider submissions and confirmed deliveries are tracked separately. Individual user emails and phone numbers are intentionally masked.
        </p>

        {!isSupabaseConfigured ? (
          <p className="small muted">
            Connect Supabase and apply <code>supabase/onboarding_notifications.sql</code> to see live registration and notification delivery metrics.
          </p>
        ) : !notificationOverview ? (
          <p className="small muted">
            No notification overview data available yet. Apply <code>supabase/onboarding_notifications.sql</code> in the Supabase SQL Editor to enable tracking.
          </p>
        ) : (
          <>
            <table className="table">
              <tbody>
                <tr>
                  <td className="muted">Total registered users</td>
                  <td>{notificationOverview.total_users}</td>
                </tr>
                <tr>
                  <td className="muted">Verified users</td>
                  <td>{notificationOverview.verified_users}</td>
                </tr>
                <tr>
                  <td className="muted">Pending email verifications</td>
                  <td>{notificationOverview.pending_verifications}</td>
                </tr>
                <tr>
                  <td className="muted">Welcome emails submitted to provider</td>
                  <td>{notificationOverview.welcome_emails_submitted}</td>
                </tr>
                <tr>
                  <td className="muted">Welcome emails confirmed delivered</td>
                  <td>{notificationOverview.welcome_emails_delivered}</td>
                </tr>
                <tr>
                  <td className="muted">Failed welcome emails</td>
                  <td className={notificationOverview.welcome_emails_failed > 0 ? 'owe' : ''}>
                    {notificationOverview.welcome_emails_failed}
                  </td>
                </tr>
                <tr>
                  <td className="muted">WhatsApp opt-in users</td>
                  <td>{notificationOverview.whatsapp_opt_in_users}</td>
                </tr>
                <tr>
                  <td className="muted">WhatsApp notifications submitted to provider</td>
                  <td>{notificationOverview.whatsapp_submitted}</td>
                </tr>
                <tr>
                  <td className="muted">WhatsApp notifications confirmed delivered</td>
                  <td>{notificationOverview.whatsapp_delivered}</td>
                </tr>
                <tr>
                  <td className="muted">Failed WhatsApp notifications</td>
                  <td className={notificationOverview.whatsapp_failed > 0 ? 'owe' : ''}>
                    {notificationOverview.whatsapp_failed}
                  </td>
                </tr>
              </tbody>
            </table>

            <FieldError message={retryErr} />
            {retryMsg ? (
              <p className="small pos" role="status">
                {retryMsg}
              </p>
            ) : null}

            <div className="stack" style={{ gap: 8 }}>
              <strong style={{ fontSize: 14 }}>Recent notification activity</strong>
              {!notificationOverview.recent_activity.length ? (
                <p className="small muted">No notification events recorded yet.</p>
              ) : (
                <div className="notif-table-wrap">
                  <table className="notif-table">
                    <thead>
                      <tr>
                        <th>User ref</th>
                        <th>Type</th>
                        <th>Status</th>
                        <th>Retries</th>
                        <th>Updated</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {notificationOverview.recent_activity.map((ev) => (
                        <tr key={ev.id}>
                          <td className="small num">{ev.user_ref}</td>
                          <td className="small">
                            {ev.notification_type.replace('_', ' ')}
                            {ev.error_message ? (
                              <div className="small owe" style={{ fontSize: 12 }}>
                                {ev.error_message}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span className={`chip ${statusChipClass(ev.status)}`}>
                              {ev.status}
                            </span>
                          </td>
                          <td className="small num">{ev.retry_count}</td>
                          <td className="small muted">
                            {ev.updated_at ? fmtTimeAgo(Date.parse(ev.updated_at)) : '—'}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {ev.status === 'failed' &&
                            (ev.notification_type === 'welcome_email' ||
                              ev.notification_type === 'welcome_whatsapp') ? (
                              <button
                                type="button"
                                className="btn ghost sm"
                                disabled={retryingId === ev.id}
                                onClick={() => void handleRetry(ev.id)}
                              >
                                {retryingId === ev.id ? 'Retrying…' : 'Retry'}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
