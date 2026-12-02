# GuilaoTecth

GuilaoTecth is an independent pharmacy management and point-of-sale application inspired by the workflow and visual organization of the supplied Meditect reference. It does not use Meditect source code or assets.

## Stack
- Next.js / React / TypeScript
- PostgreSQL on Neon
- Prisma ORM
- Better Auth (email/password, administrator roles)
- Installable PWA (planned)

## Local setup

1. Install Node.js LTS and run `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `DATABASE_URL` to the Neon connection string (never commit credentials).
4. Generate a strong secret for `BETTER_AUTH_SECRET` (at least 32 random bytes) and set `BETTER_AUTH_URL` and `NEXT_PUBLIC_BETTER_AUTH_URL` to the app's canonical URL.
5. Run `npx prisma generate`.
6. On a fresh database, run `npx prisma migrate deploy`.
7. Create the first administrator from a trusted local terminal using the Better Auth CLI: `npx auth@latest create-admin --email admin@your-pharmacy.example --name "Pharmacy Administrator" --role ADMIN`. Use your real email and set a unique strong password when prompted.
8. Run `npm run dev`.

Public sign-up is disabled. Staff accounts must be provisioned by an administrator. Never put the Neon URL, auth secret, or bootstrap credentials in GitHub source files.

## Currency settings

The default currency is stored in the singleton `AppSettings` row. The currency settings API allows only OWNER/ADMIN users to change it and re-checks the user's active status and role against PostgreSQL on every update. Supported initial choices: GNF, XOF, XAF, EUR, USD. Each completed sale stores its currency code so changing the default does not rewrite historical sales.

## Development status

This is an active build, not a production-ready pharmacy system. The current dashboard still contains demonstration metrics and sample sales. Authentication and administrator currency settings are being integrated and need local schema validation, type-checking, and build tests before merge/deployment. Still required before real use: real product/purchase/sale APIs, atomic stock and cash transactions, audit logs, complete role permissions, backups, security review, and end-to-end tests.
