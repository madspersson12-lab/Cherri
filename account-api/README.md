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
- `POST /api/register` to create an account and zero-balance wallet
- `POST /api/login` to verify credentials and issue a session
- `GET /api/me` to return account, wallet and subscription access status
- `POST /api/logout` to revoke a session

Registration and login are implemented as an initial development flow. Passwords are hashed server-side with PBKDF2-HMAC-SHA-256 (310,000 iterations); only SHA-256 hashes of random session tokens are stored. Authenticated requests use `Authorization: Bearer <token>`. Rate limiting, email verification, password reset, production token-storage review and broader security hardening are still required before public launch. Subscription enforcement must also be applied independently by every protected generation endpoint.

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

5. Test `GET http://localhost:8787/health` and `GET http://localhost:8787/api/catalog`.
6. Send JSON with `email` and a password of at least 12 characters to `POST http://localhost:8787/api/register`. Use the returned session token as a Bearer token for `GET /api/me` and `POST /api/logout`. `POST /api/login` accepts the same email and password.

The initial credit package rows are imported as inactive drafts. They reflect the current website preview values only; they are not purchasable until prices are confirmed and packages are deliberately activated. Subscription plans are empty until subscription pricing and billing intervals are decided.

## Cloud deployment

1. Create a Cloudflare D1 database named `cherri-account` (the `npm run db:create` command does this).
2. Replace the local placeholder `database_id` in `wrangler.toml` with the real D1 database ID returned by Cloudflare.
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
