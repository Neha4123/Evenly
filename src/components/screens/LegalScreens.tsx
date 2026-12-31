import React, { useState } from 'react';
import { TEST_MODE } from '../../utils/testing';
import {
  ArrowLeft,
  ChevronDown,
  CreditCard,
  Database,
  FileText,
  Handshake,
  Lock,
  Mail,
  Scale,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { goBack, openDoc } from '../../store/evenlyStore';
import {
  LEGAL_LAST_UPDATED,
  LEGAL_SUBTITLE,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
  TERMS_VERSION,
} from '../../utils/legal';

interface AccordionSection {
  id: string;
  title: string;
  icon: React.ReactNode;
  body: React.ReactNode;
}

function LegalAccordion({
  sections,
  docKey,
}: {
  sections: AccordionSection[];
  docKey: string;
}) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  const toggle = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="legal-acc-list">
      {sections.map((section) => {
        const isOpen = Boolean(openIds[section.id]);
        const panelId = `legal-${docKey}-panel-${section.id}`;
        const triggerId = `legal-${docKey}-trigger-${section.id}`;
        return (
          <section
            key={section.id}
            className="card legal-acc"
            data-open={isOpen ? 'true' : 'false'}
            aria-labelledby={triggerId}
          >
            <button
              id={triggerId}
              type="button"
              className="legal-acc__trigger"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggle(section.id)}
            >
              <span className="legal-icon" aria-hidden="true">
                {section.icon}
              </span>
              <span className="legal-acc__title">{section.title}</span>
              <ChevronDown
                size={18}
                strokeWidth={2.2}
                className="legal-acc__chev"
                aria-hidden="true"
              />
            </button>
            {isOpen ? (
              <div id={panelId} className="legal-acc__body">
                {section.body}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

export function LegalDocScreen({ doc }: { doc: 'privacy' | 'terms' }) {
  const isPrivacy = doc === 'privacy';

  const termsSections: AccordionSection[] = [
    {
      id: 'using-age',
      title: '1. Using Evenly & age eligibility',
      icon: <UserCheck size={18} strokeWidth={2.1} />,
      body: (
        <p>
          By using Evenly, you confirm you are at least 18 years old and will use the platform
          honestly and responsibly to track and settle shared expenses with friends, colleagues,
          and groups.
        </p>
      ),
    },
    {
      id: 'expenses-payments',
      title: '2. Expenses, payments & settlements',
      icon: <CreditCard size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            Balances are informal records calculated from user-entered expenses and may not reflect
            actual payments. You are responsible for reviewing expense details and reporting errors.
          </p>
          <div className="legal-note legal-note--highlight">
            <strong>
              Evenly does not process, hold, transfer, or guarantee payments. Payments happen
              independently via UPI, bank transfer, or cash—always verify incoming money in your bank
              or UPI app before confirming a settlement.
            </strong>{' '}
            Evenly is not responsible for failed, delayed, or incorrect payments.
          </div>
          {TEST_MODE ? (
            <p>
              <strong>During testing:</strong> all settlements in Evenly are simulated. Please do not
              send real money because of anything shown here.
            </p>
          ) : null}
        </>
      ),
    },
    {
      id: 'reminders-ai',
      title: '3. Reminders & AI assistance',
      icon: <Sparkles size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            Evenly may send settlement reminders, including after seven days. Reminders must never be
            misused to harass, threaten, or pressure anyone.
          </p>
          <p>
            AI features may assist with expense parsing, settlement suggestions, and reminder drafts.
            AI outputs can contain errors—always review results before sharing or confirming
            balances.
          </p>
        </>
      ),
    },
    {
      id: 'responsibilities',
      title: '4. User responsibilities',
      icon: <ShieldAlert size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>You agree not to:</p>
          <ul className="legal-list">
            <li>Add false or misleading expenses or misrepresent payment status.</li>
            <li>Impersonate others, harass users, or use Evenly for fraud or unlawful acts.</li>
            <li>Share UPI PINs, banking passwords, or sensitive financial credentials.</li>
          </ul>
          <p>
            Avoid uploading sensitive banking details; expense records are shared with group members
            as described in our{' '}
            <button
              type="button"
              className="link legal-inline-btn"
              onClick={() => openDoc('privacy')}
            >
              Privacy Policy
            </button>
            .
          </p>
        </>
      ),
    },
    {
      id: 'disputes-deletion',
      title: '5. Disputes & account deletion',
      icon: <Handshake size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            Disputes over expenses, balances, or payments must be resolved directly between the
            individuals involved; Evenly does not guarantee recovery of unpaid amounts.
          </p>
          <p>
            You may delete your account in Settings or via email support. Shared expense records may
            remain visible in anonymised form where needed to preserve accurate group balances.
          </p>
        </>
      ),
    },
    {
      id: 'law-contact',
      title: '6. Governing law & contact',
      icon: <Scale size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            Evenly is provided on an “as is” and “as available” basis without guaranteed
            uninterrupted or error-free service. Material term updates will be notified in advance,
            and continued use indicates acceptance where legally appropriate.
          </p>
          <p>
            These terms are governed by the laws of India. Questions or deletion requests:{' '}
            <a className="legal-inline-link" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        </>
      ),
    },
  ];

  const privacySections: AccordionSection[] = [
    {
      id: 'collect',
      title: '1. Information we collect',
      icon: <Database size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>We collect only the information needed to operate Evenly:</p>
          <ul className="legal-list">
            <li>Name, profile details, email or phone number, and authentication credentials.</li>
            <li>Group memberships, invitations, shared expenses, balances, and payment confirmations.</li>
            <li>Notification preferences, consent records, and support requests.</li>
          </ul>
          <p className="legal-note">
            Evenly never collects or stores UPI PINs, banking passwords, or debit card PINs.
          </p>
        </>
      ),
    },
    {
      id: 'use',
      title: '2. How we use your information',
      icon: <Users size={18} strokeWidth={2.1} />,
      body: (
        <ul className="legal-list">
          <li>Create and manage your account, groups, invitations, and expense splits.</li>
          <li>Calculate balances, track settlement confirmations, and send optional reminders.</li>
          <li>Provide AI-assisted features, improve reliability, and answer support requests.</li>
          <li>Maintain platform security and prevent fraud or misuse.</li>
        </ul>
      ),
    },
    {
      id: 'sharing-ai',
      title: '3. Data sharing & AI',
      icon: <Share2 size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            Shared expenses and balances are visible to relevant group members. Necessary data is
            processed through service providers such as Supabase and AI providers strictly to run
            those features.
          </p>
          <p>
            AI requests use minimised expense context and exclude unnecessary personal identifiers or
            financial credentials. Always review AI-generated outputs before acting on them.
          </p>
        </>
      ),
    },
    {
      id: 'security-retention',
      title: '4. Data security & retention',
      icon: <Lock size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            Personal information is kept only as long as reasonably needed to provide the service,
            maintain legitimate records, comply with law, or resolve disputes.
          </p>
          <p>
            Evenly protects records using authentication, access controls, and database Row Level
            Security (RLS), though no online service can guarantee absolute security.
          </p>
        </>
      ),
    },
    {
      id: 'rights-deletion',
      title: '5. Your rights & account deletion',
      icon: <FileText size={18} strokeWidth={2.1} />,
      body: (
        <>
          <p>
            You can request access, correction, account deletion, consent withdrawal, or changes to
            notification preferences via Settings or{' '}
            <a className="legal-inline-link" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
          <p>
            When you delete your account, your personal profile is removed; shared group records may
            remain in anonymised form so other members’ balances stay accurate. See also our{' '}
            <button
              type="button"
              className="link legal-inline-btn"
              onClick={() => openDoc('terms')}
            >
              Terms of Use
            </button>
            .
          </p>
        </>
      ),
    },
  ];

  return (
    <article className="legal-page stack">
      <div>
        <button
          type="button"
          className="legal-back"
          onClick={() => goBack(() => openDoc(null))}
        >
          <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>Back</span>
        </button>
      </div>

      <header className="card legal-hero">
        <div className="legal-hero__badge" aria-hidden="true">
          {isPrivacy ? (
            <Lock size={24} strokeWidth={2.1} />
          ) : (
            <ShieldCheck size={24} strokeWidth={2.1} />
          )}
        </div>
        <h1 className="title legal-hero__title">
          {isPrivacy ? 'Privacy Policy' : 'Terms of Use'}
        </h1>
        <p className="small muted legal-hero__meta">
          Last updated: {LEGAL_LAST_UPDATED} · Version {isPrivacy ? PRIVACY_VERSION : TERMS_VERSION}
        </p>
        <p className="legal-hero__subtitle">
          {isPrivacy
            ? 'Clear, transparent handling of your shared expense data.'
            : `“${LEGAL_SUBTITLE}”`}
        </p>
      </header>

      <LegalAccordion
        key={doc}
        docKey={doc}
        sections={isPrivacy ? privacySections : termsSections}
      />

      <section className="card legal-support" aria-label="Contact information">
        <div className="legal-section__head">
          <span className="legal-icon" aria-hidden="true">
            <Mail size={18} strokeWidth={2.1} />
          </span>
          <h2>{isPrivacy ? 'Privacy & Support Contact' : 'Contact Information'}</h2>
        </div>
        <p className="small muted">
          For questions, concerns or account deletion requests, contact:
        </p>
        <a className="legal-email-link" href={`mailto:${SUPPORT_EMAIL}`}>
          <Mail size={16} strokeWidth={2.1} aria-hidden="true" />
          <span>{SUPPORT_EMAIL}</span>
        </a>
        <div className="acts" style={{ marginTop: 4 }}>
          {isPrivacy ? (
            <button type="button" className="btn ghost sm" onClick={() => openDoc('terms')}>
              Read Terms of Use
            </button>
          ) : (
            <button type="button" className="btn ghost sm" onClick={() => openDoc('privacy')}>
              Read Privacy Policy
            </button>
          )}
        </div>
      </section>
    </article>
  );
}
