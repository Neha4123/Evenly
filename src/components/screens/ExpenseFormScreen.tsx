import React, { useEffect, useMemo, useRef } from 'react';
import {
  changeDraftMode,
  closeSheet,
  meOf,
  patchDraft,
  reopenExpenseFromUrl,
  runAiParseExpense,
  runAiScanBill,
  saveExpenseDraft,
  switchDraftGroup,
  useStore,
} from '../../store/evenlyStore';
import type { ExpenseDraft, Group, SplitMode } from '../../types/evenly';
import { parseBillAmount } from '../../utils/bill';
import { SPLIT_COLORS } from '../../utils/constants';
import { uid } from '../../utils/format';
import { computeShares, fmt, itemShares, rupees, splitRest } from '../../utils/ledger';
import { Avatar } from '../ui/Avatar';
import { CATEGORIES } from '../../utils/categories';
import { RubberSegment } from '../ui/MotionBits';
import { CalcPad, Card, FieldError, SplitBar, Title } from '../ui/Shared';

const MODE_OPTIONS: Array<{ value: SplitMode; label: string }> = [
  { value: 'equal', label: 'Equally' },
  { value: 'exact', label: 'By amount' },
  { value: 'percent', label: 'By %' },
  { value: 'shares', label: 'By shares' },
  { value: 'items', label: 'By item' },
];

export function ExpenseFormScreen() {
  const { data, draft } = useStore();
  const group = draft ? data.groups.find((g) => g.id === draft.groupId) || data.groups[0] : undefined;
  const ready = Boolean(draft && group);

  // Drafts live in memory, so a refresh or a direct link arrives here without one.
  useEffect(() => {
    if (!ready) reopenExpenseFromUrl();
  }, [ready]);

  if (!draft || !group) return null;
  return <ExpenseForm draft={draft} group={group} />;
}

