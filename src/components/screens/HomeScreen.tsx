import React, { useEffect, useMemo } from 'react';
import {
  answerJoinRequest,
  answerNotifyQuestion,
  getAllOpenPairs,
  meOf,
  navTo,
  openAssistant,
  openGroup,
  openMoreSub,
  setRoute,
  useStore,
} from '../../store/evenlyStore';
import { askDevicePermission, devicePermission } from '../../lib/notify';
import { SPARK_PATH } from '../../utils/constants';
import { fmtDateLong, greeting } from '../../utils/format';
import { fmt, ledger, live, pairs } from '../../utils/ledger';
import {
  localDayKey,
  PLUS_PLANS,
  shouldShowDailyPlusPopup,
} from '../../utils/plus';
import { Avatar } from '../ui/Avatar';
import { Counter, DotGrid, SpotlightCard } from '../ui/MotionBits';
import {
  Card,
  ExpenseList,
  GroupList,
  Icon,
  JoinRequestsBanner,
  Modal,
  PlusCard,
  ProgressRow,
  SectionTitle,
  Title,
} from '../ui/Shared';

const PLUS_DAILY_POP_KEY = 'evenly_plus_daily_pop_v1';

function dailyPopStorageKey(userId: string | null): string {
  return `${PLUS_DAILY_POP_KEY}:${userId || 'anon'}`;
}

function readLastDailyPopDay(userId: string | null): string | null {
  try {
    return localStorage.getItem(dailyPopStorageKey(userId));
  } catch {
    return null;
  }
}

function markDailyPopShown(userId: string | null): void {
  try {
    localStorage.setItem(dailyPopStorageKey(userId), localDayKey());
  } catch {
    // ignore storage errors
  }
}

