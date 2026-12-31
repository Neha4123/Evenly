import React, { useEffect, useState } from 'react';
import { countUsage } from '../../lib/usage';
import { addMember, useStore } from '../../store/evenlyStore';
import type { Group, Member } from '../../types/evenly';
import { fmtDate, formatCode, inviteOpen, inviteText, waPhone, waShareUrl, waUrl } from '../../utils/format';
import { alreadyInvited, noteInvited, takeJustMade } from '../../utils/invited';
import { TEST_MODE } from '../../utils/testing';
import { Avatar } from './Avatar';
import { Card, CopyButton, FieldError, SectionTitle } from './Shared';

/** WhatsApp opens on this friend's chat with the welcome message written. Only the person can press Send there. */
export function inviteHref(group: Group, friend: { name: string; phone?: string }, sender: string): string {
  if (!group.code || !inviteOpen(group)) return '';
  return waUrl(
    friend.phone || '',
    inviteText({ friend: friend.name, sender, group: group.name, code: group.code, origin: window.location.origin })
  );
}

const waitingFor = (group: Group) => group.members.filter((m) => !m.uid && !m.inactive && waPhone(m.phone));

export function WhatsAppInviteLink({
  group,
  member,
  label,
  className = 'btn ghost sm',
  onSent,
}: {
  group: Group;
  member: Member;
  label: string;
  className?: string;
  onSent?: () => void;
}) {
  const { data } = useStore();
  const href = inviteHref(group, member, data.profile.name);
  if (!href) return null;
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label}: ${member.name}, on WhatsApp`}
      onClick={() => {
        noteInvited(group.id, member.id);
        countUsage('invite_shared');
        onSent?.();
      }}
    >
      {label}
    </a>
  );
}

/** The code and link anyone can be sent, without adding them first. */
export function InviteLinkBox({ group }: { group: Group }) {
  const { data } = useStore();
  if (!group.code || !inviteOpen(group)) return null;
  const origin = window.location.origin;
  const text = inviteText({ sender: data.profile.name, group: group.name, code: group.code, origin });
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="code">{formatCode(group.code)}</div>
      <p className="small muted">
        Anyone with this code or link can ask to join.
        {group.inviteUntil ? ` Expires ${fmtDate(group.inviteUntil)}.` : ''}
      </p>
      <div className="acts">
        <CopyButton text={`${origin}/#join=${group.code}`} label="Copy invite link" className="btn ghost sm" onCopied={() => countUsage('invite_shared')} />
        <a className="btn ghost sm" href={waShareUrl(text)} target="_blank" rel="noopener noreferrer" onClick={() => countUsage('invite_shared')}>
          Share on WhatsApp
        </a>
      </div>
    </div>
  );
}

/** Everyone added with a number who has no account and has not been invited from this device yet. */
export function InviteFriendsCard({ group }: { group: Group }) {
  const [hidden, setHidden] = useState(false);
  const [sentNow, setSentNow] = useState<string[]>([]);
  const { data } = useStore();

  // Browsers allow one new window shortly after a tap, so the first friend's chat opens and the rest have a button.
  useEffect(() => {
    const first = waitingFor(group)[0];
    const href = first && inviteHref(group, first, data.profile.name);
    if (!href || !takeJustMade(group.id)) return;
    const opened = window.open(href, '_blank');
    if (!opened) return;
    opened.opener = null;
    noteInvited(group.id, first.id);
    countUsage('invite_shared');
    setSentNow([first.id]);
  }, [group.id, group.code]);

  const people = waitingFor(group).filter((m) => sentNow.includes(m.id) || !alreadyInvited(group.id, m.id));
  if (hidden || !people.length || !inviteOpen(group)) return null;
  const left = people.filter((m) => !sentNow.includes(m.id)).length;
  return (
    <Card className="stack">
      <div>
        <SectionTitle>Invite on WhatsApp</SectionTitle>
        <p className="small muted">
          The welcome message and group link are already written. Press Send in WhatsApp.
        </p>
      </div>
      <div className="list">
        {people.map((m) => {
          const sent = sentNow.includes(m.id);
          return (
            <div key={m.id} className="item">
              <div className="line" style={{ alignItems: 'center' }}>
                <div className="who2">
                  <Avatar avatar={m.avatar} name={m.name} size="sm" />
                  <div>
                    <strong>{m.name}</strong>
                    <div className="small muted">+{waPhone(m.phone)}</div>
                  </div>
                </div>
                <WhatsAppInviteLink
                  group={group}
                  member={m}
                  label={sent ? 'Open again' : 'Invite'}
                  className={sent ? 'btn ghost sm' : 'btn sm'}
                  onSent={() => setSentNow((list) => (list.includes(m.id) ? list : [...list, m.id]))}
                />
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" className="link small" style={{ justifySelf: 'start' }} onClick={() => setHidden(true)}>
        {left ? 'Later' : 'Done'}
      </button>
    </Card>
  );
}

/** Adds one person and opens the invite in the same tap, because phones only allow that straight after a tap. */
export function AddPersonForm({ group, onClose }: { group: Group; onClose?: () => void }) {
  const { data } = useStore();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [upi, setUpi] = useState('');
  const [err, setErr] = useState('');
  const [addedName, setAddedName] = useState('');
  const canInvite = inviteOpen(group);
  const added = addedName ? group.members.find((m) => m.name === addedName && !m.uid) : undefined;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = addMember(group.id, name, phone, upi);
    setErr(problem);
    if (problem) return;
    const href = inviteHref(group, { name: name.trim(), phone }, data.profile.name);
    if (href) {
      window.open(href, '_blank', 'noopener');
      countUsage('invite_shared');
    }
    setAddedName(name.trim());
    setName('');
    setPhone('');
    setUpi('');
  };

  return (
    <form className="stack" onSubmit={add} noValidate>
      {added ? (
        <div className="panel" role="status">
          <span>
            <strong>{added.name}</strong> is in the group.
            {canInvite ? ' If WhatsApp did not open, use the button below.' : ''}
          </span>
          <div className="acts">
            <WhatsAppInviteLink group={group} member={added} label="Open WhatsApp" />
          </div>
        </div>
      ) : null}
      <div className="pairs">
        <div className="field">
          <label htmlFor="m-name">Name</label>
          <input id="m-name" type="text" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Friend’s name" />
        </div>
        <div className="field">
          <label htmlFor="m-phone">WhatsApp number</label>
          <input id="m-phone" type="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
        </div>
      </div>
      {TEST_MODE ? null : (
        <div className="field">
          <label htmlFor="m-upi">UPI ID (optional)</label>
          <input id="m-upi" type="text" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@bank" />
        </div>
      )}
      <FieldError message={err} />
      <p className="small muted">
        {canInvite
          ? 'WhatsApp opens with a welcome message and the group link. Press Send there. People in this group can see the number.'
          : 'The invite link is paused or has expired, so no invite can be sent. The group’s creator can turn it on or make a new code under People.'}
      </p>
      <div className="acts">
        <button type="submit" className="btn">
          {canInvite ? 'Add and invite' : 'Add to group'}
        </button>
        {onClose ? (
          <button type="button" className="btn ghost" onClick={onClose}>
            {added ? 'Done' : 'Cancel'}
          </button>
        ) : null}
      </div>
    </form>
  );
}
