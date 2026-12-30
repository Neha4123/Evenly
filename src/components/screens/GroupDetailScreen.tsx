import React, { useMemo } from 'react';
import {
  effectiveIsAdmin,
  meOf,
  memberOf,
  navTo,
  openExpenseSheet,
  openMembersSheet,
  setActingAs,
  showMoreExpenses,
  undoConfirmation,
  useStore,
} from '../../store/evenlyStore';
import { fmtDate } from '../../utils/format';
import { fmt, ledger, pairs } from '../../utils/ledger';
import { Counter, DotGrid } from '../ui/MotionBits';
import {
  BalanceRow,
  Card,
  ExpenseList,
  SectionTitle,
  Title,
} from '../ui/Shared';

export function GroupDetailScreen({ groupId }: { groupId: string }) {
  const { data, route, samplePreviewActive } = useStore();
  const group = data.groups.find((g) => g.id === groupId);

  const stats = useMemo(() => {
    if (!group) return { net: 0, owedToMe: 0, iOwe: 0, hasLate: false, pairList: [] };
    const me = meOf(group);
    const led = ledger(group);
    let net = 0;
    let owedToMe = 0;
    let iOwe = 0;
    group.members.forEach((m) => {
      if (m.id === me) return;
      const v = led.net(m.id, me);
      net += v;
      if (v > 0) owedToMe += v;
      if (v < 0) iOwe += Math.abs(v);
    });
    const pairList = pairs(group, me);
    return {
      net,
      owedToMe,
      iOwe,
      hasLate: pairList.some((p) => p.state === 'overdue'),
      pairList,
    };
  }, [group]);

  if (!group) {
    return (
      <div className="stack">
        <button type="button" className="link" onClick={() => navTo('groups')}>
          ← All groups
        </button>
        <Card>
          <p className="muted">That group could not be found.</p>
        </Card>
      </div>
    );
  }

  const me = meOf(group);
  const sortedExpenses = group.expenses.slice().sort((a, b) => b.at - a.at);
  const shownExpenses = sortedExpenses.slice(0, route.groupLimit);
  const confirmed = group.settlements
    .filter((s) => s.status === 'confirmed')
    .slice()
    .sort((a, b) => (b.confirmedAt || b.at) - (a.confirmedAt || a.at));
  const sharedCount = group.members.filter((m) => m.uid).length;

  return (
    <div className="stack">
      <div className="head">
        <button type="button" className="link" onClick={() => navTo('groups')}>
          ← All groups
        </button>
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => openMembersSheet(group.id)}
        >
          People ({group.members.length})
        </button>
      </div>

      <Title text={group.name} />

      {effectiveIsAdmin() && samplePreviewActive && data.profile.demo && sharedCount <= 1 ? (
        <div className="card sage as">
          <label htmlFor="acting-as" className="small" style={{ fontWeight: 600 }}>
            Previewing as
          </label>
          <select
            id="acting-as"
            value={me}
            onChange={(e) => setActingAs(group.id, e.target.value)}
          >
            {group.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {sharedCount <= 1 ? (
        <div className="banner line" style={{ alignItems: 'center' }}>
          <span>Only you are using this group so far. Invite friends to share expenses live.</span>
          <button
            type="button"
            className="link small"
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => openMembersSheet(group.id)}
          >
            Invite →
          </button>
        </div>
      ) : null}

      <div className={`hero ${stats.hasLate ? 'late' : ''}`}>
        <DotGrid className="dotsbg" />
        <div className="eyebrow">
          {stats.net > 0
            ? 'You are owed in this group'
            : stats.net < 0
              ? 'You owe in this group'
              : 'All even in this group'}
        </div>
        <div className="fig">
          <Counter value={Math.abs(stats.net)} />
        </div>
        <div
          className="line small"
          style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.18)' }}
        >
          <span>Owed to you: {fmt(stats.owedToMe)}</span>
          <span>You owe: {fmt(stats.iOwe)}</span>
        </div>
      </div>

      <button
        type="button"
        className="btn wide"
        onClick={() => openExpenseSheet(group.id)}
      >
        + Add an expense
      </button>

      <Card className="stack">
        <SectionTitle>Between you and each person</SectionTitle>
        {stats.pairList.length ? (
          <div className="list">
            {stats.pairList.map((p) => (
              <BalanceRow key={p.other} group={group} pair={p} />
            ))}
          </div>
        ) : (
          <p className="muted small">Everyone is settled up right now.</p>
        )}
      </Card>

      <div className="stack" style={{ gap: 10 }}>
        <SectionTitle>Expense history ({sortedExpenses.length})</SectionTitle>
        {shownExpenses.length ? (
          <>
            <ExpenseList entries={shownExpenses.map((e) => ({ g: group, e }))} />
            {sortedExpenses.length > shownExpenses.length ? (
              <button
                type="button"
                className="btn ghost wide"
                onClick={showMoreExpenses}
              >
                Show more ({sortedExpenses.length - shownExpenses.length} left)
              </button>
            ) : null}
          </>
        ) : (
          <Card>
            <p className="muted small">No expenses yet. Tap “Add an expense” above.</p>
          </Card>
        )}
      </div>

      {confirmed.length ? (
        <Card className="stack">
          <SectionTitle>Confirmed payments</SectionTitle>
          <div className="list">
            {confirmed.map((s) => {
              const from = memberOf(group, s.from);
              const to = memberOf(group, s.to);
              const canUndo =
                s.to === me && s.confirmedAt && Date.now() - s.confirmedAt < 3600000;
              return (
                <div key={s.id} className="item">
                  <div className="line">
                    <div>
                      <strong>
                        {s.from === me ? 'You' : from.name} → {s.to === me ? 'You' : to.name}
                      </strong>
                      <div className="small muted">
                        {fmtDate(s.confirmedAt || s.at)}
                        {s.ageDays != null ? ` · day ${s.ageDays}` : ''}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <b className="num pos">{fmt(s.amount)}</b>
                      <div>
                        <span className={`chip ${s.within7 === false ? 'over' : 'done'}`}>
                          {s.within7 === false ? 'After 7 days' : 'Within 7 days'}
                        </span>
                      </div>
                    </div>
                  </div>
                  {canUndo ? (
                    <button
                      type="button"
                      className="link small"
                      style={{ justifySelf: 'start' }}
                      onClick={() => undoConfirmation(group.id, s.id)}
                    >
                      Not received after all
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
