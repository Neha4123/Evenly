import React, { useEffect, useRef, useState } from 'react';
import { categoryLabel } from '../../utils/categories';
import {
  confirmSettlement,
  markPaid,
  meOf,
  memberOf,
  openAssistant,
  openExpenseDetail,
  openGroup,
  openMoreSub,
  recordReceived,
  rejectSettlement,
  togglePref,
  undoConfirmation,
  withdrawSettlement,
} from '../../store/evenlyStore';
import type { Expense, Group, JoinRequest, Member, PairSummary } from '../../types/evenly';
import { SPLIT_COLORS, STATUS_META } from '../../utils/constants';
import {
  fmtDate,
  fmtExpenseDate,
  peopleCount,
  plural,
  prefOn,
  waPhone,
} from '../../utils/format';
import { calc, DAY, dueWhen, fmt, live, lots, remainingToPay, toPaise } from '../../utils/ledger';
import { requirePhone } from '../../utils/onboarding';
import { PAID_ASK } from '../../utils/testing';
import { Avatar } from './Avatar';
import { askDevicePermission, devicePermission, playChime } from '../../lib/notify';
import { AnimatedList, FocusIn, SpotlightCard, SquishSwitch, StarBorder } from './MotionBits';

export function LogoMark() {
  return (
    <svg className="logo" viewBox="0 0 30 30" aria-hidden="true">
      <rect width="30" height="30" rx="8" />
      <path className="s1" d="M15 15V5a10 10 0 0 1 8.66 15z" />
      <path className="s2" d="M15 15l8.66 5a10 10 0 0 1-17.32 0z" />
      <path className="s3" d="M15 15l-8.66 5A10 10 0 0 1 15 5z" />
      <path className="cut" d="M15 15V5M15 15l8.66 5M15 15l-8.66 5" />
    </svg>
  );
}

export function Icon({ d, size = 22, className = '' }: { d: string; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

export function Card({
  className = '',
  spotlight = false,
  children,
  onClick,
  style,
}: {
  className?: string;
  spotlight?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
  style?: React.CSSProperties;
}) {
  if (spotlight) {
    return (
      <SpotlightCard className={`card ${className}`} onClick={onClick} style={style}>
        {children}
      </SpotlightCard>
    );
  }
  return (
    <div className={`card ${className}`} onClick={onClick} style={style}>
      {children}
    </div>
  );
}

export function Title({
  text,
  className = '',
  focus = true,
}: {
  text: string;
  className?: string;
  focus?: boolean;
}) {
  return (
    <h1 className={`title ${className}`} tabIndex={-1}>
      {focus ? <FocusIn text={text} /> : text}
    </h1>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  if (!right) return <h2 className="sec">{children}</h2>;
  return (
    <div className="head sec">
      <h2>{children}</h2>
      {right}
    </div>
  );
}

export function Amount({ value, className = '' }: { value: number; className?: string }) {
  const cls = value > 0 ? 'pos' : value < 0 ? 'owe' : '';
  return <b className={`num ${cls} ${className}`}>{fmt(value)}</b>;
}

export function StatusChip({ status }: { status: PairSummary['status'] }) {
  const [label, cls] = STATUS_META[status];
  return <span className={`chip ${cls}`}>{label}</span>;
}

export function DueChip({ pair }: { pair: PairSummary }) {
  if (!pair.net) return null;
  if (pair.state === 'overdue') {
    return <span className="chip over">Past 7 days · day {pair.days}</span>;
  }
  if (pair.state === 'soon') {
    return <span className="chip soon">Due {dueWhen(pair)}</span>;
  }
  return <span className="chip plain">Day {Math.min(7, Math.max(1, pair.days + 1))} of 7</span>;
}

export function WeekBar({ pair }: { pair: PairSummary }) {
  const filled = pair.state === 'even' ? 7 : Math.min(7, Math.max(1, pair.days + 1));
  const cls = pair.state === 'overdue' ? 'over' : pair.state === 'soon' ? 'soon' : '';
  return (
    <div className={`week ${cls}`} aria-label={`Day ${filled} of 7`}>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <i key={i} className={i < filled ? 'on' : ''} />
      ))}
    </div>
  );
}

