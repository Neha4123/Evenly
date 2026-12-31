import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createSampleData } from '../../data/sampleData';
import { generateAiReminder, scanBillWithAi } from '../../lib/ai';
import { saveItemizedReceiptExpense, useStore } from '../../store/evenlyStore';
import type { Group } from '../../types/evenly';
import { amountToAsk, checkAiReminder } from '../../utils/assistant';
import { uid, waUrl } from '../../utils/format';
import { DAY, fmt, pairs } from '../../utils/ledger';
import { reminderPayLine } from '../../utils/testing';
import {
  buildPersonalizedReminder,
  calculateItemWiseBreakdown,
  computeSmartInsights,
  createSampleReceipt,
  REMINDER_TONES,
  type ReceiptDraft,
  type ReceiptItem,
  type ReminderTone,
} from '../../utils/plus';
import { Counter, RubberSegment, ShimmerBlock, SpotlightCard } from '../ui/MotionBits';
import { Card, CopyButton, SectionTitle } from '../ui/Shared';

type FeatureTab = 'scan' | 'split' | 'remind' | 'insights';

const FEATURE_TABS: Array<{ value: FeatureTab; label: string }> = [
  { value: 'scan', label: 'Receipt AI' },
  { value: 'split', label: 'Item Split' },
  { value: 'remind', label: 'Reminders' },
  { value: 'insights', label: 'Insights' },
];

const PREVIEW_MEMBERS = [
  { id: 'asha', name: 'Asha' },
  { id: 'kabir', name: 'Kabir' },
  { id: 'meera', name: 'Meera' },
];

const MAX_FILE_BYTES = 3.5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function activeMembersOf(g?: Group): Array<{ id: string; name: string }> {
  if (!g) return PREVIEW_MEMBERS;
  const live = g.members.filter((m) => !m.inactive && !m.erased);
  return live.length ? live.map((m) => ({ id: m.id, name: m.name })) : PREVIEW_MEMBERS;
}

