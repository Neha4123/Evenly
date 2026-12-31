import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { goBack, openDoc } from '../../store/evenlyStore';
import {
  LEGAL_LAST_UPDATED,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
  TERMS_VERSION,
} from '../../utils/legal';

type Section = { title: string; body: React.ReactNode };

function DocLink({ doc }: { doc: 'privacy' | 'terms' }) {
  return (
    <button type="button" className="link legal-inline-btn" onClick={() => openDoc(doc)}>
      {doc === 'privacy' ? 'Privacy Policy' : 'Terms of Use'}
    </button>
  );
}

// Keep every sentence true: check it against server.ts, erase_me() and buildAiFacts() when those change.
const TERMS: Section[] = [
  {
    title: 'What Evenly does',
    body: (
      <p>
        Evenly records shared costs and works out who owes whom.{' '}
        <strong>It does not move, hold or guarantee money.</strong> You pay each other outside
        Evenly, so check that the money has arrived before you confirm it.
      </p>
    ),
  },
  {
    title: 'Your balances',
    body: (
      <p>
        Balances come from what your group enters, so check them. They are an informal record, not a
        contract. Disagreements are for the people in the group to settle.
      </p>
    ),
  },
  {
    title: 'Using it fairly',
    body: (
      <p>
        You must be 18 or older. Do not add false expenses, pretend to be someone else, harass people
        or break the law. Never enter a PIN, bank password or card number.
      </p>
    ),
  },
  {
    title: 'AI help',
    body: <p>AI answers and bill scans can be wrong. Check them before you use them.</p>,
  },
  {
    title: 'The legal part',
    body: (
      <p>
        Evenly is provided as it is and may have errors or be unavailable. As far as the law allows,
        we are not responsible for payments between people or money that is not paid back. The laws
        of India apply. You can delete your account in Settings at any time. We will ask you to agree
        again if these pages change in an important way.
      </p>
    ),
  },
];

const PRIVACY: Section[] = [
  {
    title: 'What we keep',
    body: (
      <p>
        Your name, email, picture, WhatsApp number, groups, expenses, payments, reminders and
        settings. A friend can add your name and number before you join, to invite you on WhatsApp.
        They send that message themselves. We may count how often
        features are used. We use all this to run Evenly, and there are no ads.
      </p>
    ),
  },
  {
    title: 'Who can see it',
    body: (
      <p>
        People in your group see your name, picture, WhatsApp number and the group’s
        records. We may open records to fix problems. Supabase (database, in Ireland), Render
        (website), Cloudflare (sign-up check) and Google (AI) handle data for us.
      </p>
    ),
  },
  {
    title: 'AI and Google',
    body: (
      <p>
        AI features may send Google what you type, recent chat, bill photos, names, group names,
        balances, and expense names, amounts and dates. We try to remove contact details from text,
        but not from photos. Google may use this data to improve its products, and its reviewers may read
        it. Using AI is optional.
      </p>
    ),
  },
  {
    title: 'Deleting your account',
    body: (
      <p>
        We keep your data until you delete your account in Settings. Then your profile is removed and
        shared groups show “Former member”. Shared expenses stay so other people’s balances are still
        right, and we keep a log of amounts without names. If your login cannot be removed
        automatically, the app asks you to email us to finish.
      </p>
    ),
  },
  {
    title: 'Your choices',
    body: (
      <p>
        Change your details and notifications in Settings. Email us to get or correct your data, or
        to withdraw consent. No online service is completely secure.
      </p>
    ),
  },
];

export function LegalDocScreen({ doc }: { doc: 'privacy' | 'terms' }) {
  const isPrivacy = doc === 'privacy';

  return (
    <article className="legal-page stack">
      <div>
        <button type="button" className="legal-back" onClick={() => goBack(() => openDoc(null))}>
          <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>Back</span>
        </button>
      </div>

      <header>
        <h1 className="title legal-title">{isPrivacy ? 'Privacy Policy' : 'Terms of Use'}</h1>
        <p className="small muted legal-meta">
          Last updated: {LEGAL_LAST_UPDATED} · Version {isPrivacy ? PRIVACY_VERSION : TERMS_VERSION}
        </p>
      </header>

      <div className="card legal-doc">
        {(isPrivacy ? PRIVACY : TERMS).map((s) => (
          <section key={s.title}>
            <h2>{s.title}</h2>
            {s.body}
          </section>
        ))}
        <section>
          <h2>Contact</h2>
          <p>
            <a className="legal-inline-link" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
          </p>
        </section>
      </div>

      <p className="legal-other small">
        <DocLink doc={isPrivacy ? 'terms' : 'privacy'} />
      </p>
    </article>
  );
}
