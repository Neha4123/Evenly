import React from 'react';
import { openDoc } from '../../store/evenlyStore';
import { LEGAL_CONFIG, TERMS_DATE } from '../../utils/constants';
import { Card, Title } from '../ui/Shared';

export function LegalDocScreen({ doc }: { doc: 'privacy' | 'terms' }) {
  const isPrivacy = doc === 'privacy';
  return (
    <div className="stack">
      <div>
        <button type="button" className="link" onClick={() => openDoc(null)}>
          ← Back
        </button>
      </div>
      <Title text={isPrivacy ? 'Privacy policy' : 'Terms & conditions'} focus={false} />
      <p className="small muted">Version {TERMS_DATE} · Operated by {LEGAL_CONFIG.name}</p>

      {isPrivacy ? (
        <Card className="stack">
          <h2>What we store</h2>
          <p className="small">
            Evenly is built by {LEGAL_CONFIG.name}, {LEGAL_CONFIG.about}. In preview mode, your groups, expenses, settlements, and preferences stay only in your browser. When Supabase is connected, shared groups sync securely to your configured database.
          </p>
          <h2>What we never do</h2>
          <p className="small">
            We do not sell your data, run third-party ads, or move money on your behalf. UPI links simply open your own UPI app.
          </p>
          <h2>Contact &amp; erasure</h2>
          <p className="small">
            You can erase your Evenly data anytime from Settings, or write to {LEGAL_CONFIG.email}.
          </p>
        </Card>
      ) : (
        <Card className="stack">
          <h2>Using Evenly</h2>
          <p className="small">
            By using Evenly, you confirm you are at least {LEGAL_CONFIG.minAge} years old and agree to use the app honestly with your friends.
          </p>
          <h2>Payments &amp; balances</h2>
          <p className="small">
            Evenly tracks shared expenses and reminds people after 7 days. It does not process, hold, or guarantee any payments — always verify incoming money in your bank or UPI app before confirming.
          </p>
          <h2>Governing law</h2>
          <p className="small">
            These terms are governed by the laws of {LEGAL_CONFIG.law}. Questions: {LEGAL_CONFIG.email}.
          </p>
        </Card>
      )}
    </div>
  );
}
