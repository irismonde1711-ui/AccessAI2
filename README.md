# AccessAI2

**AccessAI2** — an AI compliance, drafting and document-review assistant for
governance, risk, HR, finance, tax and ESG work.

| | |
|---|---|
| **Product name** | AccessAI2 |
| **Package name** | `accessai2` |
| **Version** | 0.1.0 |
| **Live site** | https://www.accessai2.com |
| **Operating company** | Reseaux Access Pty Ltd (ABN 88 682 898 746) |
| **Trading as** | Iris Monde |
| **Registered in** | Victoria, Australia |
| **Contact** | contact@reseauxaccess.com |
| **Platform** | AccessAI2 is one product inside the wider **Iris Monde** platform; its terms sit alongside the Iris Monde Terms of Reference |
| **Billing currency** | AUD |
| **Brand colour** | `#00124A` (navy deeper) · accent teal `#00B09B` |

> Ask a compliance question, review a document, draft the email that follows.
> Ten messages free, no card required.

---

## 1. What the product does

AccessAI2 is a chat workspace built around three jobs a compliance
practitioner actually has to do:

1. **Ask** — a professional question about governance, risk, HR, finance, tax
   or ESG, answered with a model that can reason at length.
2. **Review** — upload a contract, policy, spreadsheet or scanned PDF and have
   it read, summarised, checked or filled in.
3. **Send** — turn the answer into a Word, PDF or Excel document, or into an
   email sent from the platform with a compliance-tagged send log.

### Feature list

**Chat and reasoning**
- Streaming answers (server-sent events) from Google's Gemini
- Model: `gemini-3.6-flash` via the Generative Language REST API
- Per-message answer length: `auto`, `brief`, `detailed`
  (`brief` skips model deliberation; `detailed` is reserved for paid accounts)
- Voice dictation into the composer (`useVoiceInput`)
- Guest mode — usable with no account, nothing saved

**Documents in**
- Upload PDF, DOC, DOCX, TXT, PNG, JPEG, CSV, XLS, XLSX
- 10 MB per file
- Files are stored in Supabase Storage (`chat-attachments` bucket), scoped so a
  path must begin with the owner's user id
- The uploaded original is **never mutated** — verified by hashing a file
  before and after model round-trips

**Documents out**
- Export any answer as **Word (.docx)**, **PDF** (print pipeline) or **Excel
  (.xlsx)** — Excel export only offers itself when the answer contains a table
- Edit the answer in place before exporting
- Translate the answer on screen, and export the translation rather than the
  original
- Markdown is normalised first, so stray `<br>` tags never reach a document

**Template filling (in place)**
- Conversational: the assistant asks what a template needs, then fills it
- **In-place**: a Word or Excel template is unzipped in the browser, its real
  blanks (`<Name>`, `[Date]`, `______`) are found, a form collects the answers,
  and they are written back into the original file
- Formatting survives: bold, tables, headings, formulas, number formats, column
  widths and data-validation dropdowns are all preserved, because only
  `word/document.xml` / `xl/sharedStrings.xml` is rewritten and every other part
  is copied byte-for-byte
- Uses **no model call**, so it keeps working when the AI provider is down

**Email**
- Send from the workspace via Resend (HTML + plain text)
- Saved recipients with autocomplete and use counts
- Every send recorded in an append-only log (`send` or `review` tagged)
- Drafts for both AI responses and unsent emails

**Organising work**
- Projects (coloured folders) with many-to-many conversation assignment
- Project file library — evidence and materials filed against a project
- Pinned conversations, conversation search, a recycle bin for deleted projects
- Light / dark theme

**Accounts**
- Supabase Auth email + password
- Password reset by **code**, not a link (links were being mangled by mail
  clients), with a cooldown
- Post-signup subscribe prompt

**Installable app (PWA / Windows desktop app)**
- `manifest.ts` with `display: standalone`, maskable icons, a stable app `id`
- Installs to the desktop or home screen and launches without browser chrome
- **File handlers** — an installed copy appears in Windows' "Open with" menu
  for PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, PNG and JPEG. The document lands in
  the composer with "Make it editable" and "Fill this in" already offered
- `launch_handler: focus-existing` — a second document goes to the window
  already open, keeping the conversation and the signed-in session
- Jump-list shortcuts for a new conversation and for pricing
- Static-asset service worker (never caches HTML or API responses)

**Analytics**
- Google Ads tag (`AW-18496797402`), production only
- Sign-up conversion reported once per browser
- Purchase conversion wired but dormant — see *Known gaps*

**Payments**
- PayPal, live or sandbox by env flag
- Monthly recurring subscriptions (Subscriptions API) with webhook-driven
  activation, renewal, cancel, suspend, expire and payment-failure handling
