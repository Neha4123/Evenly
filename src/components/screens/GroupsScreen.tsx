import React, { useEffect, useState } from 'react';
import {
  answerJoinRequest,
  clearJoinInvite,
  createGroup,
  lookupInviteCode,
  meOf,
  requestToJoinGroup,
  useStore,
} from '../../store/evenlyStore';
import { formatCode, normalizeCode, plural } from '../../utils/format';
import { Avatar, AvatarPicker } from '../ui/Avatar';
import { ledger } from '../../utils/ledger';
import {
  Card,
  FieldError,
  FriendsInput,
  GroupList,
  JoinRequestsBanner,
  SectionTitle,
  Title,
} from '../ui/Shared';

export function GroupsScreen() {
  const { data, requests, route, userId, myRequests } = useStore();
  const [name, setName] = useState('');
  const [pic, setPic] = useState<number | null>(null);
  const [pickPic, setPickPic] = useState(false);
  const [friends, setFriends] = useState<Array<{ name: string; phone: string }>>([]);
  const [error, setError] = useState('');
  const [halfTyped, setHalfTyped] = useState('');
  const [joinCode, setJoinCode] = useState(route.joinCode ? formatCode(route.joinCode) : '');
  const [joinMsg, setJoinMsg] = useState('');
  const [joinErr, setJoinErr] = useState('');
  const [foundGroup, setFoundGroup] = useState<{ code: string; name: string; memberCount?: number } | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  // Someone who came through an invite sees it first. It stays there after they answer, so the reply is in view.
  const [invited, setInvited] = useState(Boolean(route.joinCode));
  const joinFirst = invited || (!data.groups.length && myRequests.some((r) => r.status === 'pending'));

  useEffect(() => {
    if (route.joinCode) {
      setInvited(true);
      setJoinCode(formatCode(route.joinCode));
      void handleLookup(route.joinCode);
    }
  }, [route.joinCode, userId]);

  const netOf = (g: (typeof data.groups)[0]) => {
    const led = ledger(g);
    const me = meOf(g);
    return g.members.reduce((sum, m) => (m.id === me ? sum : sum + led.net(m.id, me)), 0);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give your group a name (like Goa trip or Flat 4B).');
      return;
    }
    if (halfTyped) {
      setError(halfTyped);
      return;
    }
    setError('');
    createGroup(name, friends, pic ?? undefined);
    setPic(null);
    setName('');
    setFriends([]);
  };

  const handleLookup = async (raw: string) => {
    const code = normalizeCode(raw);
    setJoinMsg('');
    setJoinErr('');
    setFoundGroup(null);
    setJoinBusy(true);
    try {
      const res = await lookupInviteCode(code);
      if (res.alreadyIn) {
        setJoinMsg(`You’re already in “${res.name}”.`);
        clearJoinInvite();
      } else if (res.error) {
        setJoinErr(res.error);
      } else if (res.name) {
        setFoundGroup({ code, name: res.name, memberCount: res.memberCount });
      }
    } finally {
      setJoinBusy(false);
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    void handleLookup(joinCode);
  };

  const joinCard = (
    <Card className="stack">
      <SectionTitle>Join a group</SectionTitle>
      {foundGroup ? (
        <div className="panel stack" style={{ gap: 8 }}>
          <p className="small">
            Found <strong>{foundGroup.name}</strong>
            {foundGroup.memberCount ? ` · ${plural(foundGroup.memberCount, 'member')}` : ''}.
          </p>
          <button
            type="button"
            className="btn sm"
            disabled={joinBusy}
            onClick={async () => {
              setJoinBusy(true);
              const err = await requestToJoinGroup(foundGroup.code);
              setJoinBusy(false);
              if (err) setJoinErr(err);
              else {
                setFoundGroup(null);
                setJoinCode('');
                clearJoinInvite();
                setJoinMsg('Request sent! The group owner will review it.');
              }
            }}
          >
            Ask to join
          </button>
          <button
            type="button"
            className="btn ghost sm"
            disabled={joinBusy}
            onClick={() => {
              setFoundGroup(null);
              setJoinCode('');
              clearJoinInvite();
              setJoinMsg('Invitation declined. Nobody was told, and you can use the link again later.');
            }}
          >
            No, thanks
          </button>
        </div>
      ) : null}
      <p className="small muted">Have an invite code from a friend? Paste it below.</p>
      <form className="askrow" onSubmit={handleJoin}>
        <input
          type="text"
          value={joinCode}
          placeholder="XXXX-XXXX"
          aria-label="Invite code"
          maxLength={12}
          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
        />
        <button type="submit" className="btn" disabled={joinBusy}>
          {joinBusy ? 'Checking…' : 'Find'}
        </button>
      </form>
      {joinMsg ? <p className="small muted">{joinMsg}</p> : null}
      {joinErr ? <FieldError message={joinErr} /> : null}
      {myRequests.length ? (
        <div className="list" aria-label="Your requests to join">
          {myRequests.slice(0, 5).map((r) => (
            <div key={r.id} className="item line small">
              <span>{r.groupName}</span>
              <span className={`chip ${r.status === 'pending' ? 'soon' : r.status === 'accepted' ? 'done' : 'plain'}`}>
                {r.status === 'pending' ? 'Waiting for the creator' : r.status === 'accepted' ? 'Accepted' : 'Declined'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );

  return (
    <div className="stack">
      <Title text="Groups" />

      <JoinRequestsBanner
        requests={requests}
        groups={data.groups}
        onAccept={(r, memberId) => void answerJoinRequest(r.id, true, memberId)}
        onDecline={(r) => void answerJoinRequest(r.id, false)}
      />

      {joinFirst ? joinCard : null}

      {data.groups.length ? (
        <GroupList groups={data.groups} netOf={netOf} />
      ) : joinFirst ? null : (
        <Card>
          <p className="muted">No groups yet. Create one below to get started.</p>
        </Card>
      )}

      <Card className="stack" spotlight>
        <SectionTitle>Create a group</SectionTitle>
        <form className="stack" onSubmit={handleCreate}>
          <div className="field">
            <label htmlFor="grp-name">Group name</label>
            <input
              id="grp-name"
              type="text"
              value={name}
              placeholder="e.g. Weekend trek, Flat 4B"
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {pickPic ? (
            <AvatarPicker
              value={pic ?? -1}
              onPick={(k) => {
                setPic(k);
                setPickPic(false);
              }}
            />
          ) : (
            <div className="who2" style={{ alignItems: 'center' }}>
              {pic != null ? <Avatar avatar={pic} name="Group picture" size="sm" /> : null}
              <button type="button" className="link small" onClick={() => setPickPic(true)}>
                {pic != null ? 'Change group picture' : 'Choose a group picture (optional)'}
              </button>
            </div>
          )}
          <FriendsInput friends={friends} onChange={setFriends} onHalfTyped={setHalfTyped} />
          <FieldError message={error} />
          <button type="submit" className="btn wide">
            Create group
          </button>
        </form>
      </Card>

      {joinFirst ? null : joinCard}
    </div>
  );
}
