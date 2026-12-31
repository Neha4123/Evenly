import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  generateReminder,
  logReminder,
  meOf,
  memberOf,
  openMoreSub,
  remindLimitMessage,
  sendChatQuestion,
  setRoute,
  updateMember,
  useStore,
} from '../../store/evenlyStore';
import type { ToneKey } from '../../types/evenly';
import { SPARK_PATH, TONES } from '../../utils/constants';
import { waPhone, waUrl } from '../../utils/format';
import { requirePhone } from '../../utils/onboarding';
import { amountToAsk, pickRemindTarget, remindTargets } from '../../utils/assistant';
import { fmt } from '../../utils/ledger';
import { RubberSegment, ShimmerBlock, TextType } from '../ui/MotionBits';
import {
  Card,
  CopyButton,
  DueChip,
  FieldError,
  Icon,
  ReminderHistory,
  StatusChip,
  Title,
  WeekBar,
} from '../ui/Shared';

const QUICK_PROMPTS = [
  'Who owes me?',
  'What do I owe?',
  'Anything past 7 days?',
  'Settlements to confirm?',
];

export function AssistantScreen() {
  const { data, route, aiAvailable, userId, plusDemo } = useStore();
  const [phoneInput, setPhoneInput] = useState('');

  const threadEnd = useRef<HTMLDivElement>(null);
  const targets = useMemo(() => remindTargets(data.groups, meOf), [data.groups]);
  const activeTarget = pickRemindTarget(targets, route.remindGroup, route.remindOther);

  // Keeps the newest answer, and the box to ask the next question, above the menu bar.
  useEffect(() => {
    if (route.aiMode === 'ask' && route.chat.length) threadEnd.current?.scrollIntoView({ block: 'end' });
  }, [route.aiMode, route.chat.length]);

  const targetMember = activeTarget ? memberOf(activeTarget.g, activeTarget.p.other) : null;
  const limitErr = activeTarget ? remindLimitMessage(activeTarget.g, activeTarget.p.other) : '';
  const hasPhone = Boolean(targetMember?.phone && waPhone(targetMember.phone));
  // Someone with their own account adds their own number; only the group's creator may fill in a missing one.
  const canAddPhone = !targetMember?.uid || !activeTarget?.g.owner || activeTarget.g.owner === userId;
  const waHref =
    hasPhone && targetMember && route.remindDraft
      ? waUrl(targetMember.phone, route.remindDraft)
      : '';

  return (
    <div className="stack">
      <div className="aihead">
        <div className="aiorb">
          <Icon d={SPARK_PATH} size={22} />
        </div>
        <div>
          <Title text="Assistant" focus={false} />
          <p className="small muted">Summaries and calm WhatsApp reminders</p>
        </div>
      </div>

      <RubberSegment
        ariaLabel="Assistant mode"
        value={route.aiMode}
        onChange={(aiMode) => setRoute({ aiMode })}
        options={[
          { value: 'ask', label: 'Ask a question' },
          { value: 'remind', label: 'Write a reminder' },
        ]}
      />

      {!aiAvailable ? (
        <div className="banner small">
          Smart cloud AI is not configured on the server right now, so answers and reminders use fast built-in summaries and templates.
        </div>
      ) : null}

      {route.aiMode === 'ask' ? (
        <Card className="ai stack">
          <div className="thread" role="log" aria-live="polite" aria-label="Conversation">
            {route.chat.length === 0 ? (
              <div className="bub bot">
                Ask about your open balances, overdue items, or payments waiting for confirmation.
              </div>
            ) : (
              route.chat.map((msg, i) => {
                const isLatestBot = msg.role === 'bot' && i === route.chat.length - 1;
                return (
                  <div key={i} className={`bub ${msg.role}`}>
                    {isLatestBot ? <TextType text={msg.text} /> : msg.text}
                  </div>
                );
              })
            )}
            {route.chatBusy ? (
              <div className="bub bot" style={{ width: '72%', display: 'grid', gap: 6 }} role="status" aria-label="Thinking">
                <ShimmerBlock height={12} width="88%" radius={6} />
                <ShimmerBlock height={12} width="64%" radius={6} />
              </div>
            ) : null}
          </div>

          <div className="chips">
            {QUICK_PROMPTS.map((q) => (
              <button key={q} type="button" disabled={route.chatBusy} onClick={() => void sendChatQuestion(q)}>
                {q}
              </button>
            ))}
          </div>

          <form
            className="askrow"
            onSubmit={(e) => {
              e.preventDefault();
              void sendChatQuestion(route.chatInput);
            }}
          >
            <input
              type="text"
              value={route.chatInput}
              placeholder="Ask about Evenly…"
              aria-label="Ask the assistant"
              onChange={(e) => setRoute({ chatInput: e.target.value })}
            />
            <button type="submit" className="btn" disabled={!route.chatInput.trim() || route.chatBusy}>
              Ask
            </button>
          </form>
          <div ref={threadEnd} className="threadend" />
        </Card>
      ) : (
        <div className="stack">
          {targets.length === 0 ? (
            <Card>
              <p className="muted">There is nothing to remind anyone about right now. Payments marked as paid wait for you to confirm them.</p>
            </Card>
          ) : (
            <Card className="ai stack">
              <div className="field">
                <label htmlFor="rem-target">Who do you want to remind?</label>
                <select
                  id="rem-target"
                  value={activeTarget ? `${activeTarget.g.id}|${activeTarget.p.other}` : ''}
                  onChange={(e) => {
                    const [remindGroup, remindOther] = e.target.value.split('|');
                    setRoute({
                      remindGroup,
                      remindOther,
                      remindDraft: '',
                      remindError: '',
                      remindEdit: false,
                    });
                  }}
                >
                  {targets.map(({ g, p }) => (
                    <option key={`${g.id}|${p.other}`} value={`${g.id}|${p.other}`}>
                      {p.name} · {fmt(amountToAsk(p))} ({g.name})
                    </option>
                  ))}
                </select>
              </div>

              {activeTarget ? (
                <div className="prog">
                  <WeekBar pair={activeTarget.p} />
                  <DueChip pair={activeTarget.p} />
                  <StatusChip status={activeTarget.p.status} />
                </div>
              ) : null}

              <div className="field">
                <span className="lab">Tone</span>
                <RubberSegment<ToneKey>
                  ariaLabel="Reminder tone"
                  value={route.remindTone}
                  onChange={(remindTone) => setRoute({ remindTone, remindDraft: '', remindEdit: false, remindError: '' })}
                  options={[
                    { value: 'friendly', label: TONES.friendly },
                    { value: 'casual', label: TONES.casual },
                    { value: 'firm', label: TONES.firm },
                  ]}
                />
              </div>

              <button
                type="button"
                className="btn wide"
                disabled={route.remindBusy || Boolean(limitErr)}
                onClick={() => void generateReminder()}
              >
                {route.remindBusy ? 'Writing…' : 'Write the reminder'}
              </button>

              <FieldError message={limitErr || route.remindError} />

              {(route.remindDraft || route.remindEdit) && activeTarget && targetMember ? (
                <div className="stack" style={{ gap: 10 }}>
                  {route.remindEdit ? (
                    <textarea
                      value={route.remindDraft}
                      onChange={(e) => setRoute({ remindDraft: e.target.value })}
                      aria-label="Edit reminder message"
                    />
                  ) : (
                    <div className="wa">
                      <div className="wabubble">{route.remindDraft}</div>
                      <span className="wameta">
                        {route.remindAi ? 'Written with AI' : 'Evenly template'} · WhatsApp preview
                      </span>
                    </div>
                  )}

                  {targetMember.uid ? (
                    <p className="small muted">
                      “Send in Evenly” gives {targetMember.name} a short notification with the amount. Copy this message, or
                      open WhatsApp, to send your own words.
                    </p>
                  ) : null}

                  <div className="acts">
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => setRoute({ remindEdit: !route.remindEdit })}
                    >
                      {route.remindEdit ? 'Done editing' : 'Edit message'}
                    </button>
                    {targetMember.uid ? (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={Boolean(limitErr)}
                        onClick={() => logReminder(activeTarget.g.id, activeTarget.p.other, route.remindTone, 'in_app')}
                      >
                        Send in Evenly
                      </button>
                    ) : null}
                    <CopyButton
                      text={route.remindDraft}
                      label="Copy"
                      onCopied={() =>
                        logReminder(activeTarget.g.id, activeTarget.p.other, route.remindTone, 'copy')
                      }
                    />
                    {waHref ? (
                      <a
                        className={targetMember.uid ? 'btn ghost sm' : 'btn sm'}
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          logReminder(activeTarget.g.id, activeTarget.p.other, route.remindTone, 'wa')
                        }
                      >
                        Send on WhatsApp
                      </a>
                    ) : null}
                  </div>

                  {!hasPhone && canAddPhone ? (
                    <div className="panel">
                      <p className="small muted">
                        Add {targetMember.name}’s WhatsApp number to open this message straight in WhatsApp.
                      </p>
                      <div className="askrow">
                        <input
                          type="tel"
                          value={phoneInput}
                          aria-label={`WhatsApp number for ${targetMember.name}`}
                          placeholder="98765 43210"
                          onChange={(e) => setPhoneInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={Boolean(requirePhone(phoneInput).error)}
                          onClick={() => {
                            updateMember(activeTarget.g.id, targetMember.id, { phone: phoneInput });
                            setPhoneInput('');
                          }}
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {activeTarget ? (
                <ReminderHistory group={activeTarget.g} otherId={activeTarget.p.other} />
              ) : null}

              {plusDemo.active ? null : (
                <button
                  type="button"
                  className="link small"
                  style={{ justifySelf: 'start', textAlign: 'left' }}
                  onClick={() => openMoreSub('plus')}
                >
                  Want AI to write it for you? Try the Evenly Plus demo →
                </button>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
