import React, { useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  addMember,
  closeSheet,
  deleteGroup,
  leaveGroup,
  meOf,
  regenerateInvite,
  removeMember,
  renameGroup,
  setGroupPicture,
  toggleInvite,
  updateMember,
  useStore,
} from '../../store/evenlyStore';
import { formatCode, fmtDate, waShareUrl } from '../../utils/format';
import { TEST_MODE } from '../../utils/testing';
import { Avatar, AvatarPicker } from '../ui/Avatar';
import { countUsage } from '../../lib/usage';
import { Card, CopyButton, FieldError, GroupPicture, SectionTitle, Title } from '../ui/Shared';

export function MembersScreen({ groupId }: { groupId: string }) {
  const { data, userId } = useStore();
  const group = data.groups.find((g) => g.id === groupId);
  const [pickPicture, setPickPicture] = useState(false);
  const [groupName, setGroupName] = useState(group?.name || '');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newUpi, setNewUpi] = useState('');
  const [addErr, setAddErr] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editUpi, setEditUpi] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAvatar, setEditAvatar] = useState(0);
  const [editErr, setEditErr] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveErr, setLeaveErr] = useState('');

  if (!group) return null;
  const me = meOf(group);
  const isOwner = !isSupabaseConfigured || !userId || !group.owner || group.owner === userId;
  const inviteLink =
    typeof window !== 'undefined' && group.code
      ? `${window.location.origin}/#join=${group.code}`
      : '';
  const waInviteHref =
    group.code && inviteLink
      ? waShareUrl(
          `Join our Evenly group “${group.name}” with invite code ${formatCode(group.code)}: ${inviteLink}`
        )
      : '';

  return (
    <div className="sheet stack">
      <div className="sheettop">
        <Title text={`People in ${group.name}`} focus={false} />
        <button type="button" className="closebtn" aria-label="Close" onClick={closeSheet}>
          <svg viewBox="0 0 24 24">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {isOwner ? (
        <Card className="stack">
          <div className="lab">Rename group</div>
          <div className="askrow">
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              aria-label="Group name"
            />
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => renameGroup(group.id, groupName)}
            >
              Save
            </button>
          </div>
          {pickPicture ? (
            <AvatarPicker
              value={group.pic ?? -1}
              onPick={(k) => {
                setGroupPicture(group.id, k);
                setPickPicture(false);
              }}
            />
          ) : (
            <div className="who2" style={{ alignItems: 'center' }}>
              <GroupPicture group={group} />
              <button type="button" className="link small" onClick={() => setPickPicture(true)}>
                Change group picture
              </button>
            </div>
          )}
        </Card>
      ) : null}

      <Card className="stack">
        <SectionTitle>Members ({group.members.length})</SectionTitle>
        <div className="list">
          {group.members.map((m) => {
            const isMe = m.id === me;
            const isEditing = editingId === m.id;
            const canEditMember = !isMe && (!m.uid || isOwner);
            return (
              <div key={m.id} className="item">
                <div className="line" style={{ alignItems: 'center' }}>
                  <div className="who2">
                    <Avatar avatar={m.avatar} name={m.name} size="sm" />
                    <div>
                      <strong className={m.inactive ? 'gone' : ''}>
                        {m.name}
                        {isMe ? ' (you)' : ''}
                      </strong>
                      <div className="small muted">
                        {TEST_MODE ? (m.uid ? 'Has an account' : 'No account yet') : m.upi || 'No UPI ID'}
                        {m.inactive ? ' · Left group' : ''}
                      </div>
                    </div>
                  </div>
                  {canEditMember ? (
                    <button
                      type="button"
                      className="link small"
                      onClick={() => {
                        if (isEditing) {
                          setEditingId(null);
                        } else {
                          setEditingId(m.id);
                          setEditName(m.name);
                          setEditUpi(m.upi || '');
                          setEditPhone(m.phone || '');
                          setEditAvatar(m.avatar?.k ?? 0);
                          setEditErr('');
                        }
                      }}
                    >
                      {isEditing ? 'Close' : 'Edit'}
                    </button>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className="panel stack" style={{ gap: 10 }}>
                    {m.uid ? (
                      <p className="small muted">
                        {m.name} has their own account, so only they can change their {TEST_MODE ? 'name' : 'name, UPI ID'} and phone number.
                      </p>
                    ) : (
                    <>
                    <AvatarPicker value={editAvatar} onPick={setEditAvatar} />
                    <div className="field">
                      <label>Name</label>
                      <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} />
                    </div>
                    <div className="pairs">
                      {TEST_MODE ? null : (
                        <div className="field">
                          <label>UPI ID</label>
                          <input type="text" value={editUpi} onChange={(e) => setEditUpi(e.target.value)} placeholder="name@bank" />
                        </div>
                      )}
                      <div className="field">
                        <label>WhatsApp</label>
                        <input type="tel" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="98765 43210" />
                      </div>
                    </div>
                    </>
                    )}
                    <FieldError message={editErr} />
                    <div className="acts">
                      {m.uid ? null : <button
                        type="button"
                        className="btn sm"
                        onClick={() => {
                          const err = updateMember(group.id, m.id, {
                            name: editName,
                            upi: editUpi,
                            phone: editPhone,
                            avatar: { k: editAvatar },
                          });
                          if (err) setEditErr(err);
                          else setEditingId(null);
                        }}
                      >
                        Save
                      </button>}
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => {
                          updateMember(group.id, m.id, { inactive: !m.inactive });
                          setEditingId(null);
                        }}
                      >
                        {m.inactive ? 'Bring back' : 'Has left the group'}
                      </button>
                      <button
                        type="button"
                        className="link small owe"
                        onClick={() => {
                          const err = removeMember(group.id, m.id);
                          if (err) setEditErr(err);
                          else setEditingId(null);
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="stack">
        <SectionTitle>Add someone</SectionTitle>
        <div className="field">
          <label htmlFor="m-name">Name</label>
          <input id="m-name" type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Friend’s name" />
        </div>
        <div className="pairs">
          <div className="field">
            <label htmlFor="m-phone">WhatsApp (optional)</label>
            <input id="m-phone" type="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="98765 43210" />
          </div>
          {TEST_MODE ? null : (
            <div className="field">
              <label htmlFor="m-upi">UPI ID (optional)</label>
              <input id="m-upi" type="text" value={newUpi} onChange={(e) => setNewUpi(e.target.value)} placeholder="name@bank" />
            </div>
          )}
        </div>
        <FieldError message={addErr} />
        <button
          type="button"
          className="btn wide"
          disabled={!newName.trim()}
          onClick={() => {
            const err = addMember(group.id, newName, newPhone, newUpi);
            if (err) setAddErr(err);
            else {
              setNewName('');
              setNewPhone('');
              setNewUpi('');
              setAddErr('');
            }
          }}
        >
          Add to {group.name}
        </button>
      </Card>

      <Card className="stack">
        <SectionTitle>Invite friends</SectionTitle>
        {group.code && group.invite !== false ? (
          <>
            <div className="code">{formatCode(group.code)}</div>
            <p className="small muted">
              Anyone with this code can ask to join.
              {group.inviteUntil ? ` Expires ${fmtDate(group.inviteUntil)}.` : ''}
            </p>
            <div className="acts">
              <CopyButton text={inviteLink} label="Copy invite link" className="btn sm" onCopied={() => countUsage('invite_shared')} />
              {waInviteHref ? (
                <a
                  className="btn ghost sm"
                  href={waInviteHref}
                  onClick={() => countUsage('invite_shared')}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Share on WhatsApp
                </a>
              ) : null}
              {isOwner ? (
                <>
                  <button type="button" className="btn ghost sm" onClick={() => regenerateInvite(group.id)}>
                    New code
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => toggleInvite(group.id, false)}>
                    Pause invite
                  </button>
                </>
              ) : null}
            </div>
          </>
        ) : (
          <div className="acts">
            <p className="small muted">Invite link is paused.</p>
            {isOwner ? (
              <button type="button" className="btn sm" onClick={() => toggleInvite(group.id, true)}>
                Turn on invite link
              </button>
            ) : null}
          </div>
        )}
      </Card>

      {group.log && group.log.length > 0 ? (
        <Card className="stack">
          <SectionTitle>Recent changes</SectionTitle>
          <div className="list">
            {group.log.slice(-8).reverse().map((l, idx) => (
              <div key={idx} className="item small line">
                <span>
                  {l.what === 'name'
                    ? `${l.was} renamed to ${l.became}`
                    : l.what === 'upi'
                      ? TEST_MODE
                        ? 'UPI ID updated'
                        : `UPI ID updated (${l.became || 'cleared'})`
                      : 'Group owner updated'}
                </span>
                <span className="muted">{fmtDate(l.at)}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {isOwner ? (
        <Card className="stack">
          {!confirmDel ? (
            <button type="button" className="link owe" onClick={() => setConfirmDel(true)}>
              Delete this group
            </button>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              <p className="small owe">Delete “{group.name}” and all of its expenses and settlements?</p>
              <div className="acts">
                <button
                  type="button"
                  className="btn sm"
                  style={{ background: 'var(--owe)', borderColor: 'var(--owe)', color: '#fff' }}
                  onClick={() => deleteGroup(group.id)}
                >
                  Delete group
                </button>
                <button type="button" className="btn ghost sm" onClick={() => setConfirmDel(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <Card className="stack">
          <FieldError message={leaveErr} />
          {!confirmLeave ? (
            <button type="button" className="link owe" onClick={() => setConfirmLeave(true)}>
              Leave this group
            </button>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              <p className="small owe">
                Leave “{group.name}”? Make sure all payments waiting for confirmation are resolved first.
              </p>
              <div className="acts">
                <button
                  type="button"
                  className="btn sm"
                  style={{ background: 'var(--owe)', borderColor: 'var(--owe)', color: '#fff' }}
                  onClick={async () => {
                    const err = await leaveGroup(group.id);
                    if (err) {
                      setLeaveErr(err);
                      setConfirmLeave(false);
                    }
                  }}
                >
                  Yes, leave group
                </button>
                <button type="button" className="btn ghost sm" onClick={() => setConfirmLeave(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
