# GuilaoTecth

GuilaoTecth is an independent pharmacy management and point-of-sale application inspired by the workflow and visual organization of the supplied Meditect reference. It does not use Meditect source code or assets.

## Stack
- Next.js / React / TypeScript
- PostgreSQL on Neon
- Prisma ORM
- Better Auth (email/password, administrator roles)
- Installable PWA with manifest, static asset caching and a safe offline screen (no business data cached)

## Local setup

1. Install Node.js LTS and run `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `DATABASE_URL` to the Neon connection string (never commit credentials).
4. Generate a strong secret for `BETTER_AUTH_SECRET` (at least 32 random bytes) and set `BETTER_AUTH_URL` and `NEXT_PUBLIC_BETTER_AUTH_URL` to the app's canonical URL.
5. Run `npx prisma generate`.
6. On a fresh database, run `npx prisma migrate deploy`.
7. Create the first OWNER from a trusted local terminal after setting the runtime environment variables: `npx auth@latest create-admin --config ./src/lib/auth.ts --email admin@your-pharmacy.example --name "Pharmacy Administrator" --role OWNER`. Use your real email and enter a unique strong password at the CLI prompt; do not put the password in shell history or GitHub.
8. Run `npm run dev`.

Public sign-up is disabled. Staff accounts must be provisioned by an administrator. Never put the Neon URL, auth secret, or bootstrap credentials in GitHub source files.

## Currency settings

The pharmacy's accounting and catalogue reference currency is GNF. OWNER/ADMIN users can activate USD, EUR, XOF and XAF and maintain a manual exchange rate expressed as GNF per one unit of foreign currency. The GNF is always enabled at a rate of 1. Every sale stores the reference total in GNF plus the actual payment currency, amount received and exchange-rate snapshot, so later rate edits never rewrite historical receipts. The POS only offers currencies enabled by an administrator. Initial foreign exchange rates are placeholders and must be replaced with the pharmacy's agreed rates before accepting foreign-currency payments. Purchases, cash drawer opening/closing and cash movements remain recorded in GNF in this iteration.

In the dashboard, open **Paramètres** to manage the five currencies, enable/disable foreign currencies and edit their rates. This is separate from the legacy display-currency preference: GNF remains the accounting reference currency while the POS records the selected payment currency for each new sale.

## Development status

This is an active MVP build, not yet production-ready. The current branch now includes:
- Better Auth login, closed public registration, role-based staff creation and account deactivation;
- persistent administrator currency settings;
- product catalog create/edit/deactivate, category creation, server-side catalogue search/pagination, searchable stock lots and expiry dates;
- POS checkout, customer selection/creation, FEFO stock consumption, expired-lot exclusion, and currency-precision rounding;
- cash session open/close, cash deposits/withdrawals and cash sale tracking;
- supplier directory and purchase receiving, with stock updates in the same transaction;
- live dashboard indicators and seven-day sales trend;
- date/cashier/payment-filtered sales reports and activity audit log.

GitHub Actions validates Prisma, the full migration chain on temporary PostgreSQL, Next.js build, and TypeScript. Check the current PR status before merge. No production Netlify deployment has been made. Before first real use, complete the final build review, create the first OWNER, test all workflows with sample data, configure backups and review pharmacy-specific compliance. Credit sales and insurance billing are intentionally disabled until receivables and settlement workflows exist. Returns/refunds, full finance, barcode-scanner hardware integration, deeper offline business workflows, and expanded analytics remain for subsequent iterations. The PWA install/offline shell is present, but the app does not cache or operate on business data offline.
