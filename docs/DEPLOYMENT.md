# Netlify deployment — GuilaoTecth

## Required runtime variables

Configure these in Netlify Site configuration → Environment variables. Do not commit values.

- `DATABASE_URL`: Neon PostgreSQL connection string for the GuilaoTecth project (use the pooled connection URL where appropriate).
- `BETTER_AUTH_SECRET`: unique random secret with at least 32 bytes of entropy.
- `BETTER_AUTH_URL`: canonical HTTPS URL of the branch/site being tested.
- `NEXT_PUBLIC_BETTER_AUTH_URL`: same canonical HTTPS URL.

For preview testing, prefer a stable Netlify branch deploy URL. A one-off deploy-preview URL changes and may not match Better Auth's trusted origin.

## Safe first deployment

1. Link the private GitHub repository `francoispeveguilavogui-eng/GuilaoTecth` to a new Netlify site.
2. Keep the deploy attached to the feature branch `feat/auth-admin-currency-settings`; do not publish to production/main yet.
3. Set the runtime variables above and deploy a branch preview.
4. From a trusted terminal with the same Neon `DATABASE_URL`, create the initial OWNER using the Better Auth CLI command in the README.
5. Test login, create a staff account, product/category, lot, supplier/purchase, open cash session, cash sale, close cash, and report.
6. Only after acceptance, merge the draft PR and set the production site's canonical auth URLs.

## Database migration handling

The current Neon project has the five migration records in `_prisma_migrations`; their checksums were verified against the repository. The CI workflow independently runs `prisma migrate deploy` against a disposable PostgreSQL 17 database.

Do not add `prisma migrate deploy` to every Netlify production build. Apply schema changes through a reviewed migration step, then deploy the application.
