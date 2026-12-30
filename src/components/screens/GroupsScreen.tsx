import React, { useState } from 'react';
import { createGroup, meOf, setRoute, useStore } from '../../store/evenlyStore';
import { normalizeCode } from '../../utils/format';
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
  const { data, requests } = useStore();
  const [name, setName] = useState('');
  const [friends, setFriends] = useState<Array<{ name: string; phone: string }>>([]);
  const [error, setError] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinMsg, setJoinMsg] = useState('');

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
    setError('');
    createGroup(name, friends);
    setName('');
    setFriends([]);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeCode(joinCode);
    if (code.length < 6) {
      setJoinMsg('Enter the 8-character invite code your friend shared.');
      return;
    }
    const found = data.groups.find((g) => normalizeCode(g.code) === code);
    if (found) {
      setJoinMsg(`You’re already in “${found.name}”.`);
    } else {
      setJoinMsg('In live Supabase mode this looks up and joins your friend’s shared group.');
    }
  };

  return (
    <div className="stack">
      <Title text="Groups" />

      <JoinRequestsBanner
        requests={requests}
        onAccept={() => setRoute({ flash: 'Accepted join request.' })}
        onDecline={() => setRoute({ flash: 'Declined join request.' })}
      />

      {data.groups.length ? (
        <GroupList groups={data.groups} netOf={netOf} />
      ) : (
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
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <FriendsInput friends={friends} onChange={setFriends} />
          <FieldError message={error} />
          <button type="submit" className="btn wide">
            Create group
          </button>
        </form>
      </Card>

      <Card className="stack">
        <SectionTitle>Join a group</SectionTitle>
        <p className="small muted">Have an invite code from a friend? Paste it below.</p>
        <form className="askrow" onSubmit={handleJoin}>
          <input
            type="text"
            value={joinCode}
            placeholder="XXXX-XXXX"
            aria-label="Invite code"
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
          />
          <button type="submit" className="btn">
            Find
          </button>
        </form>
        {joinMsg ? <p className="small muted">{joinMsg}</p> : null}
      </Card>
    </div>
  );
}
