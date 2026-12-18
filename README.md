# System Vigil

Modern, hosted status pages with incidents, maintenance, built-in uptime checks, and customizable email + push alerts.

See [docs/SPEC.md](docs/SPEC.md) for the product spec and stack.

| Public page (light) | Public page (dark) |
|---|---|
| ![](docs/screenshots/demo-light.png) | ![](docs/screenshots/demo-dark.png) |

| Dashboard | Personal alert rules |
|---|---|
| ![](docs/screenshots/dashboard.png) | ![](docs/screenshots/demo-alerts.png) |

## What's in the POC

- **Multi-tenant status pages** at `/s/<slug>` (or `<slug>.<STATUS_ROOT_DOMAIN>`), with logo, brand color and light/dark/system theme.
- **Components and groups** with manual status, ordering, and 90-day uptime bars.
- **Incidents** with an update timeline, impact, and component status that resets when resolved.
- **Scheduled maintenance** that starts and ends on its own.
- **HTTP uptime checks** (status range, keyword, thresholds) that flip component status and open/resolve incidents automatically.
- **Subscriber email** with double opt-in, per-component preferences, and one-click unsubscribe.
- **Personal alert rules** for team members: components, impacts, events, channels (email, plus push to the phone app) and quiet hours with a critical bypass.
- **Public JSON API** at `/api/v1/status/<slug>`.
- **Push alerts backend** for the mobile app: phone registry, push for personal rules and team members (per-team and per-person switches), FCM sending with dead-token cleanup, and a token-authenticated `/api/app/*` API.

## Layout

```
apps/web       Next.js (App Router) dashboard + public pages, deploys to Firebase App Hosting
apps/worker    Cloud Run worker: /tick (checks + maintenance timers), /rollup (uptime + summaries)
packages/core  Shared types, Zod schemas and pure logic (unit tested)
packages/db    Firestore access, notifications and email (used by web + worker)
```

## Run it locally

Needs Node 22+, pnpm 10, and Java 21+ for the Firebase emulators.

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local
pnpm emulators                       # terminal 1: Auth + Firestore + Storage emulators
pnpm dev                             # terminal 2: web app on http://localhost:3000
FIREBASE_PROJECT_ID=demo-systemvigil FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
  ALLOW_PRIVATE_CHECKS=1 pnpm dev:worker   # terminal 3: worker loop
FIREBASE_PROJECT_ID=demo-systemvigil FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 pnpm seed   # optional demo data
```

The seed creates `demo@systemvigil.test` / `demo1234` with a page at `/s/demo`. Without `RESEND_API_KEY`, emails are printed to the console.

## Deploy to Firebase (`systemvigil-61416`)

One-time console steps:

1. **Firestore:** Build → Firestore Database → Create database (Native mode, `nam5` or `us-central1`).
2. **Auth:** Build → Authentication → Get started → enable **Email/Password** and **Google**.
3. **Web app:** Project settings → Your apps → add a **Web app** (App Hosting picks up its config automatically).
4. **App Hosting:** Build → App Hosting → Create backend → connect GitHub `kedhead/systemvigil`, live branch `main`, **root directory `apps/web`** (the repo is a Turborepo monorepo, which App Hosting detects from `turbo.json`). Merge this PR first so `main` has the app. After the first rollout, set `APP_URL` in `apps/web/apphosting.yaml` to the backend URL, and add that domain under Authentication → Settings → Authorized domains.
5. **Rules + indexes:** `firebase deploy --only firestore --project systemvigil-61416`.
6. **Worker:** `PROJECT=systemvigil-61416 APP_URL=https://<backend-url> ./scripts/deploy-worker.sh` (Cloud Run + Cloud Scheduler every minute / 5 minutes).
7. **Email (when ready):** create a Resend account, verify a sending domain, then `firebase apphosting:secrets:set resend-api-key`, uncomment the secret in `apphosting.yaml`, set `EMAIL_FROM`, and re-run step 6.
8. **Attachments (Cloud Storage):** Build → Storage → Get started (creates the default `systemvigil-61416.firebasestorage.app` bucket). Then in Cloud Shell:
   ```sh
   firebase deploy --only storage --project systemvigil-61416
   gcloud storage buckets add-iam-policy-binding gs://systemvigil-61416.firebasestorage.app \
     --member=serviceAccount:firebase-app-hosting-compute@systemvigil-61416.iam.gserviceaccount.com \
     --role=roles/storage.objectAdmin
   ```
   The rules deny all direct client access; the app uploads and serves files itself. Set `FIREBASE_STORAGE_BUCKET` only if you use a different bucket.
