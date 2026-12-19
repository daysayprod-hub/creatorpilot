# CreatorPilot — AI Content Workspace

Cloudflare Workers + D1 (SQLite) + static assets. AI: Gemini API. Payments: Stripe Billing.

## Layout
- `src/` Worker (API): `worker.js` routes, `auth.js`, `plans.js` (limits), `ai.js`, `billing.js` (Stripe + webhook), `security.js`
- `public/` frontend (no inline JS/CSS — strict CSP), legal page **templates**
- `migrations/` D1 schema · `tests/` API + browser tests (`npm test`, `npm run test:e2e`)

## Go-live checklist (needs YOU)
1. `npx wrangler login`, then `npx wrangler d1 create creatorpilot` → put the returned `database_id` into `wrangler.jsonc`.
2. `npm run migrate:remote`
3. Set `APP_ORIGIN` (your real https domain) and `PRICE_LABEL_BASIC/PRO` in `wrangler.jsonc` (labels must match your Stripe prices).
4. Secrets (never commit): `npx wrangler secret put GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_BASIC`, `STRIPE_PRICE_PRO`, `TURNSTILE_SECRET`; plain var `TURNSTILE_SITEKEY`.
5. Stripe (Germany): create Products/Prices (monthly) for Basic and Pro; webhook endpoint `https://<domain>/api/stripe/webhook` with events `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`; configure the Customer Portal (cancel, switch between Basic/Pro, invoices); decide VAT handling (Stripe Tax → set `STRIPE_AUTOMATIC_TAX=1`).
6. Fill every `[placeholder]` in `public/{impressum,privacy,terms,cancellation}.html` and have them reviewed by a lawyer (German version required for German consumers).
7. `npm run deploy`, attach your custom domain, then run a real small payment in Stripe **live mode** and verify the webhook updates the plan.

Local dev: copy `.dev.vars.example` → `.dev.vars`, `npm run dev`.