export function HomeScreen() {
  const { data, route, requests, isAnonymous, plusDemo, userId } = useStore();
  const now = Date.now();

  useEffect(() => {
    if (route.showPlusPop) return;
    if (shouldShowDailyPlusPopup(readLastDailyPopDay(userId), plusDemo.active)) {
      markDailyPopShown(userId);
      setRoute({ showPlusPop: true });
    }
  }, [userId, plusDemo.active]);

  const summary = useMemo(() => {
    let owedToMe = 0;
    let iOwe = 0;
    let overdueCount = 0;
    let pendingCount = 0;
    let completedCount = 0;

    data.groups.forEach((g) => {
      const me = meOf(g);
      pairs(g, me, now).forEach((p) => {
        if (p.net > 0) owedToMe += p.net;
        if (p.net < 0) iOwe += Math.abs(p.net);
        if (p.state === 'overdue') overdueCount++;
        if (p.net !== 0 || p.inClaim > 0 || p.outClaim > 0) pendingCount++;
      });
      completedCount += g.settlements.filter((s) => s.status === 'confirmed').length;
    });

    return {
      owedToMe,
      iOwe,
      overall: owedToMe - iOwe,
      overdueCount,
      pendingCount,
      completedCount,
    };
  }, [data.groups, now]);

  const openPairs = useMemo(() => {
    return getAllOpenPairs(now).sort((a, b) => {
      const rank = { overdue: 0, soon: 1, open: 2, even: 3 };
      return rank[a.p.state] - rank[b.p.state] || b.p.days - a.p.days;
    });
  }, [data.groups, now]);

  const suggested = useMemo(() => {
    const claim = openPairs.find((x) => x.p.inClaim > 0);
    if (claim) {
      return {
        label: 'Waiting for your confirmation',
        body: `${claim.p.name} marked ${fmt(claim.p.inClaim)} as paid in ${claim.g.name}. Confirm it to update both balances.`,
        cta: 'Review & confirm',
        onClick: () => openGroup(claim.g.id),
      };
    }
    const payLate = openPairs.find((x) => x.p.net < 0 && x.p.state === 'overdue');
    if (payLate) {
      return {
        label: 'Past 7-day settlement window',
        body: `You owe ${payLate.p.name} ${fmt(Math.abs(payLate.p.net))} in ${payLate.g.name} (started ${payLate.p.days} days ago).`,
        cta: 'Mark as paid',
        onClick: () => openGroup(payLate.g.id),
      };
    }
    const remindLate = openPairs.find((x) => x.p.net > 0 && x.p.state === 'overdue');
    if (remindLate) {
      return {
        label: 'Friendly follow-up ready',
        body: `${remindLate.p.name} still owes you ${fmt(remindLate.p.net)} in ${remindLate.g.name} after ${remindLate.p.days} days.`,
        cta: 'Draft a polite reminder',
        onClick: () => openAssistant('remind', remindLate.g.id, remindLate.p.other),
      };
    }
    const oweOpen = openPairs.find((x) => x.p.net < 0);
    if (oweOpen) {
      return {
        label: 'Open balance within 7 days',
        body: `You owe ${oweOpen.p.name} ${fmt(Math.abs(oweOpen.p.net))} in ${oweOpen.g.name}.`,
        cta: 'Open group balance',
        onClick: () => openGroup(oweOpen.g.id),
      };
    }
    const owedOpen = openPairs.find((x) => x.p.net > 0);
    if (owedOpen) {
      return {
        label: 'Owed to you',
        body: `${owedOpen.p.name} owes you ${fmt(owedOpen.p.net)} in ${owedOpen.g.name}.`,
        cta: 'Write a friendly reminder',
        onClick: () => openAssistant('remind', owedOpen.g.id, owedOpen.p.other),
      };
    }
    return {
      label: 'All settled up',
      body: 'Everything is clear right now. Ask the assistant for a quick summary or add a new expense.',
      cta: 'Ask the assistant',
      onClick: () => openAssistant('ask'),
    };
  }, [openPairs]);

  const recentExpenses = useMemo(() => {
    const out: Array<{ g: (typeof data.groups)[0]; e: (typeof data.groups)[0]['expenses'][0] }> = [];
    data.groups.forEach((g) => {
      live(g).forEach((e) => out.push({ g, e }));
    });
    return out.sort((a, b) => b.e.at - a.e.at).slice(0, 4);
  }, [data.groups]);

  const groupNet = (g: (typeof data.groups)[0]) => {
    const led = ledger(g);
    const me = meOf(g);
    return g.members.reduce((sum, m) => (m.id === me ? sum : sum + led.net(m.id, me)), 0);
  };

  return (
    <div className="stack">
      <div className="head" style={{ alignItems: 'center' }}>
        <div>
          <p className="eyebrow">{fmtDateLong(now)}</p>
          <Title text={`${greeting()}, ${data.profile.name || 'friend'}`} />
        </div>
        <button
          type="button"
          className="avbtn"
          aria-label="Edit profile and avatar"
          onClick={() => openMoreSub('settings')}
        >
          <Avatar avatar={data.profile.avatar} name={data.profile.name} size="lg" />
        </button>
      </div>

      <JoinRequestsBanner
        requests={requests}
        groups={data.groups}
        onAccept={(r, memberId) => void answerJoinRequest(r.id, true, memberId)}
        onDecline={(r) => void answerJoinRequest(r.id, false)}
      />

      {!data.profile.askedNotify && devicePermission() === 'default' ? (
        <Card className="sage stack">
          <strong>Want to know when a friend adds or settles something?</strong>
          <p className="small muted">
            Evenly can show a notification on this device. You can change this in Settings at any time.
          </p>
          <div className="acts">
            <button type="button" className="btn sm" onClick={() => void askDevicePermission().then(answerNotifyQuestion)}>
              Turn on
            </button>
            <button type="button" className="btn ghost sm" onClick={answerNotifyQuestion}>
              Not now
            </button>
          </div>
        </Card>
      ) : null}

      {isAnonymous ? (
        <div className="banner">
          <strong>Saved only in this browser.</strong>{' '}
          <button type="button" className="link" onClick={() => openMoreSub('settings')}>
            Add an email &amp; password in Settings
          </button>{' '}
          to sync across devices.
        </div>
      ) : null}

      <div className="bento">
        <div className={`hero span2 ${summary.overdueCount > 0 ? 'late' : ''}`}>
          <DotGrid className="dotsbg" />
          <div className="eyebrow">
            {summary.overall > 0
              ? 'You are owed overall'
              : summary.overall < 0
                ? 'You owe overall'
                : 'All even across groups'}
          </div>
          <div className="fig">
            <Counter value={Math.abs(summary.overall)} />
          </div>
          {summary.overdueCount > 0 ? (
            <p className="small" style={{ color: '#f7d9c4', marginBottom: 10 }}>
              {summary.overdueCount} balance{summary.overdueCount === 1 ? ' is' : 's are'} past 7 days
            </p>
          ) : null}
          <div
            className="line"
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: '1px solid rgba(255,255,255,0.18)',
              alignItems: 'flex-end',
            }}
          >
            <div>
              <span className="small" style={{ opacity: 0.8, display: 'block' }}>
                Owed to you
              </span>
              <strong className="num" style={{ fontSize: 19 }}>
                {fmt(summary.owedToMe)}
              </strong>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span className="small" style={{ opacity: 0.8, display: 'block' }}>
                You owe
              </span>
              <strong className="num" style={{ fontSize: 19 }}>
                {fmt(summary.iOwe)}
              </strong>
            </div>
          </div>
        </div>

        <SpotlightCard
          as="button"
          className="card tile"
          onClick={() => {
            setRoute({ settleFilter: 'pending', settleGroup: 'all' });
            navTo('settle');
          }}
        >
          <span className="eyebrow">Pending</span>
          <div className="v num">{summary.pendingCount}</div>
          <span className="small muted">balances to clear</span>
        </SpotlightCard>

        <SpotlightCard
          as="button"
          className="card tile"
          onClick={() => {
            setRoute({ settleFilter: 'completed', settleGroup: 'all' });
            navTo('settle');
          }}
        >
          <span className="eyebrow">Completed</span>
          <div className="v num">{summary.completedCount}</div>
          <span className="small muted">confirmed settlements</span>
        </SpotlightCard>

        <div className="span2">
          <PlusCard />
        </div>

        <Card className="ai span2 suggest">
          <div className="who" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Icon d={SPARK_PATH} size={16} />
            Suggested next step · {suggested.label}
          </div>
          <p>{suggested.body}</p>
          <div className="acts">
            <button type="button" className="btn sm" onClick={suggested.onClick}>
              {suggested.cta}
            </button>
          </div>
        </Card>
      </div>

      {openPairs.length ? (
        <Card spotlight>
          <SectionTitle
            right={
              <button type="button" className="link small" onClick={() => navTo('settle')}>
                See all →
              </button>
            }
          >
            7-day settlement progress
          </SectionTitle>
          <div className="list">
            {openPairs.slice(0, 3).map(({ g, p }) => (
              <ProgressRow key={`${g.id}-${p.other}`} group={g} pair={p} />
            ))}
          </div>
        </Card>
      ) : null}

      <div className="stack" style={{ gap: 10 }}>
        <SectionTitle
          right={
            <button type="button" className="link small" onClick={() => navTo('groups')}>
              All groups →
            </button>
          }
        >
          Active groups
        </SectionTitle>
        {data.groups.length ? (
          <GroupList groups={data.groups.slice(0, 3)} netOf={groupNet} />
        ) : (
          <Card>
            <p className="muted">No groups yet. Create your first group to start splitting bills with friends.</p>
          </Card>
        )}
      </div>

      {recentExpenses.length ? (
        <div className="stack" style={{ gap: 10 }}>
          <SectionTitle>Recent expenses</SectionTitle>
          <ExpenseList entries={recentExpenses} showGroup />
        </div>
      ) : null}

      {route.showPlusPop ? (
        <Modal
          title="Upgrade to Evenly Plus"
          onClose={() => {
            markDailyPopShown(userId);
            setRoute({ showPlusPop: false });
          }}
        >
          <p className="muted" style={{ margin: 0 }}>
            Unlock AI receipt scanning, item-wise splitting, personalized payment reminders, and smart
            settlement insights starting at {PLUS_PLANS.monthly.priceDisplay}{PLUS_PLANS.monthly.cadence} (or{' '}
            {PLUS_PLANS.yearly.priceDisplay}{PLUS_PLANS.yearly.cadence}).
          </p>
          <div className="acts">
            <button
              type="button"
              className="btn wide"
              onClick={() => {
                markDailyPopShown(userId);
                setRoute({ showPlusPop: false });
                openMoreSub('plus');
              }}
            >
              Explore Evenly Plus
            </button>
            <button
              type="button"
              className="btn ghost wide"
              onClick={() => {
                markDailyPopShown(userId);
                setRoute({ showPlusPop: false });
              }}
            >
              Maybe later
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