9. **Google sign-in on phones (optional hardening):** Google sign-in uses a popup, and falls back to a full-page redirect when a browser blocks the popup. For that redirect to work in Safari, serve the auth handler from our own domain: in Google Cloud console → APIs & Services → Credentials → the **Web client (auto created by Google Service)** → Authorized redirect URIs, add `https://<backend-url>/__/auth/handler`. Then uncomment `AUTH_SAME_ORIGIN` in `apps/web/apphosting.yaml` and let it roll out. (`next.config.ts` already proxies `/__/auth/*` to Firebase.)
10. **Push alerts (mobile app):** in Cloud Shell, turn on the FCM API, let the web app send push, and deploy the new `devices` index:
    ```sh
    gcloud services enable fcm.googleapis.com --project systemvigil-61416
    gcloud projects add-iam-policy-binding systemvigil-61416 \
      --member=serviceAccount:firebase-app-hosting-compute@systemvigil-61416.iam.gserviceaccount.com \
      --role=roles/firebasecloudmessaging.admin
    firebase deploy --only firestore:indexes --project systemvigil-61416
    ```
    The worker runs as the default compute service account, which can already send. For iPhones, upload an APNs auth key (Apple Developer → Keys → new key with Apple Push Notifications service) under Firebase console → Project settings → Cloud Messaging → Apple app configuration once the iOS app is registered. Set `PUSH_MODE=console` to log pushes instead of sending them.

## Plans

Plans live in `packages/core/src/plans.ts` (Free $0 / Starter $29 / Pro $79 / Business $199): limits, check speed, and which features each tier gets. New orgs start on Free with a 14-day Pro trial. Orgs created before plans existed have `plan: "poc"`, which means unlimited. Without Stripe (or for comped accounts), change an org's plan in the Firestore console: `orgs/<id>` → `plan` (`free`, `starter`, `pro`, `business`), and clear `trialEndsAt` to end a trial. When a feature ships, add it to `LIVE_FEATURES` so the Plan page drops its "soon" tag.

## Billing (Stripe)

Plans are sold through Stripe Checkout, and owners manage cards, invoices, plan switches and cancellation in Stripe's billing portal. A webhook (`/api/stripe/webhook`) copies each subscription onto the org: `plan`, `subscriptionStatus`, and the renewal date. It always re-reads the subscription from Stripe, records each event id in `stripeEvents` (kept 30 days) so repeats are skipped, and ignores subscriptions from another customer or late events for one that already ended. Checkout refuses to start a second subscription for an org. Upgrades apply right away; downgrades wait for the renewal date. A paid plan ends the free trial. `past_due` keeps the plan while Stripe retries the card. Cancelled or unpaid subscriptions drop to Free, and nothing is ever deleted.

Setup (test mode first, then repeat with live keys):

1. Create a Stripe account and copy the **secret key** (Developers → API keys).
2. In Cloud Shell, from the repo: `STRIPE_SECRET_KEY=sk_test_... APP_URL=https://<backend-url> pnpm stripe:setup`. This creates the products, the monthly and yearly prices (looked up by `sv_<plan>_<monthly|yearly>`), the billing portal settings, and the webhook. It prints the webhook signing secret.
3. `firebase deploy --only firestore:indexes` (adds the 30-day cleanup for `stripeEvents`).
4. `firebase apphosting:secrets:set stripe-secret-key` and `firebase apphosting:secrets:set stripe-webhook-secret`, then uncomment both in `apps/web/apphosting.yaml` and let it roll out.
5. Test with card `4242 4242 4242 4242` on the Plan page.
6. Stripe dashboard settings (no code, do these once per mode):
   - **Billing → Revenue recovery:** turn on Smart Retries, failed-payment emails, and the automatic card updater. Choose "cancel subscription" (or "mark unpaid") after the last retry; both drop the org to Free.
   - **Billing → Checkout and Payment Links → Subscriptions:** turn on "Limit customers to one subscription".
   - **Settings → Payment methods:** leave dynamic payment methods on and turn on Link, so Checkout shows the best wallets per customer.
   - **Settings → Branding:** logo and colors (used by Checkout, the portal, invoices and receipts).
   - **Tax:** add the head office address. The setup script tags each product as SaaS for business use (`txcd_10103001`), so Stripe's free threshold monitoring tells you when you need to register somewhere. Once you register, set `STRIPE_AUTOMATIC_TAX=1` in `apphosting.yaml` so Checkout adds tax. Note California starts taxing SaaS on January 1, 2027; check with your accountant.