function ExpenseForm({ draft, group }: { draft: ExpenseDraft; group: Group }) {
  const { data, aiAvailable } = useStore();
  const billInputRef = useRef<HTMLInputElement>(null);

  const members = group.members.filter((m) => draft.parts[m.id] !== undefined);
  const { paise: total, error: amountError } = parseBillAmount(draft.amount);

  const preview = useMemo(() => {
    if (!total) return null;
    if (draft.mode === 'items') return itemShares(total, draft.items);
    const list = members.map((m) => ({
      id: m.id,
      on: Boolean(draft.parts[m.id]?.on),
      val: draft.parts[m.id]?.val || '',
    }));
    return computeShares(total, draft.mode, list);
  }, [total, draft.mode, draft.parts, draft.items, members]);

  const activeMembers = members.filter((m) => draft.parts[m.id]?.on);
  const barAmounts =
    preview?.shares
      ? activeMembers.map((m) => preview.shares![m.id] || 0)
      : activeMembers.map(() => 1);

  // A bill that only its payer shares changes no balance. That is allowed, but easily done by accident.
  const sharing = Object.entries(preview?.shares || {}).filter(([, v]) => v > 0).map(([id]) => id);
  const payer = members.find((m) => m.id === draft.paidBy);
  const payerAlone = Boolean(payer) && sharing.length === 1 && sharing[0] === draft.paidBy;

  const toggleMember = (id: string) => {
    const cur = draft.parts[id];
    patchDraft({
      parts: { ...draft.parts, [id]: { ...cur, on: !cur.on } },
      error: '',
    });
  };

  const setVal = (id: string, val: string) => {
    patchDraft({
      parts: { ...draft.parts, [id]: { ...draft.parts[id], val } },
      error: '',
    });
  };

  const nudge = (id: string, delta: number) => {
    const cur = parseFloat(draft.parts[id]?.val || (draft.mode === 'shares' ? '1' : '0')) || 0;
    const next = Math.max(0, Math.round((cur + delta) * 100) / 100);
    setVal(id, String(next));
  };

  const handleDragAdjust = (idx: number, leftPaise: number, rightPaise: number) => {
    const leftM = activeMembers[idx];
    const rightM = activeMembers[idx + 1];
    if (!leftM || !rightM || !total) return;

    if (draft.mode === 'exact' || draft.mode === 'equal') {
      const nextParts = { ...draft.parts };
      if (draft.mode === 'equal') {
        activeMembers.forEach((m) => {
          const amt = preview?.shares?.[m.id] || 0;
          nextParts[m.id] = { on: true, val: rupees(amt) };
        });
      }
      nextParts[leftM.id] = { on: true, val: rupees(leftPaise) };
      nextParts[rightM.id] = { on: true, val: rupees(rightPaise) };
      patchDraft({ mode: 'exact', parts: nextParts, error: '' });
    } else if (draft.mode === 'percent') {
      const nextParts = { ...draft.parts };
      nextParts[leftM.id] = { on: true, val: String(Math.round((leftPaise / total) * 10000) / 100) };
      nextParts[rightM.id] = { on: true, val: String(Math.round((rightPaise / total) * 10000) / 100) };
      patchDraft({ parts: nextParts, error: '' });
    }
  };

  // The message sits beside the amount, and a refused save brings that field into view.
  const amountRef = useRef<HTMLInputElement>(null);
  const showAmountError = draft.bad === 'amount' && Boolean(draft.error);
  useEffect(() => {
    if (showAmountError) amountRef.current?.focus();
  }, [showAmountError, draft.tries]);

  // Long amounts get smaller digits, so the whole number stays readable on a phone.
  const digits = draft.amount.length + 2;
  const amountFont =
    digits > 10 ? { fontSize: `max(16px, min(54px, ${120 / digits}vw, ${780 / digits}px))` } : undefined;

  const handleSplitRest = () => {
    if (amountError) {
      patchDraft({ error: amountError, bad: 'amount', tries: draft.tries + 1 });
      return;
    }
    const res = splitRest(
      total,
      members.map((m) => ({
        id: m.id,
        on: draft.parts[m.id].on,
        val: draft.parts[m.id].val,
      }))
    );
    if (res.error) {
      patchDraft({ error: res.error });
      return;
    }
    const nextParts = { ...draft.parts };
    Object.entries(res.vals || {}).forEach(([id, v]) => {
      nextParts[id] = { ...nextParts[id], val: v };
    });
    patchDraft({ parts: nextParts, error: '' });
  };

  const updateItem = (idx: number, patch: Partial<(typeof draft.items)[0]>) => {
    const next = draft.items.slice();
    next[idx] = { ...next[idx], ...patch };
    patchDraft({ items: next, error: '' });
  };

  return (
    <div className="sheet stack">
      <div className="sheettop">
        <Title text={draft.id ? 'Edit expense' : 'Add an expense'} focus={false} />
        <button type="button" className="closebtn" aria-label="Close" onClick={closeSheet}>
          <svg viewBox="0 0 24 24">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {!draft.id ? (
        <Card className="ai stack" style={{ gap: 10 }}>
          <div className="line" style={{ alignItems: 'center' }}>
            <span className="lab">Quick fill or scan a bill</span>
            {!aiAvailable ? (
              <span className="small muted">Server AI offline</span>
            ) : null}
          </div>
          <div className="askrow">
            <input
              type="text"
              value={draft.aiText}
              placeholder="e.g. Dinner ₹1200 paid by Asha"
              aria-label="Describe your expense"
              onChange={(e) => patchDraft({ aiText: e.target.value, aiError: '' })}
            />
            <button
              type="button"
              className="btn ghost sm"
              disabled={draft.aiBusy || !aiAvailable}
              onClick={() => void runAiParseExpense()}
            >
              {draft.aiBusy ? 'Reading…' : 'Fill'}
            </button>
          </div>
          <div className="acts">
            <input
              ref={billInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void runAiScanBill(file);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              className="btn ghost sm"
              disabled={draft.aiBusy || !aiAvailable}
              onClick={() => billInputRef.current?.click()}
            >
              Scan bill photo
            </button>
            <span className="small muted">JPEG, PNG or WebP · review before saving</span>
          </div>
          {draft.aiNote ? <p className="small pos" role="status">{draft.aiNote}</p> : null}
          {draft.aiError ? <FieldError message={draft.aiError} /> : null}
        </Card>
      ) : null}

      <Card className="total stack">
        <span className="lab">Total amount</span>
        <div style={amountFont}>
          <span>₹</span>
          <input
            ref={amountRef}
            type="text"
            autoComplete="off"
            aria-invalid={showAmountError}
            inputMode="decimal"
            value={draft.amount}
            placeholder="0"
            aria-label="Total amount in rupees"
            style={{ width: `${(draft.amount || '0').length + 0.3}ch` }}
            onChange={(e) => patchDraft({ amount: e.target.value, error: '', bad: '' })}
          />
        </div>
        {showAmountError ? <FieldError message={draft.error} /> : null}
        <button
          type="button"
          className="link small"
          onClick={() => patchDraft({ calcOpen: !draft.calcOpen, calcExpr: draft.amount })}
        >
          {draft.calcOpen ? 'Hide calculator' : 'Need a calculator?'}
        </button>
        {draft.calcOpen ? (
          <div style={{ width: '100%' }}>
            <CalcPad
              expr={draft.calcExpr}
              onChange={(calcExpr) => patchDraft({ calcExpr })}
              onUse={(val) => patchDraft({ amount: val, calcOpen: false, error: '', bad: '' })}
            />
          </div>
        ) : null}
      </Card>

      <Card className="stack">
        <div className="field">
          <label htmlFor="exp-desc">What was it for?</label>
          <input
            id="exp-desc"
            type="text"
            value={draft.desc}
            placeholder="e.g. Dinner, Cab, Groceries"
            onChange={(e) => patchDraft({ desc: e.target.value, error: '' })}
          />
        </div>

        <div className="field">
          <label htmlFor="exp-category">Category</label>
          <select id="exp-category" value={draft.category} onChange={(e) => patchDraft({ category: e.target.value })}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="pairs">
          {!draft.id && data.groups.length > 1 ? (
            <div className="field wide">
              <label htmlFor="exp-group">Group</label>
              <select
                id="exp-group"
                value={draft.groupId}
                onChange={(e) => switchDraftGroup(e.target.value)}
              >
                {data.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="exp-paidby">Who paid?</label>
            <select
              id="exp-paidby"
              value={draft.paidBy}
              onChange={(e) => patchDraft({ paidBy: e.target.value })}
            >
              {group.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="exp-date">Date</label>
            <input
              id="exp-date"
              type="date"
              value={draft.date}
              onChange={(e) => patchDraft({ date: e.target.value })}
            />
          </div>
        </div>
      </Card>

      <Card className="stack">
        <div className="lab">Split between</div>
        <RubberSegment
          options={MODE_OPTIONS}
          value={draft.mode}
          onChange={changeDraftMode}
          ariaLabel="Split mode"
        />

        {draft.mode !== 'items' ? (
          <>
            <div className="lab">Who was part of it?</div>
            <div className="faces">
              {members.map((m) => {
                const on = Boolean(draft.parts[m.id]?.on);
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggleMember(m.id)}
                  >
                    <Avatar avatar={m.avatar} name={m.name} />
                    <span>{m.name}</span>
                  </button>
                );
              })}
            </div>

            {activeMembers.length >= 2 && total > 0 && draft.mode !== 'shares' ? (
              <SplitBar
                members={activeMembers}
                amounts={barAmounts}
                onDragAdjust={handleDragAdjust}
              />
            ) : null}

            <div className="stack" style={{ gap: 6 }}>
              {activeMembers.map((m, i) => {
                const shareAmt = preview?.shares?.[m.id] || 0;
                return (
                  <div key={m.id} className="part2">
                    <i style={{ background: SPLIT_COLORS[i % SPLIT_COLORS.length] }} />
                    <div className="pname">
                      <strong>{m.name}</strong>
                      <span className="small muted num">{fmt(shareAmt)}</span>
                    </div>
                    {draft.mode === 'equal' ? (
                      <b className="num">{fmt(shareAmt)}</b>
                    ) : (
                      <>
                        <div className="pm">
                          <button
                            type="button"
                            aria-label={`Decrease ${m.name}`}
                            onClick={() => nudge(m.id, draft.mode === 'shares' ? -1 : draft.mode === 'percent' ? -5 : -50)}
                          >
                            −
                          </button>
                          <button
                            type="button"
                            aria-label={`Increase ${m.name}`}
                            onClick={() => nudge(m.id, draft.mode === 'shares' ? 1 : draft.mode === 'percent' ? 5 : 50)}
                          >
                            +
                          </button>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          value={draft.parts[m.id]?.val || ''}
                          placeholder={draft.mode === 'percent' ? '%' : draft.mode === 'shares' ? '1' : '0'}
                          aria-label={`${m.name} ${draft.mode}`}
                          onChange={(e) => setVal(m.id, e.target.value)}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {draft.mode === 'exact' ? (
              <div>
                <button type="button" className="link small" onClick={handleSplitRest}>
                  Split the rest equally
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            {draft.items.map((it, idx) => (
              <div key={it.id} className="panel">
                <div className="itemrow">
                  <input
                    type="text"
                    placeholder="Item name"
                    value={it.name}
                    onChange={(e) => updateItem(idx, { name: e.target.value })}
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    placeholder="₹"
                    value={it.price}
                    onChange={(e) => updateItem(idx, { price: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn ghost sm"
                    aria-label="Remove item"
                    onClick={() => {
                      const next = draft.items.filter((_, i) => i !== idx);
                      patchDraft({ items: next.length ? next : [{ id: uid(), name: '', price: '', who: members.map((m) => m.id) }] });
                    }}
                  >
                    ×
                  </button>
                </div>
                <div className="chips had">
                  {members.map((m) => {
                    const has = it.who.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="checkbox"
                        aria-checked={has}
                        onClick={() => {
                          const who = has ? it.who.filter((id) => id !== m.id) : [...it.who, m.id];
                          updateItem(idx, { who });
                        }}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <button
              type="button"
              className="btn ghost sm"
              onClick={() =>
                patchDraft({
                  items: [...draft.items, { id: uid(), name: '', price: '', who: members.map((m) => m.id) }],
                })
              }
            >
              + Add another item
            </button>
            <p className="small muted">
              Any difference between the item total and bill total (tax, tip, or discount) is split proportionally.
            </p>
          </div>
        )}

        {preview?.error ? <p className="small owe">{preview.error}</p> : null}
        {payerAlone ? (
          <p className="small" role="status">
            {members.length === 1
              ? 'You are the only person in this group, so nobody will owe you for this. Add your friends to the group first to split it.'
              : `Only ${payer!.id === meOf(group) ? 'you are' : `${payer!.name} is`} part of this, so nobody will owe anything. Choose who else was part of it above to split it.`}
          </p>
        ) : null}
      </Card>

      {showAmountError ? null : <FieldError message={draft.error} />}

      <div className="savebar">
        <button type="button" className="btn wide" onClick={saveExpenseDraft}>
          {draft.id ? 'Save changes' : 'Save expense'}
        </button>
      </div>
    </div>
  );
}
