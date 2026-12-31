import React, { useMemo } from 'react';
import {
  getAllOpenPairs,
  meOf,
  memberOf,
  setRoute,
  undoConfirmation,
  useStore,
} from '../../store/evenlyStore';
import { fmtDate } from '../../utils/format';
import { fmt } from '../../utils/ledger';
import { SIMULATED } from '../../utils/testing';
import { RubberSegment } from '../ui/MotionBits';
import { BalanceRow, Card, SectionTitle, Title } from '../ui/Shared';

export function SettlementsScreen() {
  const { data, route } = useStore();
  const now = Date.now();

  const openList = useMemo(() => {
    const all = getAllOpenPairs(now);
    return all
      .filter((x) => route.settleGroup === 'all' || x.g.id === route.settleGroup)
      .filter((x) => {
        if (route.settleFilter === 'completed') return false;
        if (route.settleFilter === 'overdue') return x.p.state === 'overdue';
        return true;
      })
      .sort((a, b) => {
        const rank = { overdue: 0, soon: 1, open: 2, even: 3 };
        return rank[a.p.state] - rank[b.p.state] || b.p.days - a.p.days;
      });
  }, [data.groups, route.settleFilter, route.settleGroup, now]);

  const completedList = useMemo(() => {
    const out: Array<{
      g: (typeof data.groups)[0];
      s: (typeof data.groups)[0]['settlements'][0];
    }> = [];
    if (route.settleFilter !== 'all' && route.settleFilter !== 'completed') return out;
    data.groups.forEach((g) => {
      if (route.settleGroup !== 'all' && g.id !== route.settleGroup) return;
      g.settlements
        .filter((s) => s.status === 'confirmed')
        .forEach((s) => out.push({ g, s }));
    });
    return out.sort(
      (a, b) => (b.s.confirmedAt || b.s.at) - (a.s.confirmedAt || a.s.at)
    );
  }, [data.groups, route.settleFilter, route.settleGroup]);

  return (
    <div className="stack">
      <Title text="Settle" />

      <RubberSegment
        ariaLabel="Filter settlements"
        value={route.settleFilter}
        onChange={(settleFilter) => setRoute({ settleFilter })}
        options={[
          { value: 'all', label: 'All' },
          { value: 'pending', label: 'Pending' },
          { value: 'overdue', label: 'Past 7 days' },
          { value: 'completed', label: 'Completed' },
        ]}
      />

      {data.groups.length > 1 ? (
        <div className="field">
          <label htmlFor="settle-grp">Group</label>
          <select
            id="settle-grp"
            value={route.settleGroup}
            onChange={(e) => setRoute({ settleGroup: e.target.value })}
          >
            <option value="all">All groups</option>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {route.settleFilter !== 'completed' ? (
        <Card className="stack">
          <SectionTitle>
            {route.settleFilter === 'overdue' ? 'Past 7 days' : 'Open balances'} ({openList.length})
          </SectionTitle>
          {openList.length ? (
            <div className="list">
              {openList.map(({ g, p }) => (
                <BalanceRow key={`${g.id}-${p.other}`} group={g} pair={p} showGroupLink />
              ))}
            </div>
          ) : (
            <p className="muted small">
              {route.settleFilter === 'overdue'
                ? 'Nothing is past 7 days. Nice work!'
                : 'No open balances here right now.'}
            </p>
          )}
        </Card>
      ) : null}

      {route.settleFilter === 'all' || route.settleFilter === 'completed' ? (
        <Card className="stack">
          <SectionTitle>Completed ({completedList.length})</SectionTitle>
          {completedList.length ? (
            <div className="list">
              {completedList.map(({ g, s }) => {
                const me = meOf(g);
                const from = memberOf(g, s.from);
                const to = memberOf(g, s.to);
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
                          {SIMULATED} · {g.name} · {fmtDate(s.confirmedAt || s.at)}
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
                        onClick={() => undoConfirmation(g.id, s.id)}
                      >
                        Take back confirmation
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted small">No simulated settlements confirmed yet.</p>
          )}
        </Card>
      ) : null}
    </div>
  );
}
