<div align="center">

<img src="./docs/assets/evenly-logo.svg" alt="evenly logo" width="88" height="88" />

# evenly

**Split expenses, not friendships.**

AI-powered expense splitting and smarter group settlements.

<p>
  <img src="https://img.shields.io/badge/AI%20Powered-Gemini%20API-176B50?style=flat-square&logoColor=white" alt="AI Powered" />
  <img src="https://img.shields.io/badge/Mobile%20First-Responsive%20UI-1F8A66?style=flat-square" alt="Mobile First" />
  <img src="https://img.shields.io/badge/TypeScript-7.0.2-176B50?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/SQL-PostgreSQL-2E7D60?style=flat-square&logo=postgresql&logoColor=white" alt="SQL" />
  <img src="https://img.shields.io/badge/React-19.0.1-176B50?style=flat-square&logo=react&logoColor=white" alt="React" />
  <img src="https://img.shields.io/badge/Vite-8.3.0-1F8A66?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Supabase-Auth%20%26%20RLS-176B50?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/Unit%20Tests-51%2F51%20passing-10B981?style=flat-square" alt="Unit Tests Passing" />
  <img src="https://img.shields.io/badge/Evenly%20Plus-Prototype%20Demo-0F4A38?style=flat-square" alt="Evenly Plus" />
</p>

<p>
  <a href="#overview">Overview</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#evenly-plus">Evenly Plus</a> ·
  <a href="#tech-stack">Tech Stack</a> ·
  <a href="#testing">Testing</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

</div>

---

## Overview

**evenly** is a mobile-first shared-expense management web application built for friends, flatmates, and travel groups who want clear balances and less awkward follow-ups.

It brings group expense tracking, flexible bill splitting, two-step settlement confirmation, WhatsApp-ready reminders, and optional AI assistance into one calm, forest-green fintech interface.

**Core product objective:** Help groups settle shared expenses within **7 days**. This 7-day window drives the in-app progress bars, due-date chips, and reminder prompts as a product goal—not a claim of already-achieved user metrics.

> Evenly is a ledger and coordination tool. It does **not** hold, transfer, or process real money.

---

## Features

| | Feature | Description | Status in Code |
| :---: | --- | --- | --- |
| 👥 | **Group Expense Management** | Create and manage shared groups, invite codes, member lists, avatars, and group settings. | Implemented |
| ➗ | **Flexible Splitting** | Equal, exact amount, percentage, weight, and itemised splits with automatic paise-accurate remainder distribution. | Implemented |
| 🧾 | **Manual Expense Entry** | Add, edit, review, and cancel expenses with built-in calculator support and payer/participant tracking. | Implemented |
| 📲 | **WhatsApp Invitations** | Generate shareable invite codes and validated `wa.me` links for inviting friends directly. | Implemented |
| 🔔 | **Payment Reminders** | Draft polite, ready-to-copy or WhatsApp-ready reminders with tone selection and reminder history. | Implemented |
| 🤝 | **Settlement Tracking** | Track open FIFO balances with a 7-day countdown, simulated settlements, and receiver confirmation. | Implemented |
| 🤖 | **AI Expense Assistant** | Server-proxied Gemini assistant for Q&A, natural-language expense parsing, reminder drafting, and bill scanning with graceful local fallbacks. | Implemented |
| 🔐 | **Authentication & Privacy** | Email/password auth via Supabase Auth, optional interactive preview mode when unconfigured, legal docs, and privacy-first PII redaction before AI prompts. | Implemented |
| 📊 | **Admin Analytics** | Server-gated admin dashboard (`is_admin()` / `scoreboard_totals()`) for settlement velocity, account totals, and group health. | Implemented |
| ✨ | **Interactive UI & Motion** | Custom zero-dependency motion components (`AuroraBg`, `SpotlightCard`, `DotGrid`, `StarBorder`, `RubberSegment`, `Magnet`, `TextType`, `ShimmerBlock`) respecting `prefers-reduced-motion`. | Implemented |
| ⭐ | **Evenly Plus Prototype** | Optional demo tier unlocking AI receipt scanning, AI item-wise splitting, AI-personalized reminders, and smart settlement insights in local browser state. | Prototype |

