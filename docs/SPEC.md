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

## 3. Stack (recommended)

| Layer | Choice | Why |
|---|---|---|
| Repo | pnpm + Turborepo monorepo: `apps/web`, `apps/mobile`, `packages/db`, `packages/core` | Web and mobile share types, validation, and API client |
| Web | Next.js (App Router) + TypeScript, Tailwind + shadcn/ui | One app for marketing, admin, and status pages; runs fine as a Node server off Vercel |
| Status pages | Rendered by the same Next.js app, routed by host header (`acme.systemvigil.com` or custom domain), cached aggressively | Fast, survives load spikes during incidents |
| DB | Postgres + Drizzle ORM | Relational fits tenants/components/incidents; Drizzle is light and typed |
| Background jobs | pg-boss (job queue on Postgres) in a separate worker process | Checks, notification fan-out, maintenance timers without adding Redis |
| Uptime probes | Small stateless probe workers; 1 region in POC, 3+ regions in MVP | Multi-region agreement before marking a component down |
| Auth | Better Auth (self-hosted, free) | Email/password, magic link, orgs, TOTP/passkeys built in; no per-user fees eating margin |
| Email | Resend for POC; keep a provider interface so we can move to Amazon SES for cost at scale | Fast setup, good deliverability, React Email templates |
| Mobile | Expo (React Native) + Expo Router | One codebase for iOS/Android, shares code with web |
| Push | Expo Push Service (free, 600/sec per project) behind our own interface | Can switch to direct APNs/FCM later without app changes ([docs](https://docs.expo.dev/push-notifications/faq/)) |
| Billing | Stripe Billing + Customer Portal | Standard; handles trials, upgrades, tax |
| Hosting | **Railway** (web, worker, Postgres) for POC/MVP | Simplest managed Postgres + services + cron; usage billing; no Vercel |
| Custom domains | Caddy on-demand TLS (or Cloudflare for SaaS) in front of the app | Customer domains with automatic certificates, needed in M |
| Errors/logs | Sentry | Web + mobile in one place |

**Independence rule:** a status page must stay up when the customer's systems are down, and ideally when ours are degraded. MVP adds a CDN cache in front of status pages so they serve stale-but-recent content if the app is down.

### Alternatives considered
- **Fly.io instead of Railway:** better for running probes in many regions, but more ops work (machines, volumes). Could host just the probes on Fly later while the app stays on Railway.
- **Clerk instead of Better Auth:** faster setup, but per-MAU pricing and a vendor dependency in a product we sell.
- **Supabase:** bundles DB + auth, but adds lock-in and we'd still need workers elsewhere.

## 4. Core data model (first cut)

`organization` → `status_page` → `component_group` → `component`
`incident` (status, impact, affected components) → `incident_update`
`maintenance` (window, components, auto start/end) → `maintenance_update`
`monitor` (type, target, interval, regions, component) → `check_result`
`subscriber` (email/webhook/…, components, confirmed) · `alert_rule` (user, components, severities, channels, quiet hours) · `device` (push token) · `notification` (log)
`member` (user ↔ org, role) · `api_key` · `subscription` (Stripe)

## 5. Open decisions for Kendall
1. Hosting: Railway (recommended) or Fly.io.
2. Auth: Better Auth self-hosted (recommended) or Clerk.
3. Email: Resend (recommended) or Postmark / SES.
4. Pricing anchor: plan to undercut status.io (e.g. free tier + ~$29/mo starter)? Final prices are a step 4 decision.