export function PlusCard({ sub = 'AI receipt scan, item split, smart reminders & insights' }: { sub?: string }) {
  return (
    <button
      type="button"
      className="card pluscard"
      onClick={() => openMoreSub('plus')}
    >
      <span>
        <strong>Evenly Plus</strong>
        <span className="small">{sub}</span>
      </span>
      <span aria-hidden="true">→</span>
      <StarBorder className="starlight" color="#74d6b0" radius={20} />
    </button>
  );
}

export function CopyButton({
  text,
  label = 'Copy',
  className = 'btn ghost sm',
  onCopied,
}: {
  text: string;
  label?: string;
  className?: string;
  onCopied?: () => void;
}) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setOk(true);
    onCopied?.();
    setTimeout(() => setOk(false), 1800);
  };
  return (
    <button type="button" className={className} onClick={copy}>
      {ok ? 'Copied ✓' : label}
    </button>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="err" role="alert">
      {message}
    </p>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="pop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(18, 23, 21, 0.56)',
        backdropFilter: 'blur(4px)',
        display: 'grid',
        alignItems: 'center',
        justifyItems: 'center',
        padding: 16,
        zIndex: 80,
      }}
    >
      <div className="card stack" style={{ width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="head">
          <h2>{title}</h2>
          <button type="button" className="closebtn" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ProfileBack({ onBack, label = 'Profile' }: { onBack: () => void; label?: string }) {
  return (
    <div>
      <button type="button" className="link" onClick={onBack}>
        ← {label}
      </button>
    </div>
  );
}

export function DocLinks({ onOpen }: { onOpen: (doc: 'privacy' | 'terms') => void }) {
  return (
    <div className="legal-footer__links small muted" role="navigation" aria-label="Legal links">
      <button type="button" className="link" onClick={() => onOpen('terms')}>
        Terms of Use
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" className="link" onClick={() => onOpen('privacy')}>
        Privacy Policy
      </button>
      <span aria-hidden="true">·</span>
      <a className="legal-inline-link" href="mailto:neha.r.connect@gmail.com">
        Contact &amp; Support
      </a>
    </div>
  );
}

export function UnifiedConsentCheckbox({
  id = 'legal-consent',
  checked,
  onChange,
  onOpenDoc,
  describedBy,
}: {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  onOpenDoc: (doc: 'privacy' | 'terms') => void;
  describedBy?: string;
}) {
  return (
    <div className="unified-consent">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-required="true"
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id} className="unified-consent__text">
        I confirm that I am at least 18 years old and agree to Evenly’s{' '}
        <button
          type="button"
          className="link"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpenDoc('terms');
          }}
        >
          Terms of Use
        </button>{' '}
        and{' '}
        <button
          type="button"
          className="link"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpenDoc('privacy');
          }}
        >
          Privacy Policy
        </button>
        .
      </label>
    </div>
  );
}

export function AgreeBoxes({
  privacy,
  terms,
  onPrivacy,
  onTerms,
  onOpenDoc,
}: {
  privacy: boolean;
  terms: boolean;
  onPrivacy: (v: boolean) => void;
  onTerms: (v: boolean) => void;
  onOpenDoc: (doc: 'privacy' | 'terms') => void;
}) {
  const checked = privacy && terms;
  return (
    <UnifiedConsentCheckbox
      id="ob-legal-consent"
      checked={checked}
      onChange={(next) => {
        onPrivacy(next);
        onTerms(next);
      }}
      onOpenDoc={onOpenDoc}
    />
  );
}