- Legacy one-off order capture still supported for earlier buyers
- Webhook signatures verified before any access is granted

---

## 2. Plans and limits

| Plan | Price | Allowance |
|---|---|---|
| **Guest** | $0 | 10 messages per 4 hours, nothing saved |
| **Free account** | $0 | 10 messages, uploads and 1 email send per 4 hours, work saved |
| **Pro** | **$29 / month** AUD | Unlimited messages, sends and document analysis; detailed response mode; compliance-tagged send log |
| **Team** | **From $129 / month** AUD | Up to 10 seats, invoiced annually; shared projects and drafts, central send audit trail, named contact |

Rate limits are enforced in Postgres by `check_and_record_usage()`, atomically,
over a rolling 4-hour window — keyed on `user_id` for members and on IP for
guests, with an active subscription bypassing the check entirely. Current
limits in the function: `message` 10, `document` 3, `email` 1.

A Pro payment grants `SUBSCRIPTION_DAYS = 30`. Paying again while still active
**extends** the remaining time rather than discarding it. When PayPal stops
billing, the days already paid for are kept — the account simply is not charged
again.

---

## 3. Technology

| Layer | Choice |
|---|---|
| Framework | Next.js **16.3.4**, App Router, Turbopack |
| UI | React **19.2.8**, Tailwind CSS **v4** |
| Fonts | Sora (display), DM Sans (body), JetBrains Mono (code) |
| Database, auth, storage | Supabase (Postgres + Auth + Storage), RLS on every table |
| AI | Google Gemini `gemini-3.6-flash`, direct REST SSE streaming |
| Payments | PayPal Subscriptions API v1 (plus legacy Orders v2) |
| Email | Resend REST API |
| Markdown | `react-markdown` + `remark-gfm`; `marked` for email HTML |
| Export | `docx`, `exceljs`, and a hand-rolled ZIP reader/writer for in-place fills |
| Hosting | Vercel |

**Node 20.9+ is required** (Next 16 refuses anything older).

---

## 4. Repository layout

```
src/
  app/
    layout.tsx                 root metadata, fonts, Google Ads tag, PWA registrar
    page.tsx                   the workspace
    manifest.ts                PWA manifest
    pricing/                   plans page
    privacy/  terms/           legal pages
    reset-password/            code-based reset
    auth/callback/             Supabase auth callback
    api/
      chat/                    streaming chat + attachment analysis
      translate/               on-screen translation
      sessions/[id]/           conversation read, delete, pin, messages
      projects/                projects and project files
      drafts/  emails/  recipients/
      usage/                   remaining allowance
      auth/forgot-password/
      paypal/orders/           legacy one-off checkout
      paypal/subscriptions/    create + activate a recurring plan
      webhooks/paypal/         signed PayPal events
  components/
    chat/        ChatView, TemplateFillPanel, UsageLimitModal
    auth/        sign in, sign up, forgot password, recovery code
    pricing/     plan cards, PayPal subscribe button, detail breakdown
    sidebar/     Sidebar, ProjectLibrary, ProfileMenu
    modals/      settings, email composer, deletes, search, subscribe
    ui/          ActionMenu (portalled), Modal, Icons, Logo, Glow
    pwa/         ServiceWorkerRegistrar
    theme/       ThemeProvider
  lib/
    ai/gemini.ts               prompt, streaming, response-length steer
    templates/{zip,docx,xlsx}  in-place Word/Excel filling
    export/documents.ts        Word / PDF / Excel export
    markdown.ts                normalises model markdown
    paypal/{api,plan,verify}   token, plan find-or-create, webhook signatures
    data/{subscription,sidebar}
    email/send.ts              Resend
    analytics/ads.ts           Google Ads conversions
    supabase/{client,server,admin,middleware}
    validation.ts  useIsMobile.ts  useVoiceInput.ts
  proxy.ts                     Next 16 proxy (formerly middleware.ts)
supabase/migrations/           0001 ... 0010
```

### Migrations

| File | What it does |
|---|---|
| `0001_init.sql` | Full schema + RLS: profiles, subscriptions, chat_sessions, chat_messages, projects, project_sessions, drafts, emails_sent, saved_recipients, usage_tracking |
| `0002_storage_policies.sql` | `chat-attachments` bucket scoped to `<user_id>/...` |
| `0003_password_reset_cooldown.sql` | Reset throttling |
| `0004_usage_rpc.sql` | `check_and_record_usage()` atomic rate limiter |
| `0005_subscription_price.sql` | Price corrected to $29 |
| `0006_find_user_by_email.sql` | Webhook user lookup |
| `0007_project_files.sql` | Project file library |
| `0008_unfile_project_files.sql` | Keep files when a folder is removed |
| `0009_project_bin.sql` | Recycle bin for projects |
| `0010_paypal_subscriptions.sql` | `paypal_subscription_id` + unique index; status now allows `suspended` |