---

## How It Works

```mermaid
flowchart LR
    A[Create Account] --> B[Create Group]
    B --> C[Invite Friends]
    C --> D[Add Expense]
    D --> E[Split Expense]
    E --> F[Track Balances]
    F --> G[Send Reminders]
    G --> H[Settle Balance]
    H --> I[Confirm Settlement]

    classDef primary fill:#176B50,stroke:#0F4A38,color:#FFFFFF,stroke-width:1.5px;
    classDef secondary fill:#DCEBE1,stroke:#176B50,color:#1D2421,stroke-width:1.5px;
    classDef accent fill:#1F8A66,stroke:#0F4A38,color:#FFFFFF,stroke-width:1.5px;

    class A,D,H primary;
    class B,C,F,G secondary;
    class E,I accent;
```

**Important:** Evenly tracks expenses, balances, and confirmations. During the pilot every settlement is simulated and no real money moves. Both sides stay aligned through a two-step flow: one friend simulates the settlement, and the other confirms it.

---

## Onboarding & Notifications

- **First-Time Registration:** Collects full name, email address, optional phone number, password, and an unchecked-by-default WhatsApp consent checkbox (*“Send me important updates and settlement reminders on WhatsApp.”*). No UPI ID, payment details, or subscription is required at signup.
- **6-Digit Email OTP Verification:** Dedicated verification screen with the original Evenly logo, six individual digit boxes, auto-focus advancement, clipboard paste support, back button, resend countdown timer (60 seconds), and clear loading/error states. Uses Supabase Auth (`supabase.auth.verifyOtp` / `supabase.auth.resend`) with the custom template in `supabase/email-templates/confirm-signup-otp.html` (`{{ .Token }}`). Accounts are verified only after successful OTP validation; existing users sign in normally without triggering another welcome email.
- **Original Evenly Logo Integration:** Reuses the exact existing `LogoMark` vector across signup, login, OTP verification, email templates, and optional WhatsApp headers. Exposed at `/public/evenly-logo.svg` for app display; host a PNG export over public HTTPS (for example, `https://YOUR_APP_DOMAIN/evenly-logo.png`) for email clients and WhatsApp Cloud API headers. Never use Base64 images or localhost URLs in emails.
- **Branded Welcome Email (Supabase Edge Function + Resend):** Triggered automatically once per newly verified user via `supabase/functions/send-welcome-notifications` (`Subject: Welcome to Evenly! 💚`). Includes responsive green branding, centered logo (`alt="Evenly Logo"`), **Open Evenly** CTA button, and Evenly-only footer. Enforced idempotently via `welcome_email:<user_id>`.
- **Optional WhatsApp Business API Welcome:** Only runs when the user provided a valid phone number, explicitly opted in, and official Meta WhatsApp Cloud API secrets are configured. Fails/skips gracefully without fake delivery confirmations or blocking registration.
- **Notification Preferences:** Under **Settings → Notification preferences**, users control Email notifications, WhatsApp notifications (with one-click consent withdrawal), Group invitations, Expense updates, and Settlement reminders.
- **Admin Notification Overview:** Server-gated inside the Admin dashboard (`admin_notification_overview()` RPC), showing user verification counts, provider submissions vs. confirmed deliveries, failures, masked user refs, and secure retry controls for failed welcome notifications.

---

## Evenly Plus

Core expense splitting, group management, invitations, basic reminders, and settlement tracking remain free. **Evenly Plus** is an optional subscription prototype featuring four AI-assisted upgrades:

1. **AI Receipt Scanning** — Upload or capture receipts to extract merchant name, date, line items, quantities, taxes, service charges, and totals for review before saving.
2. **AI Item-Wise Expense Splitting** — Assign individual items to specific group members with automatic proportional tax and service-charge allocation.
3. **AI-Personalized Payment Reminders** — Generate respectful reminders across four tones (`casual`, `friendly`, `polite`, and `professional`).
4. **Smart Settlement Insights** — Surface pending balance aging, top outstanding pairs, and settlement pace summaries directly inside the app.

