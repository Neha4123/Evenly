import React, { useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  cancelExpense,
  closeSheet,
  deleteExpense,
  meOf,
  memberOf,
  openExpenseSheet,
  toggleDisputeExpense,
  useStore,
} from '../../store/evenlyStore';
import { fmtDate, fmtExpenseDate } from '../../utils/format';
import { fmt } from '../../utils/ledger';
import { categoryLabel } from '../../utils/categories';
import { Card, SectionTitle, SharesList, Title } from '../ui/Shared';

const MODE_LABELS: Record<string, string> = {
  equal: 'Split equally',
  exact: 'By amount',
  percent: 'By percentage',
  shares: 'By shares',
  items: 'By item',
};

export function ExpenseDetailScreen({ groupId, expenseId }: { groupId: string; expenseId: string }) {
  const { data, userId } = useStore();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const group = data.groups.find((g) => g.id === groupId);
  const exp = group?.expenses.find((e) => e.id === expenseId);

  if (!group || !exp) {
    return (
      <div className="stack">
        <button type="button" className="link" onClick={closeSheet}>
          ← Back
        </button>
        <Card>
          <p className="muted">Expense not found.</p>
        </Card>
      </div>
    );
  }

  const me = meOf(group);
  const payer = memberOf(group, exp.paidBy);
  const adder = memberOf(group, exp.by || exp.paidBy);
  const isOwner = !isSupabaseConfigured || !userId || !group.owner || group.owner === userId;
  const canManage = isOwner || exp.paidBy === me || adder.id === me;
  const isShared = group.members.filter((m) => m.uid).length > 1;
  const myDisputed = Boolean(exp.disputed?.[me]);
  const hasMyShare = Boolean(exp.shares[me]);

  return (
    <div className="sheet stack">
      <div className="sheettop">
        <Title text={exp.desc} className={exp.cancelled ? 'gone' : ''} focus={false} />
        <button type="button" className="closebtn" aria-label="Close" onClick={closeSheet}>
          <svg viewBox="0 0 24 24">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <Card className="stack">
        <div className="big num">{fmt(exp.amount)}</div>
        <div className="acts">
          {exp.cancelled ? <span className="chip plain">Cancelled</span> : null}
          <span className="chip plain">{MODE_LABELS[exp.mode] || exp.mode}</span>
          {exp.category ? <span className="chip plain">{categoryLabel(exp.category)}</span> : null}
        </div>
        <table className="table">
          <tbody>
            <tr>
              <td className="muted">Paid by</td>
              <td>{exp.paidBy === me ? 'You' : payer.name}</td>
            </tr>
            <tr>
              <td className="muted">Expense date</td>
              <td>{fmtExpenseDate(exp)}</td>
            </tr>
            <tr>
              <td className="muted">Added by</td>
              <td>{adder.id === me ? 'You' : adder.name}</td>
            </tr>
            <tr>
              <td className="muted">Group</td>
              <td>{group.name}</td>
            </tr>
          </tbody>
        </table>
      </Card>

      <Card className="stack">
        <SectionTitle>Who owes what</SectionTitle>
        <SharesList group={group} expense={exp} />
      </Card>

      {(exp.history && exp.history.length > 0) || (exp.changes && exp.changes.length > 0) ? (
        <Card className="stack">
          <SectionTitle>Change history</SectionTitle>
          <div className="list">
            {(exp.changes || []).map((ch, idx) => (
              <div key={idx} className="item small">
                <div className="line">
                  <span>
                    {memberOf(group, ch.m).name}: {fmt(ch.was)} → {fmt(ch.became)}
                  </span>
                  <span className="muted">{fmtDate(ch.at)}</span>
                </div>
              </div>
            ))}
            {(exp.history || []).map((h, idx) => (
              <div key={`h-${idx}`} className="item small">
                <div className="line">
                  <span>
                    {memberOf(group, h.by).name} {h.what} this expense
                  </span>
                  <span className="muted">{fmtDate(h.at)}</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {!exp.cancelled ? (
        <div className="stack" style={{ gap: 10 }}>
          {isShared && hasMyShare && exp.paidBy !== me ? (
            <button
              type="button"
              className="btn ghost wide"
              onClick={() => toggleDisputeExpense(group.id, exp.id, true)}
            >
              This is wrong (dispute my share)
            </button>
          ) : null}
          {myDisputed ? (
            <button
              type="button"
              className="btn wide"
              onClick={() => toggleDisputeExpense(group.id, exp.id, false)}
            >
              It is right now
            </button>
          ) : null}

          {canManage ? (
            <>
              <button
                type="button"
                className="btn wide"
                onClick={() => openExpenseSheet(group.id, exp.id)}
              >
                Edit this expense
              </button>

              {!confirmCancel ? (
                <button
                  type="button"
                  className="btn ghost wide"
                  onClick={() => setConfirmCancel(true)}
                >
                  Cancel this expense
                </button>
              ) : (
                <div className="panel">
                  <p className="small">
                    Cancelling keeps a record in history and removes it from everyone’s balance.
                  </p>
                  <div className="acts">
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => cancelExpense(group.id, exp.id)}
                    >
                      Yes, cancel expense
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => setConfirmCancel(false)}
                    >
                      Keep it
                    </button>
                  </div>
                </div>
              )}

              {!confirmDelete ? (
                <button
                  type="button"
                  className="link small owe"
                  onClick={() => setConfirmDelete(true)}
                >
                  Remove this expense permanently
                </button>
              ) : (
                <div className="panel">
                  <p className="small owe">This removes the expense from the group immediately.</p>
                  <div className="acts">
                    <button
                      type="button"
                      className="btn sm"
                      style={{ background: 'var(--owe)', borderColor: 'var(--owe)', color: '#fff' }}
                      onClick={() => deleteExpense(group.id, exp.id)}
                    >
                      Remove permanently
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="small muted">
              Only the person who added or paid this expense (or the group owner) can edit or cancel it.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
