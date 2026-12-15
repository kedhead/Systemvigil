# System Vigil: MVP spec and stack

Status: draft for review · Dec 2026

## 1. What we're building

A modern replacement for [status.io](https://status.io): hosted status pages with incidents, scheduled maintenance, uptime monitoring, and subscriber alerts. Sold as multi-tenant SaaS, and used by us first. Two surfaces:

- **Web app:** public status pages plus an admin dashboard.
- **Mobile app (iOS + Android):** manage incidents on the go and receive customizable push alerts.

The angle versus status.io: a cleaner modern UI, built-in uptime checks (status.io relies on third-party monitors), a real mobile app, per-user alert rules, and lower entry pricing (status.io starts at $79/mo for 500 subscribers).

## 2. status.io feature inventory → our phasing

Source: [status.io/features](https://status.io/features) and [status.io/pricing](https://status.io/pricing), checked Dec 2026.

**P = POC** (step 2, internal test URL) · **M = MVP** (sellable, step 4) · **L = Later**

| Area | Feature | Phase |
|---|---|---|
| Status page | Public page, logo, brand colors, light/dark | P |
| | Components + groups (nested containers) | P |
| | 90-day uptime bars per component | P |
| | Incident / maintenance history page | P |
| | Custom domain + auto SSL | M |
| | Custom CSS | M |
| | Custom HTML/JS, white-label (no "powered by") | L |
| | Location map | L |
| | Multi-language pages (status.io lacks this) | L |
| Incidents | Create/update/resolve, set component status, timeline | P |
| | Reusable incident templates | M |
| Maintenance | Scheduled windows, auto start/end | P |
| | Reminders before window | M |
| Monitoring | Built-in HTTP/keyword/TCP/ping checks, auto-create incident | P (HTTP only) / M |
| | Multi-region checks to avoid false alarms | M |
| | Integrations: PagerDuty, Opsgenie, Datadog, New Relic, UptimeRobot, Pingdom | L (webhook-in in M) |
| | Email triggers (create incident by email) | L |
| | Third-party service status (AWS, Stripe, etc.) | L |
| Metrics | Custom metric API + charts (e.g. response time) | M |
| Subscribers | Email subscribe with double opt-in, choose components | P |
| | Webhook, RSS/Atom, iCal feed | M |
| | Slack, Microsoft Teams | M |
| | SMS | L (paid tiers) |
| | Twitter/X, IRC | L / maybe never |
| | Compliance tools (export, purge, unsubscribe audit) | M |
| Alerts (our differentiator) | Per-user alert rules for team: which components, which severities, which channels, quiet hours | P (email) / M (push) |
| | Mobile push via the app | M (step 3) |
| Embeds | Status badges + widget (days since incident) | M |
| API | Public read-only status API (JSON) | P |
| | Authenticated developer API for incidents/maintenance (API keys) | M |
| | Client SDKs (Node, Python, Go…) | L |
| Team & security | Multiple team members, roles (owner/admin/member) | P (owner only) / M |
| | MFA (TOTP + passkeys) | M |
| | Private pages: team-only, IP allowlist, password | L |
| | SSO (SAML/OIDC: Okta, Azure, Google) | L |
| | Audit trail | L |
| Billing | Stripe plans, trials, usage limits per plan | M |
| | Multiple pages per account | M |
| | Invoicing / PO, enterprise | L |

### POC definition of done
One org can sign up, build a status page with component groups, add HTTP checks that flip component status and open incidents automatically, post incidents and maintenance by hand, and email subscribers who picked those components. Team members get email alerts by their own rules. Deployed to a test URL; we run our own status page on it.

## 3. Stack (recommended: Google Cloud + Firebase)

Kendall already runs other projects on Firebase/Google Cloud, so we build there: one billing account, existing know-how, and GCP regions make multi-region uptime probes easy. Requires the Blaze (pay-as-you-go) plan.

| Layer | Choice | Why |
|---|---|---|
| Repo | pnpm + Turborepo monorepo: `apps/web`, `apps/mobile`, `apps/worker`, `packages/db`, `packages/core` | Web and mobile share types, validation, and API client |
| Web | Next.js (App Router) + TypeScript, Tailwind + shadcn/ui | One app for marketing, admin, and status pages |
| Web hosting | **Firebase App Hosting** (runs on Cloud Run, CDN in front, deploys from GitHub) | Native Next.js support, no Vercel, scales to zero ([costs](https://firebase.google.com/docs/app-hosting/costs)) |
| Status pages | Same Next.js app, routed by host header (`acme.systemvigil.com` or custom domain), CDN-cached | Fast, survives load spikes during incidents |
| DB | **Cloud Firestore** (decided Dec 14), typed with shared Zod schemas + converters | Near-free at low volume, realtime listeners for the dashboard and app, already in Kendall's Firebase setup |
| Background jobs | Cloud Run worker + **Cloud Tasks** (notification fan-out) + **Cloud Scheduler** (check ticks, maintenance timers) | Managed, retries built in, no Redis |
| Uptime probes | Cloud Run probe service deployed in 3+ regions (e.g. us-central1, europe-west1, asia-southeast1) | Multi-region agreement before marking a component down; same code everywhere |
| Auth | **Firebase Auth**, upgradeable to Identity Platform | Email/password, magic link, Google sign-in, MFA; Identity Platform later adds SAML/OIDC SSO and multi-tenancy for enterprise plans |
| Email | **Resend** (Firebase has no transactional email); provider interface so SES/SendGrid can swap in | Fast setup, good deliverability, React Email templates |
| Mobile | Expo (React Native) with a dev build + `@react-native-firebase` | One codebase for iOS/Android, shares code with web |
| Push | **Firebase Cloud Messaging** (Android directly, iOS via our APNs key in FCM) | Free, already in the Firebase project, same server SDK as everything else |
| Billing | Stripe Billing + Customer Portal, called from our API (not the Firebase extension, which is Firestore-tied) | Standard; handles trials, upgrades, tax |
| Custom domains | Firebase App Hosting custom domains for ours; for customer domains, a global HTTPS load balancer with Certificate Manager (or Cloudflare for SaaS) | Customer domains with automatic certificates, needed in M |
| Secrets | Secret Manager | Built into App Hosting and Cloud Run |
| Errors/logs | Cloud Logging + Error Reporting; Crashlytics for the app | Already in GCP, no extra vendor |

**Independence rule:** a status page must stay up when the customer's systems are down, and ideally when ours are degraded. MVP caches status pages at the CDN so they serve stale-but-recent content if the app is down.

### Firestore design rules (decision: Firestore over Cloud SQL)
- **Precompute rollups.** The worker writes daily uptime docs per component (`uptimeDays/{yyyy-mm-dd}`) so the 90-day bars are one read, not thousands.
- **Denormalize what pages read.** Each status page keeps a `summary` doc (current component statuses, open incidents) that the public page reads in one call; the worker updates it on every change.
- **Fan-out via queries on arrays.** Subscribers store `componentIds` arrays; notification jobs query with `array-contains-any` and page through results in Cloud Tasks.
- **Raw check results expire.** Use a TTL policy (e.g. 7 days) on raw `checkResults`; keep only rollups long-term.
- **Security rules** enforce tenant isolation (`orgs/{orgId}/...` paths + membership checks). Admin writes go through our API with the Admin SDK.
- **Escape hatch:** export to BigQuery (Firebase extension) for reporting if we ever need SQL-style analytics.

### Trade-offs of going all-in on Google
- Some lock-in (Cloud Tasks, Scheduler, Firebase Auth). Kept thin behind our own interfaces so a move stays possible.
- GCP setup is more console/IAM work than Railway, but Kendall already has the accounts and experience.
- Firebase Auth has no built-in "organizations"; org membership and roles live in Firestore (`orgs/{orgId}/members`).

## 4. Core data model (Firestore, first cut)

```
orgs/{orgId}                      name, plan, stripeCustomerId
  members/{uid}                   role (owner/admin/member), mutedTeamIds[]
  teams/{teamId}                  name, memberUids[], emails[], componentIds[], groupIds[], impacts[], events[], quietHours
  apiKeys/{keyId}
  pages/{pageId}                  slug, customDomain, branding
    summary/current               denormalized current state for the public page
    components/{componentId}      name, groupId, status, order
      uptimeDays/{yyyy-mm-dd}     uptime %, outage minutes
    incidents/{incidentId}        status, impact, componentIds[], internal, updates[].audience
      updates/{updateId}
    maintenances/{id}             window, componentIds[], autoStartEnd, internal, audience
      updates/{updateId}
    subscribers/{id}              channel, target, componentIds[], groupIds[], confirmed
  monitors/{monitorId}            type, target, interval, regions[], componentId
    checkResults/{id}             TTL 7 days
users/{uid}                       profile
  alertRules/{ruleId}             orgId, componentIds[], severities[], channels[], quietHours
  devices/{deviceId}              FCM token, platform
notifications/{id}                delivery log, TTL 90 days
```

## 5. Decisions
- Dec 14: Google Cloud + Firebase stack approved, with **Firestore** as the database.

Still open:
1. New dedicated Firebase project on the existing billing account (planned default) or an existing project.
2. Email: Resend (recommended) or SendGrid / SES.
3. Pricing anchor: undercut status.io (e.g. free tier + ~$29/mo starter)? Final prices are a step 4 decision.
