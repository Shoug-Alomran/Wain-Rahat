# Wain Rahat? · وين راحت؟

Track where your money went. Paste your bank SMS messages (Arabic or English, from
the major Saudi banks and wallets) or add transactions manually. Wain Rahat parses,
categorizes and analyzes your spending.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Firebase (Auth + Cloud Firestore, server-side Admin SDK) · Recharts · Zod · Vitest

---

## Features

- **Paste SMS**: paste one or hundreds of messages at once. Each one is parsed for amount, currency, merchant, date/time (Asia/Riyadh), type (purchase, transfer, withdrawal, refund, deposit), card last 4 and bank. You review and edit an editable preview before saving. Duplicates are detected and skipped, and messages that can't be parsed (OTP, declined, promotions…) are flagged.
- **Import a bank statement**: upload a PDF (including password-protected), Excel (`.xlsx`/`.xls`) or CSV statement for one of your accounts. The file is read in your browser; the extracted rows go to the server for the preview and saving, not the file itself. Columns are detected from Arabic or English headers and can be corrected before the preview. Re-importing an overlapping statement skips rows already saved, and rows that look like an SMS you already imported are flagged. You can set the account balance from the statement's closing balance.
- **Manual entry**, plus edit and delete for any transaction.
- **Categories**: 12 defaults, auto-categorized by merchant (Jahez → Food, ALDREES → Fuel…). The app **remembers your corrections**. You can create, rename, recolor, re-icon and delete categories.
- **Dashboard**:
  - Today / week / month / year / custom range, bucketed by day, week, month or year.
  - Totals for spent, income and net, plus transaction count and average daily spend.
  - Comparison with the previous period.
  - Charts for spending over time, by category, by day of week and by hour.
  - Top merchants, biggest transactions and detected recurring payments.
  - Optional monthly budgets per category, with alerts.