**PO and invoice billing** (Business, annual): in the Stripe dashboard, create the subscription for the customer with "Email invoice to the customer to pay manually" and the net terms you agreed, using the `sv_business_yearly` price. Add `orgId` (from Firestore) to the subscription's metadata, and put their PO number in an invoice custom field so it prints on the PDF. Turn on bank transfers (Settings → Payment methods) and invoice reminders (Billing → Invoices) for these customers. The webhook does the rest, and links the Stripe customer to the org so its owners can open Manage billing.

## Custom domains

Customers connect `status.theirco.com` in Page settings. They add our ownership TXT record
(`_systemvigil.<host>`), then we link the domain to the App Hosting backend through the App
Hosting API and show the A/CNAME records App Hosting asks for. The worker re-checks every
5 minutes; once App Hosting reports the certificate active, `proxy.ts` routes the host to the page.

One-time setup (Cloud Shell):

```sh
gcloud services enable firebaseapphosting.googleapis.com --project systemvigil-61416
gcloud projects add-iam-policy-binding systemvigil-61416 \
  --member=serviceAccount:firebase-app-hosting-compute@systemvigil-61416.iam.gserviceaccount.com \
  --role=roles/firebaseapphosting.admin
```

`APPHOSTING_BACKEND` is set in `apps/web/apphosting.yaml`, and `scripts/deploy-worker.sh` sets it
on the worker and grants the worker the same role. Without it (local dev) a domain goes live as
soon as its TXT record is found.

## Custom email sending domains

Pro pages can send subscriber emails from their own address. Settings registers the
domain with Resend (`domains.create`) and shows its SPF/DKIM records; the worker asks Resend
to re-check every 15 minutes until verified. Until then mail keeps coming from `EMAIL_FROM`.
Each customer domain counts toward your Resend plan's domain limit, so pick a Resend plan
that allows enough domains.

## Text messages (SMS)

Pro and Business pages can offer text alerts (US and Canadian numbers). Visitors pick
"Text message" on the subscribe page, tick the consent box and confirm with a 6-digit code.
Pro includes 100 texts a month and Business 500; sign-up codes count. Paying customers can go
up to 2,000 more, which the worker invoices at 3¢ each in the first days of the next month
(a separate Stripe invoice). Trials and internal orgs stop at the included texts.
Replying STOP removes the number from every page.

Setup (Twilio):

1. Create a Twilio account and upgrade it (trial accounts only text verified numbers).
2. Buy a US local number, then register it for A2P 10DLC (Messaging > Regulatory compliance):
   a brand for your business and a campaign of type "Account notifications". Carriers block
   unregistered traffic. Approval takes a few days; a toll-free number with toll-free
   verification is the alternative.
3. Create a Messaging Service, add the number to it, and under Integration set
   "Send a webhook" to `https://<your app>/api/sms/inbound`. Keep Advanced Opt-Out on, so Twilio
   answers STOP and HELP itself.
4. Store the Account SID, Auth Token and Messaging Service SID (`MG...`) as secrets
   (`firebase apphosting:secrets:set twilio-account-sid`, `twilio-auth-token`,
   `twilio-messaging-service-sid`), uncomment the three entries in `apps/web/apphosting.yaml`,
   and re-run `scripts/deploy-worker.sh` so the worker picks them up too.
5. `firebase deploy --only firestore:indexes` (subscriber lookups by number and usage by month).

Without Twilio set, the "Text message" option is hidden. For local testing, `SMS_CONSOLE=1`
prints texts to the console instead.

## Private status pages

