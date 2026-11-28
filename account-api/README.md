# Cherri Account API

A separate account, subscription and wallet backend for the existing GitHub Pages website.

This project uses a Cloudflare Worker and Cloudflare D1. The repository already contains a Cloudflare Worker for the Interpreter, so this keeps the backend on the same deployment platform without putting secrets or business logic in browser code.

## Current foundation

- D1 schema for users and hashed-token sessions
- Subscription plans and subscription records
- Wallets and an auditable wallet transaction ledger
- Credit packages
- Payments and idempotent payment events
- `GET /health` database health check
- `GET /api/catalog` for active subscription and credit packages

Authentication, subscription enforcement, wallet mutations and payment webhooks are intentionally not exposed yet. They must be implemented server-side before the website is switched from its current demo behavior.

## Local setup

Requirements: Node.js 20+ and npm.

1. Install dependencies:

   `npm install`

2. Create the local D1 database:

   `npm run db:create`

3. Apply the schema locally:

   `npm run db:migrate:local`

4. Start the Worker:

   `npm run dev`

5. Test:

   - `GET http://localhost:8787/health`
   - `GET http://localhost:8787/api/catalog`

The initial credit package rows are imported as inactive drafts. They reflect the current website preview values only; they are not purchasable until prices are confirmed and packages are deliberately activated. Subscription plans are empty until subscription pricing and billing intervals are decided.

## Cloud deployment

1. Create a Cloudflare D1 database named `cherri-account`.
2. Replace the placeholder `database_id` in `wrangler.toml` with the real D1 database ID.
3. Set `ALLOWED_ORIGIN` to the exact production Cherri website origin.
4. Apply migrations with `npm run db:migrate:remote`.
5. Deploy with `npm run deploy`.

Do not commit API keys, payment credentials, database credentials or other secrets.

## Access rule

The eventual generation API must verify on the server that the authenticated user has an active subscription whose paid period has not expired. A wallet balance alone never grants generation access. Expired subscriptions do not erase wallet balances.

## Payment integration

Payment records are provider-neutral. A future adapter will verify signed provider notifications, deduplicate provider event IDs, and apply subscription or wallet changes atomically. Never award credits based on a browser redirect or client-side success message.

## Important

This is the backend foundation, not a production-ready account or payment service. Do not point the live website at it until authentication, authorization, rate limiting, account recovery, subscription lifecycle handling and payment verification have been implemented and tested.