Every table has Row Level Security enabled and users can only reach their own
rows. `emails_sent` deliberately grants **select and insert only** — the send
log cannot be edited or deleted by the account that created it.

---

## 5. Environment variables

Secrets live in `.env.local` (gitignored) locally and in Vercel's project
settings in production. **Never commit them.**

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser Supabase client |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only admin client (rate limiter, webhooks, storage) |
| `GOOGLE_GEMINI_API_KEY` | Gemini REST calls |
| `RESEND_API_KEY` | Outbound email |
| `EMAIL_FROM` | Verified sender address |
| `PAYPAL_ENV` | `sandbox` for testing; anything else means live |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` | Server-side PayPal auth |
| `PAYPAL_WEBHOOK_ID` | Required to verify webhook signatures |
| `PAYPAL_PLAN_ID` | *Optional.* Pins the monthly plan; if unset the app finds or creates it |
| `NEXT_PUBLIC_PAYPAL_CLIENT_ID` | Browser PayPal SDK |
| `NEXT_PUBLIC_PAYPAL_HOSTED_BUTTON_ID` | Legacy hosted button |
| `OPENROUTER_API_KEY` | Reserved — alternate model provider |

---

## 6. Running it locally

System Node may be older than Next 16 allows, so put Node 20 on the path first:

```bash
export PATH="/c/Users/abc/AppData/Local/nvm/v20.20.2:$PATH"
npm install
npm run dev
```

Then open http://localhost:3000.

There is also a `dev20` entry in `.claude/launch.json` that runs the dev server
on **port 3200** with Node 20 explicitly, which avoids clashing with a stale
server already sitting on 3000.

```bash
npm run build     # production build
npm run lint      # eslint
npm start         # serve the build
```

### PayPal in development

Set `PAYPAL_ENV=sandbox` and use sandbox credentials. Webhooks need a public
URL, so point a tunnel at `/api/webhooks/paypal`, register that URL against the
sandbox app, then set `PAYPAL_WEBHOOK_ID` to the id PayPal gives you —
unsigned events are rejected, so without it nothing is ever granted.

### Deployment

Pushing to `main` deploys to Vercel. Environment variables are configured in
the Vercel dashboard, not in the repo.

---

## 7. Known gaps

Recorded here so they are not rediscovered later.

1. **Google Ads purchase conversion is dormant.** `PURCHASE_LABEL` in
   `src/lib/analytics/ads.ts` is an empty string, so `trackPurchase()` returns
   without reporting. The conversion label has to come from the client's Google
   Ads account. Until it does, ad spend cannot be matched to revenue.
2. **The Team plan sells seats that do not exist.** There are no organisation,
   membership, role or seat tables. "Shared projects", "central send audit
   trail" and "up to 10 seats" are not implemented. The plan's call to action is
   an email link, so nobody can self-serve into a broken state, but the pricing
   page promises capability the schema cannot support.
3. **Free-account allowances on the pricing page do not match the code.** The
   page advertises *5 uploads* per 4 hours; `check_and_record_usage()` allows
   **3** documents.
4. **The Gemini key tier needs confirming.** If the key in production is on
   Google's free allowance, answers will start failing once the daily quota is
   spent. The key in Vercel should be checked against a paid project.
5. **No automated tests.** Verification so far has been manual, plus scripted
   checks against the live site.
6. **PDF form fields are not filled.** In-place filling covers Word and Excel;
   a true AcroForm PDF is read but not written.
7. **OS-level file handling is Chromium-only.** The manifest declares
   `file_handlers`, so an installed copy appears in Windows' "Open with" menu
   for the document types the composer accepts — but the API exists only in
   Chromium browsers (Chrome, Edge), and only once the app is installed.
   Safari and Firefox users get the file picker as before.
8. **`/pricing` has no page title** of its own, so it falls back to the root
   default instead of reading "Pricing — AccessAI2".

---

## 8. Legal

AccessAI2 is a product of **Reseaux Access Pty Ltd** (ABN 88 682 898 746),
trading as **Iris Monde**, Victoria, Australia.

Personal information is handled under the *Privacy Act 1988* (Cth) and the
Australian Privacy Principles. Some processors (AI, email, hosting, payments)
store or process data outside Australia. Prices are in Australian dollars.
Nothing the assistant produces is legal, financial or tax advice, and using it
creates no professional relationship. The terms are governed by the laws in
force in Victoria, Australia.

- Privacy policy: https://www.accessai2.com/privacy
- Terms of service: https://www.accessai2.com/terms

© 2026 Reseaux Access Pty Ltd. All rights reserved.
