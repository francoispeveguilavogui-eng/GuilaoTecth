# GuilaoTecth

GuilaoTecth is a pharmacy management and point-of-sale application inspired by the workflow and visual organization of the supplied Meditect reference. It is an independent implementation; it does not use Meditect source code or assets.

## Planned stack
- Next.js / React (frontend and server API)
- TypeScript
- PostgreSQL on Neon
- Prisma ORM
- Installable PWA (planned)

## Development

1. Install Node.js (LTS).
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` (Neon connection string; never commit credentials).
4. Run `npx prisma generate` and `npx prisma db push` for the initial development database.
5. Run `npm run dev`.

## Important
The application is being built in stages. The initial repository scaffold is not yet production-ready. Before real pharmacy use, add and test authentication, authorization, tenant/shop boundaries, audit logging, transaction-safe sales and inventory, backups, and deployment secrets.

## Currency
The administrator will select the store's default currency in settings. Currency code and display configuration are stored in the database; changing the default will not rewrite historical transaction amounts. Multi-currency sales and exchange-rate conversion are separate features and must not be assumed.