### Proposed Pricing

| Plan | Proposed Price | Notes |
| --- | :---: | --- |
| **Monthly** | **₹99/month** | Flexible monthly option |
| **Yearly** | **₹799/year** | Save **₹389/year** vs. monthly billing |

<p align="center">
  <sub>Demo mode: No payment will be charged.</sub>
</p>

---

## Tech Stack

All versions below are verified directly from `package.json`, `tsconfig.json`, `vite.config.ts`, `server.ts`, and `supabase/`.

### Languages
- ![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-176B50?style=flat-square&logo=typescript&logoColor=white) Application UI, state, utilities, tests, and Express server
- ![SQL](https://img.shields.io/badge/SQL-PostgreSQL-2E7D60?style=flat-square&logo=postgresql&logoColor=white) Schema, Row-Level Security policies, triggers, and RPCs (`supabase/`)
- ![CSS](https://img.shields.io/badge/CSS-Tailwind%20v4-1F8A66?style=flat-square&logo=css3&logoColor=white) Design tokens, dark mode, motion, and responsive layouts
- ![HTML5](https://img.shields.io/badge/HTML5-Entry-0F4A38?style=flat-square&logo=html5&logoColor=white) Metadata, Open Graph tags, and inline SVG favicon

### Frontend
- **React** `^19.0.1` & **React DOM** `^19.0.1`
- **Vite** `^8.3.0` (with `@vitejs/plugin-react ^6.1.1`)
- Client-side store & `localStorage` persistence for the local Evenly Plus demo (`evenly_plus_demo_v1`)

### UI & Styling
- **Tailwind CSS** `^4.3.3` via `@tailwindcss/vite ^4.3.3` and **Autoprefixer** `^10.4.21`
- **Lucide React** `^0.546.0` icons
- Custom zero-dependency motion components in `src/components/ui/MotionBits.tsx`
- Self-hosted **Manrope** and **Inter** WOFF2 fonts (`public/fonts/`)

### Backend & APIs
- **Express** `^4.21.2` (`server.ts`) mounting Vite middleware in development and serving `dist/` in production
- Server-side endpoints: `GET /api/health`, `GET /api/ai/status`, `POST /api/ai/ask`, `POST /api/ai/remind`, `POST /api/ai/parse-expense`, `POST /api/ai/scan-bill`
- Security middleware: CSP, HSTS (production), CORP, `Cache-Control: no-store` on `/api/*`, CSRF `Origin` validation, recursive unsafe-key rejection, rate limiting, and JPEG/PNG/WebP magic-byte image checks

### Database & Auth
- **Supabase JS** `^2.121.0` (`@supabase/supabase-js`)
- Supabase Auth (email/password) and JWT verification via `/auth/v1/user`
- PostgreSQL schema with Row-Level Security (17 tables enabled in `supabase/schema.sql`) and non-destructive migration script (`supabase/upgrade_existing.sql`)

### AI Integrations
- **@google/genai** `^2.4.0` using `client.interactions.create(...)` (`model: 'gemini-helium'`) server-side only
- PII redaction (`redactPii`) for emails, UPI IDs, and phone numbers prior to prompting
- Built-in client-side fallback templates when AI is unconfigured or unavailable

### Testing & QA
- Node.js built-in test runner (`node:test` + `node:assert/strict`) executed via `tsx` (`^4.21.0`)
- Type checking via TypeScript (`npm run lint` → `tsc --noEmit`)
- Dependency vulnerability auditing via `bun audit`

### Tooling & Deployment
- **Bun** lockfile (`bun.lock`)
- **esbuild** `^0.25.0`, **tsx** `^4.21.0`, **dotenv** `^17.2.3`
- Build command: `npm run build` (`vite build`, sourcemaps disabled)
- Start command: `npm run start` (`node server.ts`)

---

## Architecture

```mermaid
flowchart TB
    User([User · Mobile / Desktop])

    subgraph Client["Frontend · React 19 + Vite 8 + Tailwind v4"]
        UI[Screens & MotionBits UI]
        Store[evenlyStore & Ledger Utils]
        PlusDemo[Plus Demo State · localStorage]
    end

    subgraph Server["Backend Proxy · Express (server.ts)"]
        Sec[Security Middleware · CSP · CSRF · Rate Limit]
        AuthCheck[Supabase JWT Verification]
        AIRoutes[/api/ai/* Routes + PII Redaction/]
    end

    subgraph Supabase["Supabase Platform"]
        SAuth[Supabase Auth]
        PG[(PostgreSQL + RLS + RPCs)]
        Admin[Admin Analytics RPCs]
    end

    Gemini([Gemini API · @google/genai])

    User --> UI
    UI --> Store
    UI --> PlusDemo
    Store -->|Auth & Data RPCs| SAuth
    Store -->|Parameterized Queries| PG
    UI -->|Admin View| Admin
    UI -->|Bearer JWT| Sec
    Sec --> AuthCheck
    AuthCheck --> SAuth
    AuthCheck --> AIRoutes
    AIRoutes --> Gemini

    classDef dark fill:#252C29,stroke:#0F4A38,color:#FFFFFF,stroke-width:1.5px;
    classDef green fill:#176B50,stroke:#0F4A38,color:#FFFFFF,stroke-width:1.5px;
    classDef mint fill:#DCEBE1,stroke:#176B50,color:#1D2421,stroke-width:1.5px;

    class User,Gemini dark;
    class Sec,AuthCheck,AIRoutes,SAuth,PG,Admin green;
    class UI,Store,PlusDemo mint;
```

---

## Testing

See [Security and Testing](#security-and-testing) for the commands and latest results.

---

## Product Metrics

The following KPIs are **proposed targets for measurement** once live usage data is collected—they are **not** measured results:

| Metric | Definition | Status |
| --- | --- | :---: |
| **7-Day Settlement Rate** | Share of confirmed settled value paid within 7 days of expense creation | Proposed — not yet measured |
| **Expense Creation Time** | Median time from opening "Add expense" to saving a valid split | Proposed — not yet measured |
| **Reminder-to-Settlement Conversion** | Share of sent reminders followed by a confirmed settlement within 48 hours | Proposed — not yet measured |
| **Group Activation Rate** | Share of new groups that record at least 2 members and 1 expense within 24 hours | Proposed — not yet measured |
| **Receipt Scan Review Accuracy** | Share of AI-extracted receipt fields accepted without manual correction | Proposed — not yet measured |
| **Evenly Plus Interest** | Share of active users exploring or activating the Evenly Plus demo flow | Proposed — not yet measured |
| **Weekly Active Groups** | Unique non-test groups logging expenses or settlements in a rolling 7-day window | Proposed — not yet measured |

---

## Product Screenshots

No permanent screenshot images are currently committed to this repository. Once finalized UI captures are added under `docs/assets/`, they can be linked here directly without broken image paths.

---

## Project Structure

```text
.
├── docs/
│   └── assets/
│       └── evenly-logo.svg            # Exported logo mark for documentation
├── public/
│   └── fonts/                         # Self-hosted Inter & Manrope WOFF2 fonts
├── src/
│   ├── components/
│   │   ├── plus/
│   │   │   └── PlusFeaturesLab.tsx    # Interactive Evenly Plus feature demos
│   │   ├── screens/                   # 16 application screens (Home, Groups, Plus, Analytics, etc.)
│   │   └── ui/                        # Shared primitives, Avatar, and MotionBits suite
│   ├── data/
│   │   └── sampleData.ts              # Sample preview dataset (used when Supabase is unset)
│   ├── lib/
│   │   ├── ai.ts                      # Client helpers for /api/ai/* routes & fallbacks
│   │   └── supabase.ts                # Supabase client initialization
│   ├── store/
│   │   └── evenlyStore.ts             # App state, sync orchestration, and Plus demo state
│   ├── types/
│   │   └── evenly.ts                  # Shared TypeScript interfaces
│   ├── utils/
│   │   ├── ledger.ts                  # Paise math, splits, FIFO lots, validation & diffing
│   │   ├── ledger.test.ts             # Unit tests for ledger logic (10 tests)
│   │   ├── plus.ts                    # Pricing, item-wise split math, reminders & insights
│   │   ├── plus.test.ts               # Unit tests for Evenly Plus logic (5 tests)
│   │   ├── onboarding.ts              # Phone E.164, 6-digit OTP, welcome email & WhatsApp helpers
│   │   ├── onboarding.test.ts         # Unit tests for onboarding & notification logic (6 tests)
│   │   ├── adminAuth.ts               # Single-admin authorization & sample-preview guards
│   │   ├── adminAuth.test.ts          # Unit tests for single-admin authorization (5 tests)
│   │   ├── avatarsData.ts             # Inline SVG avatar definitions
│   │   ├── constants.ts               # App constants & status metadata
│   │   ├── format.ts                  # Currency, date, UPI & WhatsApp URL formatters
│   │   └── sync.ts                    # Sync helpers
│   ├── App.tsx                        # Main application shell & navigation
│   ├── index.css                      # Tailwind v4 import, theme tokens & motion styles
│   └── main.tsx                       # React entry point
├── supabase/
│   ├── email-templates/
│   │   └── confirm-signup-otp.html    # 6-digit OTP Supabase Auth email template
│   ├── functions/
│   │   └── send-welcome-notifications/
│   │       └── index.ts               # Deno Edge Function (Resend + WhatsApp Cloud API)
│   ├── security_hardening.sql         # Checks on every change; safe to repeat
│   ├── bill_amount_rules.sql          # Bill amount rule; safe to repeat
│   ├── database_integrity.sql         # Money log, totals, locking, repeats, speed; safe to repeat
│   ├── database_integrity_undo.sql    # Takes database_integrity.sql away again
│   ├── testing_mode.sql               # Marks pilot records as simulated; safe to repeat
│   ├── live_updates.sql               # Tells open apps that something changed; safe to repeat
│   ├── labels_and_pilot_numbers.sql   # Categories, group pictures, admin totals; safe to repeat
│   ├── enforce_single_admin.sql       # Single-admin DB constraints, hardened is_admin() & trigger
│   ├── onboarding_notifications.sql   # Preferences, delivery log, RLS & admin overview RPC
│   ├── schema.sql                     # Fresh database schema, RLS & RPC definitions
│   └── upgrade_existing.sql           # Non-destructive upgrade migration for existing DBs
├── EVENLY_SECURITY_AUDIT.md           # Detailed security & readiness audit report
├── .env.example                       # Placeholder environment variable template
├── index.html                         # HTML entry & metadata
├── metadata.json                      # Application name, description & capabilities
├── package.json                       # Dependencies & scripts
├── server.ts                          # Express server, security headers & Gemini proxy
├── tsconfig.json                      # TypeScript compiler configuration
└── vite.config.ts                     # Vite build & plugin configuration
```

---

## Installation

### Prerequisites
- Node.js 20+ (or Bun)
- A Supabase project *(optional — leave Supabase variables blank to explore preview mode with sample data)*
- A Gemini API key *(optional — AI endpoints fall back cleanly when unconfigured)*

### 1. Clone and install dependencies

```bash
git clone <your-repository-url>
cd evenly
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your own values (never commit real keys):

```bash
cp .env.example .env.local
```

```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"

# Optional Supabase client configuration (leave blank for sample preview mode)
VITE_SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="YOUR_SUPABASE_PUBLISHABLE_KEY"

# Optional toggles
VITE_AI_ENABLED="false"
VITE_PUSH_KEY=""
VITE_TURNSTILE_KEY=""
```

### 3. Apply database schema (when using Supabase)

- **New database:** Run `schema.sql`, `onboarding_notifications.sql`, `legal_consent_migration.sql`, `enforce_single_admin.sql`, `security_hardening.sql`, `bill_amount_rules.sql` and `database_integrity.sql` from `supabase/` in the Supabase SQL Editor, in this order.
- **Existing database:** Run `upgrade_existing.sql`, then the same six files after it. The last three always run in this order: `security_hardening.sql`, `bill_amount_rules.sql`, `database_integrity.sql`. Run those three again after any file before them.
- **Health check:** `select * from app.health_check();` in the SQL Editor compares all balances with the records. Every row should say 0.
- **Database tests:** `bash tests/security/stack.sh up existing` (or `fresh`), then `npm run test:database`. Findings and results: [EVENLY_DATABASE_AUDIT.md](EVENLY_DATABASE_AUDIT.md).
- **Testing mode:** Run `testing_mode.sql` after all of the above. It gives expenses and settlements a `simulated` mark that the app cannot change. `TEST_MODE` in `src/utils/testing.ts` removes every payment link and UPI ID from the app.
- **Live notifications:** Run `live_updates.sql` after `testing_mode.sql`, before deploying the matching app version. Without it the app still checks every 30 seconds. Browser test: `LIVE=1 bash tests/security/stack.sh up existing`, `npm run build`, then `npx tsx --test tests/e2e/live.test.ts`.
- **Categories, group pictures and pilot numbers:** Run `labels_and_pilot_numbers.sql` after `live_updates.sql` and before deploying the matching app version. The app cannot load groups without it.
- **Bill amounts:** A bill must be more than ₹1 with at most two decimals, and there is no business maximum. The rule is in `src/utils/bill.ts` (form and server) and `supabase/bill_amount_rules.sql` (database). Run the SQL file before deploying the matching app version, otherwise bills above ₹1 crore are refused by the old database limit.

### 4. Configure Auth OTP template & Edge Function (welcome email + optional WhatsApp)

1. In **Supabase Dashboard → Authentication → Email Templates → Confirm signup**, paste the HTML from `supabase/email-templates/confirm-signup-otp.html` (uses `{{ .Token }}` for a 6-digit code instead of a link) and replace `https://YOUR_APP_DOMAIN/evenly-logo.png` with your public HTTPS logo URL.
2. Deploy the Edge Function and configure server-side secrets (never prefix with `VITE_`):

```bash
supabase link --project-ref <YOUR_PROJECT_REF>
supabase functions deploy send-welcome-notifications
supabase secrets set \
  RESEND_API_KEY="YOUR_RESEND_API_KEY" \
  EMAIL_FROM="Evenly <welcome@yourdomain.com>" \
  PUBLIC_APP_URL="https://YOUR_APP_DOMAIN" \
  PUBLIC_LOGO_URL="https://YOUR_APP_DOMAIN/evenly-logo.png" \
  ALLOWED_ORIGIN="https://YOUR_APP_DOMAIN"
```

Optional Meta WhatsApp Business Cloud API secrets (if omitted, WhatsApp stays gracefully disabled without blocking signup):

```bash
supabase secrets set \
  WHATSAPP_ACCESS_TOKEN="YOUR_META_ACCESS_TOKEN" \
  WHATSAPP_PHONE_NUMBER_ID="YOUR_PHONE_NUMBER_ID" \
  WHATSAPP_API_VERSION="v21.0" \
  WHATSAPP_WELCOME_TEMPLATE="YOUR_APPROVED_TEMPLATE_NAME" \
  WHATSAPP_TEMPLATE_LANG="en"
```

### 5. Run locally

```bash
npm run dev
```

The app and API proxy start on `http://localhost:3000`.

### 6. Build, type-check, and test

```bash
npm run lint
npm run build
npm test
```

---

## Privacy, Consent & User Trust

Evenly is built around clear, transparent handling of shared expense records, age eligibility, and user trust:

- **Terms of Use & Privacy Policy:** Short, plain-language pages at `/terms` and `/privacy` (Last updated: `31 December 2026`, versions `v1.1`; change the version in `src/utils/legal.ts` and everyone is asked to agree again) accessible before and after sign-in, with History API back navigation that preserves the in-progress signup form in memory (without saving passwords to `localStorage`).
- **Mandatory Signup Consent & 18+ Eligibility:** All signup flows display an initially unchecked, mandatory checkbox immediately above the create-account/continue button: *"I confirm that I am at least 18 years old and agree to Evenly’s Terms of Use and Privacy Policy."* Submission is blocked unless accepted. Returning users who already accepted the active version are not prompted repeatedly.
- **Dedicated Consent Gate (OAuth & Policy Updates):** Signed-in accounts missing a current consent record or holding an outdated policy version are routed to a focused consent gate before accessing protected application screens.
- **Versioned Consent Storage & RLS:** Run `supabase/legal_consent_migration.sql` in the Supabase SQL Editor (idempotent; safe to re-run). It creates `public.user_consents` with a unique `(user_id, terms_version, privacy_version)` index, strict Row Level Security (`auth.uid() = user_id` for reads/inserts; updates/deletes blocked from client roles), the authenticated `record_user_consent()` and `get_my_latest_consent()` RPCs, and the `init_consent_from_signup()` trigger on `auth.users` so consent is recorded only when account creation succeeds.
- **Payment Verification Limitations:** Evenly never processes, holds, transfers, or guarantees payments. During the pilot there are no payment links and no UPI IDs in the app, and every settlement is simulated.
- **AI Transparency:** AI features process limited expense context (with email addresses, UPI IDs, and phone numbers stripped via `redactPii()` on balance summaries) to assist with summaries, parsing, and reminders. Users should always review AI suggestions before sharing or confirming balances.
- **Account Deletion:** Settings → **Account & Privacy** provides a confirmation dialog explaining that personal profile details are removed while shared group records may remain visible in anonymised form (`Former member`) for other group members. `POST /api/account/delete` executes `erase_me()` under the authenticated user's JWT and permanently removes the Supabase Auth login record when the optional server-only `SUPABASE_SERVICE_ROLE_KEY` is configured; if that secret is absent, it honestly reports profile erasure/anonymisation and provides a direct support request email (`neha.r.connect@gmail.com`).
- **Environment Variables (names only — never store secret values in client code):**
  - `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (public client config)
  - `SUPABASE_SERVICE_ROLE_KEY` (optional, **server-side only** — enables automatic full Auth account deletion via `/api/account/delete`)
  - `GEMINI_API_KEY` (optional, server-side only)

---

## Security and Testing

Checked on 31 December 2026 on a local copy with invented people. Details and limits are in [EVENLY_SECURITY_AUDIT.md](EVENLY_SECURITY_AUDIT.md). The database points need `supabase/security_hardening.sql` to be installed.

- **Sign-in:** email codes expire and work once; the AI, consent and account deletion routes refuse requests without a valid session.
- **Row-level security:** on for every table. Outsiders and visitors read nothing; people who left a group lose access.
- **Groups:** only the creator lets people in, renames, invites or deletes. Nobody can change a joined friend's name or UPI ID.
- **Expenses:** amounts, shares, dates and people are checked in the database, and a repeated request counts once.
- **Settlement:** only the receiver confirms, once, and a payment cannot be more than what is owed.
- **AI privacy:** emails, UPI IDs and phone numbers are removed before a request goes to the AI provider. Names, group names, amounts and the expenses of the group in question are sent.
- **Limits of the prototype:** Evenly moves no money and cannot check that a UPI payment arrived. Evenly Plus charges nothing.

| Tests | Command | Result |
| --- | --- | --- |
| Unit | `npm test` | 108 of 108 |
| Assistant, with a stand-in AI model ([report](EVENLY_ASSISTANT_AUDIT.md)) | `npm run test:assistant` | 82 of 82 |
| Database, sign-in, server | `npm run test:stack up existing`, then `npm run test:security` | 131 of 131 |
| Browser journey with four people | `npm run build`, then `npm run test:e2e` | 13 of 13 |

The last two need Docker and Postgres and never touch a real project. Run them again after `npm run test:stack up fresh`, and stop with `npm run test:stack down`.

---

## Roadmap

All items below are **future scope** and not yet implemented in production:

- **CSV / PDF expense exports** — Let users export group histories and itemized summaries cleanly.
- **Push notifications & scheduled nudges** — Opt-in Web Push reminders synced with the 7-day settlement cycle.
- **Production payment-link & billing integration** — Evaluate real subscription billing only after validating willingness to pay.
- **Enhanced multilingual & OCR support** — Broaden regional receipt parsing and reminder language options.

---

<div align="center">

**evenly**

*Split expenses, not friendships.*

</div>