export function CalcPad({
  expr,
  onChange,
  onUse,
  useLabel = 'Use as the total',
}: {
  expr: string;
  onChange: (v: string) => void;
  onUse?: (val: string) => void;
  useLabel?: string;
}) {
  const res = calc(expr);
  const keys = [
    ['7', ''], ['8', ''], ['9', ''], ['÷', 'op'],
    ['4', ''], ['5', ''], ['6', ''], ['×', 'op'],
    ['1', ''], ['2', ''], ['3', ''], ['−', 'op'],
    ['0', ''], ['.', ''], ['(', 'op'], [')', 'op'],
    ['C', 'op'], ['⌫', 'op'], ['+', 'op'], ['=', 'op'],
  ];

  const tap = (k: string) => {
    if (k === 'C') onChange('');
    else if (k === '⌫') onChange(expr.slice(0, -1));
    else if (k === '=') {
      if (res.value != null) onChange(String(res.value));
    } else onChange(expr + k);
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="panel" style={{ gap: 4 }}>
        <input
          type="text"
          value={expr}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0"
          aria-label="Calculator expression"
          style={{ border: 0, background: 'transparent', textAlign: 'right', padding: 0, fontSize: 16, minHeight: 24 }}
        />
        <div className="calcout num">
          {res.value != null ? res.value.toLocaleString('en-IN') : expr ? '…' : '0'}
        </div>
        {res.error ? <span className="small owe">{res.error}</span> : null}
      </div>
      <div className="keys">
        {keys.map(([k, cls]) => (
          <button key={k} type="button" className={cls} onClick={() => tap(k)}>
            {k}
          </button>
        ))}
      </div>
      {onUse ? (
        <button
          type="button"
          className="btn wide"
          disabled={res.value == null || res.value <= 0}
          onClick={() => {
            if (res.value != null && res.value > 0) onUse(String(res.value));
          }}
        >
          {useLabel}
          {res.value != null && res.value > 0 ? ` (₹${res.value.toLocaleString('en-IN')})` : ''}
        </button>
      ) : null}
    </div>
  );
}