Business pages can be private (Page settings → Who can see this page). Allowed viewers are
whole email domains and single addresses; org members always get in (signed into the
dashboard, or by emailed link). Viewers ask for a sign-in link on the page, press a button on
the link's landing page (so mail scanners can't use it up), and stay signed in for 30 days with
a signed, page-bound cookie. Access is rechecked on every request, so removing someone locks
them out within 30 seconds.

How it works: `apps/web/proxy.ts` checks private pages before anything renders and rewrites
allowed requests to `/p/<slug>/…`, per-request copies of the `/s` pages that are never cached,
adding a signed `x-sv-gate` header. `/s` pages refuse private content without that header, and
`/p` can't be reached directly. Feeds, badge, widget and the public status API return 404 for
private pages. Signing keys are made on first use in the `serverSecrets` collection (clients
can't read it), so there's nothing to configure.

## Single sign-on (SSO)

Business orgs can sign in with their own SAML 2.0 or OpenID Connect provider (Okta, Entra ID,
Google Workspace, OneLogin…). Each org gets its own Identity Platform **tenant** holding one
provider, so a customer's IdP can only ever sign people into that customer's org. Owners set it
up on Dashboard → Single sign-on: provider details, then email domains proven with a TXT record
(`_systemvigil-sso.<domain>` = `systemvigil-sso=<token>`), then switch it on. People on verified
domains use "Sign in with SSO" and join as Members on first sign-in (within the seat limit).
"Require SSO" turns away password/Google sign-ins for admins and members on those domains
(owners keep them, so nobody gets locked out). Private status pages offer "Sign in with company
SSO" too, and everyone on the verified domains may view them.

One-time setup (Firebase console and Cloud Shell):

1. Authentication → Settings → upgrade to **Firebase Authentication with Identity Platform**
   (pay-as-you-go; SAML/OIDC sign-ins are billed per monthly active user after the free tier).
2. Authentication → Settings → **Multi-tenancy** → allow tenants.
3. Let the web app manage tenants:
   ```sh
   gcloud projects add-iam-policy-binding systemvigil-61416 \
     --member=serviceAccount:firebase-app-hosting-compute@systemvigil-61416.iam.gserviceaccount.com \
     --role=roles/identityplatform.admin
   ```

The SAML ACS / OIDC redirect URL shown to customers is `https://<authDomain>/__/auth/handler`
(`<project>.firebaseapp.com`, or the app's own host when `AUTH_SAME_ORIGIN` is on). Locally the
Auth emulator has tenants but no provider configs; its sign-in popup stands in for the IdP.

## Custom HTML, head tags and JavaScript

Business pages (Page settings → Custom HTML and code) can add:

- **Header and footer HTML**, sanitized with `sanitize-html` to markup and safe inline styles
  (no scripts, event handlers, frames, forms, relative or non-https URLs). Re-sanitized on every
  render. Hooks: `.sv-custom-header`, `.sv-custom-footer`.
- **Head tags**: `<meta name|property content>` (not `http-equiv`, robots, viewport or referrer) and
  `<link rel="icon|apple-touch-icon|preconnect|dns-prefetch|…" href="https://…">`.
- **JavaScript**, which runs **only on the page's own custom domain**. On our app host the
  dashboard and every customer's page share an origin, so customer scripts never run there.

## Subscriber compliance

Every subscriber carries a `consent` record: the method (signed up on the page, by text, imported and confirmed, imported and vouched for), the exact wording they agreed to, the IP and browser of the request, and when and from where they confirmed. Sign-ups, confirmations, opt-outs, removals and erasures also go to `orgs/{id}/consentLog`, which stores a SHA-256 of the address rather than the address and expires after 3 years (TTL on `expiresAt`).

- **Mailing address** (all plans): Subscribers → Privacy and compliance. It's added to the footer of subscriber and confirmation emails (CAN-SPAM).
- **Business plan**: CSV export of every subscriber with consent evidence (`/dashboard/subscribers/export`), "Erase a person" for deletion requests (removes the address or number from every page and deletes its sent-email history), and the consent log.
- **Unconfirmed sign-ups** are deleted by the worker's rollup after 7 days.

After deploying: `firebase deploy --only firestore:indexes` (collection-group index on `subscribers` confirmed + createdAt, and the consentLog TTL), then redeploy the worker.

## Tests

```bash
pnpm test        # unit tests (core logic, SSRF guard)
pnpm typecheck
```