export function PlusFeaturesLab({
  unlocked,
  onRequestUpgrade,
  initialTab = 'scan',
}: {
  unlocked: boolean;
  onRequestUpgrade: () => void;
  initialTab?: FeatureTab;
}) {
  const { data, userId, aiAvailable } = useStore();
  const [tab, setTab] = useState<FeatureTab>(initialTab);

  // Pick a real group if unlocked & available, otherwise fall back cleanly to preview sample members
  const realGroups = unlocked ? data.groups : [];
  const [selectedGroupId, setSelectedGroupId] = useState<string>(realGroups[0]?.id || '');
  const activeGroup = useMemo(
    () => realGroups.find((g) => g.id === selectedGroupId) || realGroups[0] || undefined,
    [realGroups, selectedGroupId]
  );
  const members = useMemo(() => activeMembersOf(activeGroup), [activeGroup]);
  const memberName = (id: string) => members.find((m) => m.id === id)?.name || 'Friend';

  // ---- Receipt & Item-Wise State (shared seamlessly between Feature 1 & 2) ----
  const [receipt, setReceipt] = useState<ReceiptDraft>(() =>
    createSampleReceipt(members.map((m) => m.id))
  );
  const [scanBusy, setScanBusy] = useState(false);
  const [scanMsg, setScanMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [paidById, setPaidById] = useState<string>(members[0]?.id || 'asha');
  const [saveErr, setSaveErr] = useState('');

  const effectivePaidBy = members.some((m) => m.id === paidById) ? paidById : members[0].id;

  const handleGroupSwitch = (nextGroupId: string) => {
    setSelectedGroupId(nextGroupId);
    const nextGrp = realGroups.find((g) => g.id === nextGroupId);
    const nextMembers = activeMembersOf(nextGrp);
    const nextIds = nextMembers.map((m) => m.id);
    setPaidById(nextIds[0] || 'asha');
    setReceipt((prev) => ({
      ...prev,
      items: prev.items.map((it) => ({
        ...it,
        assignedTo: it.assignedTo.some((id) => nextIds.includes(id))
          ? it.assignedTo.filter((id) => nextIds.includes(id))
          : nextIds.slice(0, Math.min(2, nextIds.length)),
      })),
    }));
  };

  const handleUploadReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!unlocked) {
      onRequestUpgrade();
      return;
    }
    if (!ALLOWED_TYPES.has(file.type)) {
      setScanMsg({ kind: 'err', text: 'Please upload a JPEG, PNG, or WebP receipt image.' });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setScanMsg({ kind: 'err', text: 'Please use a receipt photo under 3.5 MB.' });
      return;
    }
    if (!aiAvailable) {
      setScanMsg({
        kind: 'err',
        text: 'Sign in with live server AI enabled to scan receipt photos, or enter items manually below.',
      });
      return;
    }
    setScanBusy(true);
    setScanMsg(null);
    try {
      const dataUrl = await readFileAsBase64(file);
      const res = await scanBillWithAi(
        dataUrl,
        file.type,
        members.map((m) => m.name)
      );
      const d = res.draft;
      const allIds = members.map((m) => m.id);
      const extractedItems: ReceiptItem[] =
        d.items && d.items.length > 0
          ? d.items.map((it) => ({
              id: uid(),
              name: it.name,
              qty: Math.max(1, Math.floor(it.qty || 1)),
              priceRs: Number(it.price) || 0,
              assignedTo: allIds,
            }))
          : [
              {
                id: uid(),
                name: d.desc || 'Receipt total',
                qty: 1,
                priceRs: Number(d.amount) || 0,
                assignedTo: allIds,
              },
            ];
      setReceipt({
        merchant: d.merchant || d.desc || 'Scanned receipt',
        date: d.date || new Date().toISOString().slice(0, 10),
        items: extractedItems,
        taxRs: Math.max(0, Number(d.tax) || 0),
        serviceChargeRs: Math.max(0, Number(d.serviceCharge) || 0),
        notes: d.notes || 'Extracted by AI — please review and correct before saving.',
      });
      setScanMsg({
        kind: 'ok',
        text: 'Receipt scanned! Review and edit any line below, then send it to Item Split.',
      });
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'Could not scan that photo right now.';
      setScanMsg({
        kind: 'err',
        text: `${msg} You can still edit the fields below or load the sample receipt.`,
      });
    } finally {
      setScanBusy(false);
    }
  };

  const updateItem = (id: string, patch: Partial<ReceiptItem>) => {
    setReceipt((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const toggleItemMember = (itemId: string, memberId: string) => {
    setReceipt((prev) => ({
      ...prev,
      items: prev.items.map((it) => {
        if (it.id !== itemId) return it;
        const exists = it.assignedTo.includes(memberId);
        return {
          ...it,
          assignedTo: exists
            ? it.assignedTo.filter((x) => x !== memberId)
            : [...it.assignedTo, memberId],
        };
      }),
    }));
  };

  const itemBreakdown = useMemo(
    () => calculateItemWiseBreakdown(receipt, members.map((m) => m.id)),
    [receipt, members]
  );

  const handleSaveSplit = () => {
    setSaveErr('');
    if (!unlocked) {
      onRequestUpgrade();
      return;
    }
    if (!activeGroup) {
      setSaveErr('Create a group first in the Groups tab to save this expense.');
      return;
    }
    if (itemBreakdown.unassignedItems.length > 0) {
      setSaveErr(`Assign every item first: ${itemBreakdown.unassignedItems.join(', ')}.`);
      return;
    }
    const res = saveItemizedReceiptExpense({
      groupId: activeGroup.id,
      desc: receipt.merchant || 'Itemized receipt',
      paidBy: effectivePaidBy,
      date: receipt.date,
      sharesPaise: itemBreakdown.sharesPaise,
    });
    if (!res.ok) setSaveErr(res.error || 'Could not save expense.');
  };

  // ---- Feature 3: Personalized AI Reminders ----
  const remindCandidates = useMemo(() => {
    if (unlocked && data.groups.length > 0) {
      const realList: Array<{
        key: string;
        groupName: string;
        friendName: string;
        phone: string;
        amountPaise: number;
        daysOpen: number;
        state: 'open' | 'soon' | 'overdue';
      }> = [];
      for (const g of data.groups) {
        const me = g.members.find((m) => m.uid === userId)?.id || g.me;
        for (const p of pairs(g, me, Date.now())) {
          const due = amountToAsk(p);
          if (due <= 0) continue;
          const m = g.members.find((x) => x.id === p.other);
          realList.push({
            key: `${g.id}:${p.other}`,
            groupName: g.name,
            friendName: p.name,
            phone: m?.phone || '',
            amountPaise: due,
            daysOpen: p.days,
            state: p.state === 'overdue' ? 'overdue' : p.state === 'soon' ? 'soon' : 'open',
          });
        }
      }
      if (realList.length > 0) return realList;
    }
    return [
      {
        key: 'sample:kabir',
        groupName: 'Goa Weekend',
        friendName: 'Kabir',
        phone: '9876543210',
        amountPaise: 145000,
        daysOpen: 9,
        state: 'overdue' as const,
      },
      {
        key: 'sample:meera',
        groupName: 'Flat 4B',
        friendName: 'Meera',
        phone: '9876501234',
        amountPaise: 62000,
        daysOpen: 5,
        state: 'soon' as const,
      },
    ];
  }, [unlocked, data.groups, userId]);

  const [remindKey, setRemindKey] = useState(remindCandidates[0].key);
  const [tone, setTone] = useState<ReminderTone>('friendly');
  const activeCandidate =
    remindCandidates.find((c) => c.key === remindKey) || remindCandidates[0];
  const [draftMsg, setDraftMsg] = useState(() =>
    buildPersonalizedReminder({
      friendName: activeCandidate.friendName,
      groupName: activeCandidate.groupName,
      amountPaise: activeCandidate.amountPaise,
      daysOpen: activeCandidate.daysOpen,
      tone: 'friendly',
      senderName: data.profile.name || 'Asha',
      upiId: data.profile.upi || '',
    })
  );
  const [remindBusy, setRemindBusy] = useState(false);
  const remindIsSample = activeCandidate.key.startsWith('sample:');
  // Which person and tone the message is for right now, so a late AI answer for someone else is dropped.
  const wantedReminder = useRef('');
  wantedReminder.current = `${activeCandidate.key}|${tone}`;

  const rebuildLocalReminder = (nextCand = activeCandidate, nextTone = tone) => {
    setDraftMsg(
      buildPersonalizedReminder({
        friendName: nextCand.friendName,
        groupName: nextCand.groupName,
        amountPaise: nextCand.amountPaise,
        daysOpen: nextCand.daysOpen,
        tone: nextTone,
        senderName: data.profile.name || 'Asha',
        upiId: data.profile.upi || '',
      })
    );
  };

  useEffect(() => {
    if (!remindCandidates.some((c) => c.key === remindKey)) {
      const nextCand = remindCandidates[0];
      setRemindKey(nextCand.key);
      rebuildLocalReminder(nextCand, tone);
    }
  }, [remindCandidates, remindKey]);

  const handleGenerateAiReminder = async () => {
    if (!unlocked) {
      onRequestUpgrade();
      return;
    }
    const wanted = wantedReminder.current;
    setRemindBusy(true);
    try {
      if (aiAvailable && !remindIsSample) {
        const res = await generateAiReminder({
          group: activeCandidate.groupName,
          to: activeCandidate.friendName,
          from: data.profile.name || 'Me',
          amount: fmt(activeCandidate.amountPaise),
          days: activeCandidate.daysOpen,
          state: activeCandidate.state,
          tone,
        });
        if (wantedReminder.current !== wanted) return;
        if (!checkAiReminder(res.text, { name: activeCandidate.friendName, paise: activeCandidate.amountPaise, days: activeCandidate.daysOpen, group: activeCandidate.groupName })) {
          rebuildLocalReminder(activeCandidate, tone);
          return;
        }
        setDraftMsg(`${res.text}${reminderPayLine(data.profile.upi)}`);
      } else {
        rebuildLocalReminder(activeCandidate, tone);
      }
    } catch {
      if (wantedReminder.current === wanted) rebuildLocalReminder(activeCandidate, tone);
    } finally {
      setRemindBusy(false);
    }
  };

  const safeWaHref = remindIsSample ? '' : waUrl(activeCandidate.phone, draftMsg);

  // ---- Feature 4: Smart Settlement Insights ----
  const insightsSource = useMemo(() => {
    if (unlocked && data.groups.some((g) => g.expenses.length > 0)) {
      return { groups: data.groups, isSample: false };
    }
    const sample = createSampleData(Date.now());
    return { groups: sample.groups, isSample: true };
  }, [unlocked, data.groups]);

  const insights = useMemo(
    () =>
      computeSmartInsights(
        insightsSource.groups,
        (g) => (insightsSource.isSample ? g.me : g.members.find((m) => m.uid === userId)?.id || g.me),
        Date.now()
      ),
    [insightsSource, userId]
  );

  const maxGroupOpen = Math.max(
    1,
    ...insights.groupTrends.map((t) => t.openPaise)
  );

  const lockBanner = !unlocked ? (
    <div className="plus-lock-bar">
      <div>
        <strong>Interactive Free Preview</strong>
        <span className="small muted" style={{ display: 'block' }}>
          Exploring with sample data. Activate Demo Plus to unlock live AI scanning, saving, and your real group insights.
        </span>
      </div>
      <button type="button" className="btn sm" onClick={onRequestUpgrade}>
        Upgrade to Plus
      </button>
    </div>
  ) : null;

  return (
    <Card className="stack">
      <div className="head">
        <div>
          <SectionTitle>
            {unlocked ? 'Your 4 Evenly Plus tools' : 'Preview the 4 Plus features'}
          </SectionTitle>
          <p className="small muted">
            {unlocked
              ? 'Demo Plus is active — try scanning receipts, splitting items, drafting reminders, and exploring live insights.'
              : 'Try interactive previews below with sample data before activating Plus Demo.'}
          </p>
        </div>
        <span className={unlocked ? 'plus-badge' : 'plus-badge plus-badge--muted'}>
          {unlocked ? 'Plus Demo Unlocked' : 'Preview'}
        </span>
      </div>

      <RubberSegment
        options={FEATURE_TABS}
        value={tab}
        onChange={setTab}
        ariaLabel="Explore Evenly Plus features"
        className="seg"
      />

      {lockBanner}

      {/* ---- TAB 1: AI RECEIPT SCANNING ---- */}
      {tab === 'scan' ? (
        <div className="stack">
          <div className="acts">
            {unlocked ? (
              <label className={`btn ${scanBusy ? 'off' : ''}`}>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="hidefile"
                  disabled={scanBusy}
                  onChange={(e) => void handleUploadReceipt(e)}
                />
                {scanBusy ? 'Scanning receipt…' : 'Upload / capture receipt'}
              </label>
            ) : (
              <button type="button" className="btn" onClick={onRequestUpgrade}>
                🔒 Upload receipt (Plus)
              </button>
            )}
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                setReceipt(createSampleReceipt(members.map((m) => m.id)));
                setScanMsg({ kind: 'ok', text: 'Sample restaurant receipt loaded — review or edit below.' });
              }}
            >
              Load sample receipt
            </button>
          </div>

          {scanBusy ? <ShimmerBlock height={88} radius={16} /> : null}
          {scanMsg ? (
            <div className={scanMsg.kind === 'err' ? 'err small' : 'ok small'} role="status">
              <span>{scanMsg.text}</span>
            </div>
          ) : null}

          <div className="pairs">
            <div className="field">
              <label htmlFor="rc-merchant">Merchant name</label>
              <input
                id="rc-merchant"
                type="text"
                value={receipt.merchant}
                onChange={(e) => setReceipt((p) => ({ ...p, merchant: e.target.value }))}
                placeholder="Restaurant or store"
              />
            </div>
            <div className="field">
              <label htmlFor="rc-date">Date</label>
              <input
                id="rc-date"
                type="date"
                value={receipt.date}
                onChange={(e) => setReceipt((p) => ({ ...p, date: e.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="rc-tax">Taxes / GST (₹)</label>
              <input
                id="rc-tax"
                type="number"
                min="0"
                step="0.01"
                value={receipt.taxRs}
                onChange={(e) => setReceipt((p) => ({ ...p, taxRs: Math.max(0, Number(e.target.value) || 0) }))}
              />
            </div>
            <div className="field">
              <label htmlFor="rc-svc">Service charge (₹)</label>
              <input
                id="rc-svc"
                type="number"
                min="0"
                step="0.01"
                value={receipt.serviceChargeRs}
                onChange={(e) =>
                  setReceipt((p) => ({ ...p, serviceChargeRs: Math.max(0, Number(e.target.value) || 0) }))
                }
              />
            </div>
          </div>

          <div className="stack" style={{ gap: 8 }}>
            <div className="line small">
              <strong className="muted">Extracted items</strong>
              <button
                type="button"
                className="link small"
                onClick={() =>
                  setReceipt((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      { id: uid(), name: 'New item', qty: 1, priceRs: 100, assignedTo: members.map((m) => m.id) },
                    ],
                  }))
                }
              >
                + Add item
              </button>
            </div>
            {receipt.items.map((it) => (
              <div key={it.id} className="rc-item-row">
                <input
                  type="text"
                  aria-label="Item name"
                  value={it.name}
                  onChange={(e) => updateItem(it.id, { name: e.target.value })}
                  placeholder="Item"
                />
                <input
                  type="number"
                  aria-label="Quantity"
                  min="1"
                  max="99"
                  value={it.qty}
                  onChange={(e) => updateItem(it.id, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                />
                <input
                  type="number"
                  aria-label="Line price in rupees"
                  min="0"
                  step="0.01"
                  value={it.priceRs}
                  onChange={(e) => updateItem(it.id, { priceRs: Math.max(0, Number(e.target.value) || 0) })}
                />
                <button
                  type="button"
                  className="btn ghost sm"
                  aria-label={`Remove ${it.name}`}
                  onClick={() =>
                    setReceipt((p) => ({
                      ...p,
                      items: p.items.filter((row) => row.id !== it.id),
                    }))
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </div>

          <div className="panel">
            <div className="line small">
              <span className="muted">Items subtotal</span>
              <span className="num">{fmt(itemBreakdown.itemsSubtotalPaise)}</span>
            </div>
            <div className="line small">
              <span className="muted">Taxes + service charge</span>
              <span className="num">{fmt(itemBreakdown.taxPaise + itemBreakdown.servicePaise)}</span>
            </div>
            <div className="line" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
              <strong>Reviewed total</strong>
              <b className="num pos">{fmt(itemBreakdown.grandTotalPaise)}</b>
            </div>
          </div>

          <button type="button" className="btn wide" onClick={() => setTab('split')}>
            Continue to AI Item-Wise Split →
          </button>
        </div>
      ) : null}

      {/* ---- TAB 2: AI ITEM-WISE EXPENSE SPLITTING ---- */}
      {tab === 'split' ? (
        <div className="stack">
          {unlocked && realGroups.length > 0 ? (
            <div className="pairs">
              <div className="field">
                <label htmlFor="sp-group">Save to group</label>
                <select
                  id="sp-group"
                  value={activeGroup?.id || ''}
                  onChange={(e) => handleGroupSwitch(e.target.value)}
                >
                  {realGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="sp-paidby">Paid by</label>
                <select
                  id="sp-paidby"
                  value={effectivePaidBy}
                  onChange={(e) => setPaidById(e.target.value)}
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div className="stack" style={{ gap: 10 }}>
            {receipt.items.map((it) => (
              <div key={it.id} className="panel" style={{ gap: 8 }}>
                <div className="line">
                  <strong>
                    {it.name || 'Item'} {it.qty > 1 ? `×${it.qty}` : ''}
                  </strong>
                  <b className="num">{fmt(Math.round((Number(it.priceRs) || 0) * 100))}</b>
                </div>
                <div className="chips had" role="group" aria-label={`Who shared ${it.name}`}>
                  {members.map((m) => {
                    const checked = it.assignedTo.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        aria-checked={checked}
                        role="checkbox"
                        onClick={() => toggleItemMember(it.id, m.id)}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="panel">
            <strong className="small">Itemized breakdown (incl. shared tax &amp; service charge)</strong>
            {itemBreakdown.unassignedItems.length > 0 ? (
              <p className="small owe">
                Assign at least one friend to: {itemBreakdown.unassignedItems.join(', ')}
              </p>
            ) : null}
            <table className="table small">
              <tbody>
                {itemBreakdown.breakdown.map((row) => (
                  <tr key={row.memberId}>
                    <td>
                      <strong>{memberName(row.memberId)}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        Items {fmt(row.itemsPaise)} + Tax {fmt(row.taxPaise)} + Service {fmt(row.servicePaise)}
                      </div>
                    </td>
                    <td className="num pos">{fmt(row.totalPaise)}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Total reconciled</strong>
                  </td>
                  <td className="num">{fmt(itemBreakdown.grandTotalPaise)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {saveErr ? <div className="err small">{saveErr}</div> : null}

          <button type="button" className="btn wide" onClick={handleSaveSplit}>
            {unlocked ? 'Confirm & save expense to group' : '🔒 Upgrade to Plus to save this split'}
          </button>
          {unlocked ? null : (
            <p className="small muted">
              Splitting by items you type yourself is free. Open “Add an expense” and choose “By item”.
            </p>
          )}
        </div>
      ) : null}

      {/* ---- TAB 3: AI-PERSONALIZED PAYMENT REMINDERS ---- */}
      {tab === 'remind' ? (
        <div className="stack">
          {remindIsSample ? (
            <div className="banner small">
              These are example people, not your friends. {unlocked ? 'Nobody owes you money right now.' : 'Activate Demo Plus to use your own balances.'}
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="rm-target">Open balance</label>
            <select
              id="rm-target"
              value={activeCandidate.key}
              onChange={(e) => {
                const next = remindCandidates.find((c) => c.key === e.target.value) || remindCandidates[0];
                setRemindKey(next.key);
                rebuildLocalReminder(next, tone);
              }}
            >
              {remindCandidates.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.friendName} · {fmt(c.amountPaise)} · {c.groupName} ({c.daysOpen}d)
                </option>
              ))}
            </select>
          </div>

          <div className="stack" style={{ gap: 6 }}>
            <span className="lab">Reminder tone</span>
            <RubberSegment
              options={REMINDER_TONES.map((t) => ({ value: t.value, label: t.label }))}
              value={tone}
              onChange={(nextTone) => {
                setTone(nextTone);
                rebuildLocalReminder(activeCandidate, nextTone);
              }}
              ariaLabel="Select reminder tone"
              className="seg"
            />
            <span className="small muted">
              {REMINDER_TONES.find((t) => t.value === tone)?.hint}
            </span>
          </div>

          <div className="acts">
            <button
              type="button"
              className="btn sm"
              disabled={remindBusy}
              onClick={() => void handleGenerateAiReminder()}
            >
              {remindBusy
                ? 'Drafting…'
                : unlocked
                  ? 'Generate with AI'
                  : '🔒 Generate with AI (Plus)'}
            </button>
          </div>

          <div className="field">
            <label htmlFor="rm-draft">Review &amp; edit before sending</label>
            <textarea
              id="rm-draft"
              rows={4}
              value={draftMsg}
              onChange={(e) => setDraftMsg(e.target.value)}
            />
          </div>

          <div className="wa">
            <div className="wabubble">{draftMsg}</div>
            <span className="wameta">WhatsApp preview · Never sent automatically</span>
          </div>

          <div className="acts">
            <CopyButton text={draftMsg} label="Copy message" />
            {safeWaHref ? (
              <a
                className="btn sm"
                href={safeWaHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                Share on WhatsApp
              </a>
            ) : null}
          </div>
          <p className="small muted">
            Evenly never sends reminders automatically. You review and approve every message before sharing.
          </p>
        </div>
      ) : null}

      {/* ---- TAB 4: SMART SETTLEMENT INSIGHTS ---- */}
      {tab === 'insights' ? (
        <div className="stack">
          {insightsSource.isSample ? (
            <div className="banner small">
              {unlocked
                ? 'Add a few group expenses to switch from sample insights to your live group data.'
                : 'Showing sample insights preview — Upgrade to Plus Demo to inspect your live groups.'}
            </div>
          ) : null}

          <div className="bento">
            <SpotlightCard className="card tile">
              <span className="eyebrow">Avg settlement</span>
              <div className="v num">
                {insights.avgSettlementDays !== null ? `${insights.avgSettlementDays}d` : '—'}
              </div>
              <span className="small muted">days to confirm</span>
            </SpotlightCard>
            <SpotlightCard className="card tile">
              <span className="eyebrow">Settled in 7 days</span>
              <div className="v num pos">
                {insights.settledWithin7Pct !== null ? `${insights.settledWithin7Pct}%` : '—'}
              </div>
              <span className="small muted">
                {insights.settledWithin7Count}/{insights.totalSettledLots} lots
              </span>
            </SpotlightCard>
            <SpotlightCard className="card tile">
              <span className="eyebrow">Overdue</span>
              <div className={`v num ${insights.overdueCount > 0 ? 'owe' : ''}`}>
                {insights.overdueCount}
              </div>
              <span className="small muted">{fmt(insights.overduePaise)}</span>
            </SpotlightCard>
            <SpotlightCard className="card tile">
              <span className="eyebrow">Outstanding</span>
              <div className="v num">
                <Counter value={insights.totalOutstandingPaise} />
              </div>
              <span className="small muted">total open balance</span>
            </SpotlightCard>
          </div>

          <div className="panel stack" style={{ gap: 10 }}>
            <strong className="small">Group-wise settlement trends</strong>
            {insights.groupTrends.map((t) => {
              const barPct = t.settledWithin7Pct ?? Math.round((1 - t.openPaise / maxGroupOpen) * 100);
              return (
                <div key={t.groupId} className="stack" style={{ gap: 4 }}>
                  <div className="line small">
                    <strong>{t.groupName}</strong>
                    <span className="muted num">
                      {t.settledWithin7Pct !== null ? `${t.settledWithin7Pct}% ≤7d` : 'In progress'} · Open {fmt(t.openPaise)}
                    </span>
                  </div>
                  <div className="plus-meter" aria-hidden="true">
                    <i style={{ width: `${Math.max(8, Math.min(100, barPct))}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="panel stack" style={{ gap: 8 }}>
            <strong className="small">Upcoming settlement deadlines</strong>
            {insights.upcomingDeadlines.length === 0 ? (
              <p className="small muted">All caught up — no upcoming deadlines right now.</p>
            ) : (
              insights.upcomingDeadlines.map((d) => (
                <div key={`${d.groupId}:${d.otherId}`} className="line small">
                  <span>
                    <strong>{d.otherName}</strong> · {d.groupName}
                    <span className="muted">
                      {' '}
                      ({d.state === 'overdue' ? `day ${d.daysOpen}, past 7d` : d.dueInDays <= 0 ? 'due today' : `due in ${d.dueInDays}d`})
                    </span>
                  </span>
                  <b className={`num ${d.netPaise >= 0 ? 'pos' : 'owe'}`}>
                    {d.netPaise >= 0 ? '+' : '−'}
                    {fmt(Math.abs(d.netPaise))}
                  </b>
                </div>
              ))
            )}
          </div>

          <div className="panel stack" style={{ gap: 8 }}>
            <strong className="small">Suggested actions to settle faster</strong>
            {insights.suggestedActions.map((a) => (
              <div key={a.title} className="line small" style={{ alignItems: 'flex-start' }}>
                <div>
                  <strong>{a.title}</strong>
                  <div className="muted" style={{ fontSize: 12.5 }}>{a.detail}</div>
                </div>
                <span className={`chip ${a.priority === 'high' ? 'over' : a.priority === 'medium' ? 'soon' : 'done'}`}>
                  {a.priority === 'high' ? 'Now' : a.priority === 'medium' ? 'Soon' : 'Good'}
                </span>
              </div>
            ))}
          </div>

          {/* Preserve reference to DAY cleanly if needed */}
          <span style={{ display: 'none' }}>{DAY}</span>
        </div>
      ) : null}
    </Card>
  );
}