export function SplitBar({
  members,
  amounts,
  onDragAdjust,
}: {
  members: Member[];
  amounts: number[];
  onDragAdjust?: (idx: number, nextLeftAmount: number, nextRightAmount: number) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const total = amounts.reduce((a, b) => a + b, 0);
  if (!total || !members.length) return null;

  const startDrag = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!onDragAdjust || !barRef.current) return;
    e.preventDefault();
    const rect = barRef.current.getBoundingClientRect();
    const pairTotal = amounts[idx] + amounts[idx + 1];
    const startBefore = amounts.slice(0, idx).reduce((a, b) => a + b, 0);

    const move = (ev: PointerEvent) => {
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      const target = Math.round(ratio * total);
      const nextLeft = Math.min(pairTotal, Math.max(0, target - startBefore));
      onDragAdjust(idx, nextLeft, pairTotal - nextLeft);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  let accPct = 0;
  return (
    <div ref={barRef} className="splitbar" aria-label="Split proportions">
      {members.map((m, i) => {
        const wPct = (amounts[i] / total) * 100;
        const bg = SPLIT_COLORS[i % SPLIT_COLORS.length];
        const light = bg === '#C9E4D6' || bg === '#E0B354' || bg === '#E9A995';
        return (
          <div
            key={m.id}
            style={{
              width: `${wPct}%`,
              background: bg,
              color: light ? '#1d2421' : '#fff',
              minWidth: wPct > 0 ? 4 : 0,
            }}
          >
            {wPct >= 14 ? <span>{m.name}</span> : null}
          </div>
        );
      })}
      {onDragAdjust
        ? members.slice(0, -1).map((m, i) => {
            accPct += (amounts[i] / total) * 100;
            return (
              <button
                key={`h-${m.id}`}
                type="button"
                aria-label={`Adjust split between ${m.name} and ${members[i + 1].name}`}
                style={{ left: `${accPct}%` }}
                onPointerDown={(e) => startDrag(i, e)}
              />
            );
          })
        : null}
    </div>
  );
}

/** The picture its creator chose, or a friend's until then. */
export function GroupPicture({ group, size = 'sm' }: { group: Group; size?: 'sm' | '' }) {
  return (
    <Avatar
      avatar={group.pic ?? (group.members.find((m) => m.id !== meOf(group))?.avatar || group.members[0]?.avatar)}
      name={group.name}
      size={size}
    />
  );
}

export function GroupList({
  groups,
  netOf,
}: {
  groups: Group[];
  netOf: (g: Group) => number;
}) {
  return (
    <AnimatedList
      items={groups.map((g) => {
        const net = netOf(g);
        const exCount = live(g).length;
        return {
          id: g.id,
          onClick: () => openGroup(g.id),
          ariaLabel: `Open ${g.name}`,
          node: (
            <div className="line">
              <div className="who2">
                <GroupPicture group={g} />
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {g.name}
                  </strong>
                  <span className="small muted">
                    {peopleCount(g.members.length)} · {plural(exCount, 'expense')}
                  </span>
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                {net === 0 ? (
                  <span className="chip done">All even</span>
                ) : (
                  <>
                    <Amount value={net} />
                    <div className="small muted">{net > 0 ? 'owed to you' : 'you owe'}</div>
                  </>
                )}
              </div>
            </div>
          ),
        };
      })}
    />
  );
}

export function ExpenseList({
  entries,
  showGroup = false,
}: {
  entries: Array<{ g: Group; e: Expense }>;
  showGroup?: boolean;
}) {
  return (
    <AnimatedList
      items={entries.map(({ g, e }) => {
        const payer = memberOf(g, e.paidBy);
        const me = meOf(g);
        const myShare = e.shares[me] || 0;
        const delta = e.cancelled
          ? 0
          : e.paidBy === me
            ? e.amount - myShare
            : -myShare;
        return {
          id: `${g.id}-${e.id}`,
          onClick: () => openExpenseDetail(g.id, e.id),
          ariaLabel: `View ${e.desc}`,
          node: (
            <div className="line">
              <div className="who2">
                <Avatar avatar={payer.avatar} name={payer.name} size="sm" />
                <div style={{ minWidth: 0 }}>
                  <strong className={e.cancelled ? 'gone' : ''} style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {e.desc}
                  </strong>
                  <span className="small muted">
                    {e.paidBy === me ? 'You paid' : `${payer.name} paid`} {fmt(e.amount)}
                    {showGroup ? ` · ${g.name}` : ''}
                    {e.category && e.category !== 'other' ? ` · ${categoryLabel(e.category)}` : ''} · {fmtExpenseDate(e)}
                  </span>
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                {e.cancelled ? (
                  <span className="chip plain">Cancelled</span>
                ) : e.disputed?.[me] ? (
                  <span className="chip over">Disputed</span>
                ) : delta === 0 ? (
                  <span className="small muted">{e.paidBy === me ? 'Only your share' : 'Not involved'}</span>
                ) : (
                  <>
                    <Amount value={delta} />
                    <div className="small muted">{delta > 0 ? 'you lent' : 'your share'}</div>
                  </>
                )}
              </div>
            </div>
          ),
        };
      })}
    />
  );
}

export function MenuList({
  items,
}: {
  items: Array<{ id: string; title: string; desc: string; icon: string; badge?: number; onClick: () => void }>;
}) {
  return (
    <AnimatedList
      items={items.map((it) => ({
        id: it.id,
        onClick: it.onClick,
        node: (
          <div className="line" style={{ alignItems: 'center' }}>
            <div className="who2">
              <span
                className="animated-list__lead"
                style={{ width: 38, height: 38, borderRadius: 12 }}
              >
                <Icon d={it.icon} size={20} />
              </span>
              <div>
                <strong>{it.title}</strong>
                <div className="small muted">{it.desc}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {it.badge ? (
                <span className="chip over">{it.badge}</span>
              ) : null}
              <span className="muted" aria-hidden="true">→</span>
            </div>
          </div>
        ),
      }))}
    />
  );
}

export function SharesList({
  group,
  expense,
  onlyMemberId,
}: {
  group: Group;
  expense: Expense;
  onlyMemberId?: string;
}) {
  const keys = Object.keys(expense.shares);
  const disputed = Object.keys(expense.disputed || {});
  const ids = onlyMemberId ? [onlyMemberId] : Array.from(new Set([...keys, ...disputed]));
  return (
    <div className="list">
      {ids.map((id) => {
        const m = memberOf(group, id);
        const isDisp = Boolean(expense.disputed?.[id]);
        const amt = isDisp ? expense.disputed![id] : expense.shares[id] || 0;
        if (!amt) return null;
        return (
          <div key={id} className="item">
            <div className="line">
              <div className="who2">
                <Avatar avatar={m.avatar} name={m.name} size="sm" />
                <span>
                  {m.name}
                  {id === meOf(group) ? ' (you)' : ''}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {isDisp ? <span className="chip over">Disputed</span> : null}
                <b className={`num ${isDisp ? 'gone' : ''}`}>{fmt(amt)}</b>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function HowWorkedOut({ group, otherId }: { group: Group; otherId: string }) {
  const me = meOf(group);
  const ex = live(group).filter(
    (e) =>
      (e.paidBy === me && e.shares[otherId]) ||
      (e.paidBy === otherId && e.shares[me])
  );
  const settled = group.settlements.filter(
    (s) =>
      s.status === 'confirmed' &&
      ((s.from === me && s.to === otherId) || (s.from === otherId && s.to === me))
  );
  const openLots = lots(group).open.filter(
    (o) =>
      (o.from === me && o.to === otherId) || (o.from === otherId && o.to === me)
  );
  const name = memberOf(group, otherId).name;

  return (
    <div className="panel">
      <div className="small muted" style={{ fontWeight: 600 }}>
        How this is worked out
      </div>
      {ex.length ? (
        <table className="table">
          <tbody>
            {ex.map((e) => {
              const youLent = e.paidBy === me;
              const amt = youLent ? e.shares[otherId] : e.shares[me];
              return (
                <tr key={e.id}>
                  <td>
                    {e.desc} <span className="muted">({fmtExpenseDate(e)})</span>
                  </td>
                  <td className={youLent ? 'pos' : 'owe'}>
                    {youLent ? '+' : '−'}
                    {fmt(amt)}
                  </td>
                </tr>
              );
            })}
            {settled.map((s) => {
              const youPaid = s.from === me;
              return (
                <tr key={s.id}>
                  <td>
                    {youPaid ? 'You paid' : `${name} paid`} <span className="muted">({fmtDate(s.confirmedAt || s.at)})</span>
                  </td>
                  <td className={youPaid ? 'pos' : 'owe'}>
                    {youPaid ? '+' : '−'}
                    {fmt(s.amount)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="small muted">No shared expenses yet.</p>
      )}
      {openLots.length ? (
        <p className="small muted">
          Oldest open amount started {fmtDate(openLots[0].since)}.
        </p>
      ) : null}
    </div>
  );
}

export function ReminderHistory({ group, otherId }: { group: Group; otherId: string }) {
  const list = (group.reminders || []).filter((r) => r.to === otherId).slice().reverse();
  if (!list.length) return null;
  return (
    <div className="panel">
      <div className="small muted" style={{ fontWeight: 600 }}>
        Reminders sent ({list.length})
      </div>
      {list.map((r) => (
        <div key={r.id} className="line small">
          <span>
            {fmtDate(r.at)} · {r.tone || 'friendly'}
          </span>
          <span className="muted">{r.via === 'wa' ? 'WhatsApp' : r.via === 'in_app' ? 'In Evenly' : 'Copied'}</span>
        </div>
      ))}
    </div>
  );
}

/** Sound and device notifications, for this person and this device. */
export function DeviceNotifications({ prefs }: { prefs: Record<string, boolean> }) {
  const [permission, setPermission] = useState(devicePermission);
  const [heard, setHeard] = useState('');
  const sound = prefOn(prefs, 'sound');
  const device = permission === 'granted' && prefOn(prefs, 'device');
  const words = {
    granted: 'Shown while Evenly is open in the background',
    default: 'Off. Turn on and your browser will ask you once',
    denied: 'Blocked in your browser settings. Notifications still show inside Evenly',
    unsupported: 'Not available in this browser. Notifications still show inside Evenly',
  }[permission];
  return (
    <div className="stack">
      <div className="prefs" style={{ marginTop: 0 }}>
        <div className="pref" data-on={sound ? 'true' : undefined}>
          <div className="pref-icon">
            <Icon d="M4 9v6h4l5 4V5L8 9zm11.5-.6v7.2a4 4 0 0 0 0-7.2zm0-4.1v2.1a6 6 0 0 1 0 11.2v2.1a8 8 0 0 0 0-15.4z" size={20} />
          </div>
          <label className="pref-words" htmlFor="pref-sound">
            <b>Notification sound</b>
            <span className="small muted">A short, soft sound when something new arrives</span>
          </label>
          <SquishSwitch id="pref-sound" checked={sound} ariaLabel="Notification sound" onChange={(on) => togglePref('sound', on)} />
        </div>
        <div className="pref" data-on={device ? 'true' : undefined}>
          <div className="pref-icon">
            <Icon d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v12h10V5zm5 13.2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z" size={20} />
          </div>
          <label className="pref-words" htmlFor="pref-device">
            <b>Device notifications</b>
            <span className="small muted">{words}</span>
          </label>
          <SquishSwitch
            id="pref-device"
            checked={device}
            ariaLabel="Device notifications"
            onChange={(on) => {
              togglePref('device', on);
              if (on) void askDevicePermission().then(setPermission);
            }}
          />
        </div>
      </div>
      <div className="acts">
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => setHeard(playChime() ? 'Played. If you heard nothing, check silent mode and volume.' : 'Your browser is blocking sound here.')}
        >
          Play the sound
        </button>
        <span className="small muted" role="status">
          {heard}
        </span>
      </div>
    </div>
  );
}

/** People added by name who have no account yet: one of them may be the person asking to join. */
function JoinRequestCard({
  r,
  group,
  onAccept,
  onDecline,
}: {
  r: JoinRequest;
  group?: Group;
  onAccept: (r: JoinRequest, memberId: string) => void;
  onDecline: (r: JoinRequest) => void;
}) {
  const waiting = (group?.members || []).filter((m) => !m.uid && !m.inactive);
  const first = (n: string) => n.trim().toLowerCase().split(/\s+/)[0];
  const same = waiting.filter((m) => m.name.trim().toLowerCase() === r.name.trim().toLowerCase());
  const close = same.length ? same : waiting.filter((m) => first(m.name) === first(r.name));
  const [picked, setPicked] = useState<string | null>(null);
  const wanted = picked ?? (close.length === 1 ? close[0].id : '');
  const memberId = waiting.some((m) => m.id === wanted) ? wanted : '';
  return (
    <div className="card sage stack" style={{ gap: 8 }}>
      <div className="line">
        <strong>{r.name} asked to join {r.groupName}</strong>
        <span className="small muted">{fmtDate(r.at)}</span>
      </div>
      {r.note ? <p className="small muted">{r.note}</p> : null}
      {waiting.length ? (
        <div className="field">
          <label htmlFor={`who-${r.id}`}>Who is this?</label>
          <select id={`who-${r.id}`} value={memberId} onChange={(e) => setPicked(e.target.value)}>
            {waiting.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}, already in the group
              </option>
            ))}
            <option value="">Someone new</option>
          </select>
          <span className="small muted">
            {memberId ? 'They will see and take over this person’s expenses and balance.' : 'They will be added as a new person.'}
          </span>
        </div>
      ) : null}
      <div className="acts">
        <button type="button" className="btn sm" onClick={() => onAccept(r, memberId)}>
          Let them in
        </button>
        <button type="button" className="btn ghost sm" onClick={() => onDecline(r)}>
          Decline
        </button>
      </div>
    </div>
  );
}

export function JoinRequestsBanner({
  requests,
  groups,
  onAccept,
  onDecline,
}: {
  requests: JoinRequest[];
  groups: Group[];
  onAccept: (r: JoinRequest, memberId: string) => void;
  onDecline: (r: JoinRequest) => void;
}) {
  if (!requests.length) return null;
  return (
    <div className="stack" style={{ gap: 10 }}>
      {requests.map((r) => (
        <JoinRequestCard key={r.id} r={r} group={groups.find((g) => g.id === r.groupId)} onAccept={onAccept} onDecline={onDecline} />
      ))}
    </div>
  );
}

export function FriendsInput({
  friends,
  onChange,
  onHalfTyped,
}: {
  friends: Array<{ name: string; phone: string }>;
  onChange: (next: Array<{ name: string; phone: string }>) => void;
  /** Gets a message while a friend is typed but not added yet, so that nobody is lost. */
  onHalfTyped?: (message: string) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState('');
  const half = name.trim() || phone.trim();

  useEffect(() => {
    onHalfTyped?.(half ? `Tap “Add friend” to add ${name.trim() || 'this friend'} first, or clear the boxes.` : '');
  }, [half, name]);

  const add = () => {
    if (!name.trim()) return setErr('Enter your friend’s name.');
    const check = requirePhone(phone, 'their');
    if (check.error) return setErr(check.error);
    if (friends.some((f) => f.name.toLowerCase() === name.trim().toLowerCase())) {
      return setErr(`${name.trim()} is already on the list. Add a last initial to tell them apart.`);
    }
    if (friends.some((f) => f.phone === check.e164)) return setErr('That number is already on the list.');
    setErr('');
    onChange([...friends, { name: name.trim(), phone: check.e164 }]);
    setName('');
    setPhone('');
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      {friends.length ? (
        <div className="tags">
          {friends.map((f, i) => (
            <span key={`${f.name}-${i}`} className="tag">
              {f.name}
              {f.phone ? <span className="small muted"> · {f.phone}</span> : null}
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                onClick={() => onChange(friends.filter((_, idx) => idx !== i))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="pairs">
        <div className="field">
          <label htmlFor="friend-name">Friend’s name</label>
          <input
            id="friend-name"
            type="text"
            value={name}
            placeholder="e.g. Kabir"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="friend-phone">WhatsApp number</label>
          <input
            id="friend-phone"
            type="tel"
            value={phone}
            placeholder="98765 43210"
            onChange={(e) => setPhone(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
        </div>
      </div>
      <FieldError message={err} />
      <div>
        <button type="button" className="btn ghost sm" disabled={!half} onClick={add}>
          + Add friend
        </button>
      </div>
    </div>
  );
}

export function BalanceRow({
  group,
  pair,
  showGroupLink = false,
  defaultExpanded = false,
}: {
  group: Group;
  pair: PairSummary;
  showGroupLink?: boolean;
  defaultExpanded?: boolean;
}) {
  const me = meOf(group);
  const other = memberOf(group, pair.other);
  const [open, setOpen] = useState(defaultExpanded);
  const [panel, setPanel] = useState<null | 'pay' | 'receive' | 'reject'>(null);
  const remainingToPayPaise = remainingToPay(pair);
  const defaultAmtPaise =
    pair.net < 0
      ? remainingToPayPaise > 0
        ? remainingToPayPaise
        : Math.abs(pair.net)
      : pair.net;
  const [amt, setAmt] = useState(defaultAmtPaise ? String(defaultAmtPaise / 100) : '');
  const [note, setNote] = useState('');
  const [rejectId, setRejectId] = useState('');

  useEffect(() => {
    setAmt(defaultAmtPaise ? String(defaultAmtPaise / 100) : '');
  }, [pair.net, pair.outClaim]);

  const inClaims = group.settlements.filter(
    (s) => s.status === 'claimed' && s.from === pair.other && s.to === me
  );
  const outClaims = group.settlements.filter(
    (s) => s.status === 'claimed' && s.from === me && s.to === pair.other
  );
  const recentConfirmed = group.settlements.filter(
    (s) =>
      s.status === 'confirmed' &&
      s.from === pair.other &&
      s.to === me &&
      s.confirmedAt &&
      Date.now() - s.confirmedAt < 3600000
  );

  return (
    <div className="item">
      <button
        type="button"
        className="rowbtn"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <div className="line">
          <div className="who2">
            <Avatar avatar={other.avatar} name={other.name} size="sm" />
            <div>
              <strong>{other.name}</strong>
              {showGroupLink ? (
                <div className="small muted">{group.name}</div>
              ) : null}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            {pair.net === 0 ? (
              <span className="chip done">Settled</span>
            ) : (
              <>
                <Amount value={pair.net} />
                <div className="small muted">{pair.net > 0 ? 'owes you' : 'you owe'}</div>
              </>
            )}
          </div>
        </div>
        {pair.net !== 0 ? (
          <div className="prog" style={{ marginTop: 8 }}>
            <WeekBar pair={pair} />
            <DueChip pair={pair} />
            <StatusChip status={pair.status} />
          </div>
        ) : null}
      </button>

      {inClaims.map((s) => (
        <div key={s.id} className="pend">
          <div>
            <strong>{other.name} marked {fmt(s.amount)} as paid</strong>
            <div className="small">Confirm to update both balances.</div>
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn sm"
              onClick={() => confirmSettlement(group.id, s.id)}
            >
              Confirm received
            </button>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                setRejectId(s.id);
                setPanel(panel === 'reject' ? null : 'reject');
              }}
            >
              Not yet
            </button>
          </div>
        </div>
      ))}

      {outClaims.map((s) => (
        <div key={s.id} className="pend">
          <div>
            <strong>Waiting for {other.name} to confirm {fmt(s.amount)}</strong>
            <div className="small">Marked paid {fmtDate(s.at)}</div>
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => withdrawSettlement(group.id, s.id)}
            >
              Withdraw
            </button>
          </div>
        </div>
      ))}

      {panel === 'reject' && rejectId ? (
        <div className="panel">
          <div className="field">
            <label>Optional note for {other.name}</label>
            <input
              type="text"
              value={note}
              placeholder="e.g. The amount looks wrong"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                rejectSettlement(group.id, rejectId, note);
                setPanel(null);
                setNote('');
              }}
            >
              Send
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setPanel(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <div className="acts">
        {remainingToPayPaise > 0 ? (
          <button
            type="button"
            className="btn sm"
            onClick={() => setPanel(panel === 'pay' ? null : 'pay')}
          >
            Mark as paid
          </button>
        ) : pair.net > 0 ? (
          <>
            <button
              type="button"
              className="btn sm"
              onClick={() => setPanel(panel === 'receive' ? null : 'receive')}
            >
              Record as received
            </button>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => openAssistant('remind', group.id, pair.other)}
            >
              Write a reminder
            </button>
          </>
        ) : null}
        {showGroupLink ? (
          <button
            type="button"
            className="link small"
            onClick={() => openGroup(group.id)}
          >
            Open in {group.name} →
          </button>
        ) : null}
      </div>

      {panel === 'pay' && remainingToPayPaise > 0 ? (
        <div className="panel">
          {pair.outClaim > 0 ? (
            <p className="small muted">
              Note: {fmt(pair.outClaim)} is already waiting for {other.name}’s confirmation.
            </p>
          ) : null}
          <p className="small muted">
            {PAID_ASK}
          </p>
          <div className="field">
            <label>Amount you paid {other.name} (₹)</label>
            <input
              type="number"
              inputMode="decimal"
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
            />
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn sm"
              disabled={!toPaise(amt)}
              onClick={() => {
                markPaid(group.id, other.id, toPaise(amt));
                setPanel(null);
              }}
            >
              Yes, mark {toPaise(amt) ? fmt(toPaise(amt)) : ''} as paid
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setPanel(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {panel === 'receive' ? (
        <div className="panel">
          <p className="small muted">{PAID_ASK}</p>
          <div className="field">
            <label>Amount {other.name} paid you (₹)</label>
            <input
              type="number"
              inputMode="decimal"
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
            />
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn sm"
              disabled={!toPaise(amt)}
              onClick={() => {
                recordReceived(group.id, other.id, toPaise(amt));
                setPanel(null);
              }}
            >
              Yes, record {toPaise(amt) ? fmt(toPaise(amt)) : ''}
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setPanel(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {open ? (
        <div className="stack" style={{ gap: 10 }}>
          {other.phone && waPhone(other.phone) ? (
            <div className="small muted">WhatsApp: +{waPhone(other.phone)}</div>
          ) : null}
          <HowWorkedOut group={group} otherId={pair.other} />
          <ReminderHistory group={group} otherId={pair.other} />
          {recentConfirmed.map((s) => (
            <button
              key={s.id}
              type="button"
              className="link small"
              onClick={() => undoConfirmation(group.id, s.id)}
            >
              Take back confirmation ({fmt(s.amount)})
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ProgressRow({ group, pair }: { group: Group; pair: PairSummary }) {
  const other = memberOf(group, pair.other);
  return (
    <button
      type="button"
      className="rowbtn"
      onClick={() => openGroup(group.id)}
      style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}
    >
      <div className="line">
        <div className="who2">
          <Avatar avatar={other.avatar} name={other.name} size="sm" />
          <div style={{ minWidth: 0 }}>
            <strong>{other.name}</strong>
            <div className="small muted">{group.name}</div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <Amount value={pair.net} />
          <div className="small muted">{pair.net > 0 ? 'owes you' : 'you owe'}</div>
        </div>
      </div>
      <div className="prog" style={{ marginTop: 8 }}>
        <WeekBar pair={pair} />
        <DueChip pair={pair} />
        <StatusChip status={pair.status} />
      </div>
    </button>
  );
}

export function formatAge(ts: number): string {
  const d = Math.floor((Date.now() - ts) / DAY);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d}d ago`;
}