- **Transactions**: search, filter (category, type, kind, bank, dates, amounts), sort and paginate. Export to **CSV**, and get a **monthly summary as PDF** (a print-optimized page saved with the browser's "Save as PDF"; it renders Arabic/RTL correctly).
- **Accounts**: add bank accounts, cards and wallets with their current balance, and see each balance plus the total. Pasted SMS are matched to an account by bank and card or account last 4. **Transfers between your own accounts** can be recorded directly, are paired automatically when both SMS arrive (same amount, out of one account and into another, within an hour), or can be linked by hand. They move balances but are left out of spending and income.
- **Spending plan**: enter the money you receive regularly (per day, week, month or year) and how much you want to save. The app shows what is left to spend this month, how much you can spend per day, week, month and year, and a prediction from your last 90 days of spending (it needs at least 14 days).
- **Bilingual** Arabic (RTL) and English (LTR). Mobile-first, with light, dark and system themes. Times show in 12-hour format and amounts as `1,250.00 SAR` / `١٬٢٥٠٫٠٠ ر.س`.

## Security

| Area | How |
|---|---|
| Auth | Firebase Auth: email + password (email verification required before first use) and Google sign-in, password reset by email, optional **TOTP 2FA** (Identity Platform) |
| Sessions | The browser signs in with the Firebase client SDK using **in-memory persistence**. The ID token is exchanged right away at `/api/auth/session` for a Firebase **session cookie** (`__session`: HTTP-only, Secure, SameSite=Lax, 14 days). The exchange accepts only fresh sign-ins (≤ 5 min) with a verified email. Every request verifies the cookie with **revocation checks**, so "sign out of all devices" (`revokeRefreshTokens`) takes effect immediately. No token is kept in localStorage or IndexedDB. |
| Data isolation | All data lives under `users/{uid}`, where `uid` comes only from the verified session cookie. Reads and writes happen on the server through the Admin SDK. **Firestore Security Rules deny all direct client access** (`firestore.rules`), so the browser has no path to the database. Category ids sent by the client are checked against the user's own categories. |
| 2FA | Enabling or disabling TOTP first requires signing in again. Turning it off sends a fresh ID token to the server, which checks that it belongs to the same user and is recent, so a stolen session cookie alone can't remove the second factor. |
| Rate limiting | Session creation (per IP), SMS parse and save, and CSV export, shared across instances through Firestore (`rateLimits/*`, with an in-memory fallback). The password check itself runs at Firebase, which applies its own brute-force throttling (`auth/too-many-requests`). See **Limitations**. |
| Input | Every Server Action and Route Handler validates with **Zod**. Control characters are stripped and lengths capped. Document ids are pattern-checked. CSV export is protected against formula injection. Redirects use only safe relative `next` URLs. |
| Card data | Card numbers, account numbers and IBANs are **masked to the last 4 digits** before anything is stored or echoed back. Only `cardLast4` is stored. |
| Privacy | Raw SMS text is **not stored by default** (Settings → "Store the original SMS text"). Turning it off erases stored texts. **Delete my account and all data** recursively deletes `users/{uid}` and then the Firebase Auth user. |
| Headers | Per-request nonce **CSP** (`script-src 'nonce-…' 'strict-dynamic'`, `connect-src`/`frame-src` limited to Firebase and Google sign-in), HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, COOP `same-origin-allow-popups` (needed for the Google popup) |

## Data model (Cloud Firestore)

```
users/{uid}                         profile: displayName, language, theme, storeRawSms, budgetAlertPct,
                                    savingsGoal { amount, frequency }
users/{uid}/categories/{id}         slug, name (null = translated default), color, icon, isDefault
users/{uid}/transactions/{id}       amount, currency, type, kind, categoryId, merchant, merchantKey,
                                    occurredAt, bank, cardLast4, paymentMethod, source, rawSms, note,
                                    accountId, transferId (shared by both legs of an own-account transfer)
                                    dateOnly (statement rows with no time, stored at 12:00 Riyadh)
                                    (SMS imports use the dedup hash as the id, so a re-pasted
                                    message is refused atomically by create())
users/{uid}/merchantRules/{sha1}    pattern → categoryId (remembered corrections)
users/{uid}/budgets/{categoryId}    monthlyLimit
users/{uid}/accounts/{id}           name, bank, type, last4[], color, openingBalance, balanceDate, archived
users/{uid}/incomes/{id}            name, amount, frequency (day | week | month | year)
rateLimits/{key}                    hits, windowStart, expiresAt (server only)
```

Default categories use their slug as the id (`food`, `groceries`…). They are
created in a transaction the first time the user signs in. All queries use
single-field indexes, so `firestore.indexes.json` is empty. Transaction search and
filtering run on the server in memory, because Firestore has no substring search
and personal data volumes are small.

## Project layout

```
src/
  proxy.ts                    CSP nonce, redirect to /login without a session cookie
  app/
    page.tsx                  landing page
    (auth)/                   login, signup, forgot-password, verify-email, auth/action (email links)
    (app)/                    dashboard, transactions, add (SMS + manual), categories, settings, reports/monthly
    api/auth/session/route.ts ID token → session cookie
    api/sms/parse/route.ts    parse → preview rows (rate-limited, nothing saved)
    api/export/csv/route.ts   CSV export with the same filters as /transactions
    actions/                  Server Actions (auth, transactions, categories, settings, preferences)
  components/sign-in-panel.tsx  password / Google / TOTP sign-in (login + re-authentication)
  lib/
    firebase/                 admin.ts (server), client.ts (browser auth only), schema.ts (collections, converters)
    sms/                      the SMS parser (normalize, mask, banks, parse, samples, tests)
    categorize.ts             merchant normalization + auto-categorization
    analytics.ts              summaries, series, recurring detection, budgets (pure, tested)
    transaction-filter.ts     search / filter / sort / paginate (pure, tested)
    dates.ts / format.ts      Asia/Riyadh calendar math, Arabic/English formatting
    validation.ts             Zod schemas
    auth.ts, data.ts, rate-limit.ts
firestore.rules               deny-all client rules
firebase.json                 rules/indexes deploy + emulator ports
scripts/seed-emulator.mjs     demo user + ~4 months of data (emulators only)
samples/sms-samples.txt       paste-ready sample messages
```

---

## Setup

### 1. Prerequisites

- Node.js 20+ and npm
- A Firebase project ([console.firebase.google.com](https://console.firebase.google.com))
- Optional, for local emulators: the Firebase CLI (`npm i -g firebase-tools`) and Java 11+

### 2. Install

```bash
npm install
cp .env.example .env.local
```

### 3. Configure Firebase

1. **Create a web app** (Project settings → General → Add app → Web). Copy
   `apiKey`, `authDomain`, `projectId` and `appId` into the `NEXT_PUBLIC_FIREBASE_*` variables.
2. **Firestore:** create a database in Native mode (choose a region such as
   `me-central2` (Dammam) or `europe-west1`). Then deploy the rules:
   ```bash
   firebase login
   firebase use --add            # pick your project
   firebase deploy --only firestore:rules,firestore:indexes
   ```
3. **Firestore TTL:** in Firestore → TTL policies, add a policy on collection group
   `rateLimits`, field `expiresAt`. Old rate-limit counters are then deleted automatically.
4. **Authentication → Sign-in method:**
   - Enable **Email/Password** and **Google**.
   - Under Settings, turn on **Email enumeration protection** and set a
     **password policy** (minimum 8 characters, requiring letters and numbers),
     matching the app's own check.
   - Under Settings → Authorized domains, add your production domain
     (`localhost` is there by default).
5. **Email action links:** Authentication → Templates → for each template choose
   "Customize action URL" and set `https://<your-domain>/auth/action`.
   That page handles email verification and password resets inside the app,
   in both languages.
6. **TOTP 2FA (optional):** upgrade to **Firebase Authentication with Identity
   Platform** (Authentication → Settings), then enable TOTP for the project,
   for example with this Admin SDK snippet run once:
   ```js
   await getAuth().projectConfigManager().updateProjectConfig({
     multiFactorConfig: { providerConfigs: [{ state: "ENABLED", totpProviderConfig: { adjacentIntervals: 5 } }] },
   });
   ```
   Without this, "Enable 2FA" in Settings shows an error. Everything else works.
7. **Service account:** Project settings → Service accounts → *Generate new
   private key*. Put `project_id`, `client_email` and `private_key` into
   `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`.
   Keep the `\n` sequences and wrap the key in quotes. Never commit this file.

### 4. Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | browser + server | Web API key (public: it identifies the project, it isn't a secret) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | browser | Auth domain for the Google popup |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | browser + server | Project id |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | browser | Web app id |
| `FIREBASE_PROJECT_ID` | **server only** | Admin SDK project |
| `FIREBASE_CLIENT_EMAIL` | **server only** | Service account email |
| `FIREBASE_PRIVATE_KEY` | **server only, secret** | Service account private key |
| `NEXT_PUBLIC_SITE_URL` | server | Public app URL |
| `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `FIRESTORE_EMULATOR_HOST` | dev only | Point the app at the local emulators |

### 5. Run

```bash
npm run dev        # http://localhost:3000
npm test           # parser, analytics, filter unit tests
npm run lint
npm run typecheck
npm run build
```

**With the local emulators** (no real project needed; requires Java). Set
`NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-wain-rahat`, any non-empty API key, and the
three emulator hosts in `.env.local`, then:

```bash
npm run emulators   # terminal 1: Auth :9099, Firestore :8080, UI :4000
npm run seed        # terminal 2: demo@wainrahat.test / Demo12345
npm run dev         # terminal 3
```

Verification and reset emails appear in the Emulator UI → Authentication. The
Auth emulator doesn't support TOTP.

### 6. Deploy to Vercel

Import the repo and add every non-emulator variable above (set
`NEXT_PUBLIC_SITE_URL` to the production URL). Add the Vercel domain to Firebase's
authorized domains and to the custom action URL, then deploy.

---

## How the SMS parser works

`src/lib/sms/parse.ts` runs these steps on each message:

1. **Normalize**: convert Arabic-Indic digits and the `٫ ٬` separators to ASCII, strip bidi marks, and tidy whitespace.
2. **Mask**: replace IBANs, card and account numbers (8+ digits) with `****1234`.
3. **Reject**: drop OTPs, declined transactions and promotions.
4. **Kind**: ordered keyword rules decide refund → withdrawal → deposit → transfer → purchase.
5. **Amount**: find candidates in `SAR 45.50`, `45.50 ريال` and `مبلغ: 45.50` forms. Balances, limits and fees are dropped, and when a foreign amount appears with a SAR amount, the SAR amount wins.
6. **Merchant**: first from `label: value` lines (`لدى:`, `At:`, `إلى:`, `من:`…), then from inline phrases (`at X`, `لدى X`, `to X`…), in an order that depends on the kind.
7. **Card**: `4567;mada`, `ending 3344`, `****3344` or `بطاقة 3344`.
8. **Date/time**: numeric or named-month dates, 12h or 24h times with `AM/PM/ص/م`, read as Riyadh time.
9. **Bank**: the first matching pattern in `banks.ts`, else the bank the user picked for the paste.

Messages are split on blank lines (or a `---` line).

## Adding a new bank SMS format

1. **Add a sample** to `src/lib/sms/samples.ts` with the message (use fake data) and the expected result:
   ```ts
   {
     name: "MyBank — Arabic purchase",
     text: "بنك ماي\nشراء بمبلغ 99.00 ريال\nلدى: SHOP\n2025/01/05 10:30",
     expect: { ok: true, amount: 99, kind: "purchase", merchant: "SHOP", cardLast4: null, bank: "mybank", riyadhTime: "2025-01-05 10:30" },
   },
   ```
2. **Register the bank** in `src/lib/sms/banks.ts`:
   ```ts
   {
     id: "mybank",                                   // stored in transactions.bank
     name: { en: "My Bank", ar: "بنك ماي" },
     detect: (t) => /my\s?bank|بنك ماي/i.test(t),    // fingerprint (name or a unique layout)
     dateOrder: "YMD",                               // only if it writes yy-mm-dd dates
     refine: (text, parsed) => parsed,               // optional: fix any field
   },
   ```
   Put specific fingerprints before generic ones. JavaScript's `\b` doesn't work
   around Arabic letters, so for short Arabic names use explicit boundaries
   (see `sab`).
3. **Run `npm test`.** If the generic extractors miss something (a new label like
   `المستلم:` or a new keyword), extend `LABELS`, `KIND_RULES` or `INLINE` in
   `parse.ts`, or handle it in your bank's `refine`. Then run the whole suite so
   other banks don't regress.
4. To auto-categorize new merchants, add keywords to `MERCHANT_KEYWORDS` in
   `src/lib/categorize.ts`.

> The bundled samples follow the common layouts of each bank but are written for
> testing; real formats change over time. When a real message fails, add it
> (with the numbers and names changed) as a sample and make the test pass.

## Notes

- **Time zone:** all calendar logic uses Asia/Riyadh (UTC+3, no DST), so "today" and "this week" (weeks start on Sunday) match local expectations on both server and client.
- **Currency:** amounts are stored with their currency. When an SMS shows both a foreign and a SAR amount, the SAR amount is used. Foreign-only amounts are flagged in the preview. Analytics sums amounts as SAR.
- **Firestore reads:** the dashboard loads the selected range (plus history for comparisons and recurring detection), and the transactions page loads up to 20,000 recent transactions, then filters them on the server. That suits personal finance volumes. For much larger datasets, move to cursor pagination with composite indexes.

## Limitations

- **Statements:** PDF tables are rebuilt from text positions, so unusual layouts may need the columns corrected by hand; Excel or CSV is more reliable. Scanned (image-only) PDFs are not supported.

- **Login rate limiting:** the password is checked by Firebase Auth directly from the browser, so the app can't count failed attempts itself. Firebase throttles brute-force attempts (`auth/too-many-requests`), and the session-cookie exchange is rate-limited per IP. For stronger protection, enable **App Check** (reCAPTCHA Enterprise) and Identity Platform's **blocking functions**.
- **Session length:** session cookies last a fixed 14 days and don't slide; the user signs in again after that. "Sign out of all devices" revokes them all immediately.
- **TOTP** needs Identity Platform. The Auth emulator doesn't support it.
