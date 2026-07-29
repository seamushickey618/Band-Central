# Band Central

A multi-tenant hub for bands, labels, and promoters to manage shows, songs,
finances, inventory, and more. Real accounts, real per-user data isolation —
not the single shared-password internal tool this started as.

## What's in here

- `index.html` — app shell, styles, auth/dashboard screens
- `app.js` — all the logic: auth, project/band routing, Supabase queries, UI
- `schema.sql` — the full database schema and idempotent upgrade statements
- `migration_audit.sql` — post-migration checks for tables, columns, policies, memberships, row counts, and relational integrity

## Deploy it

```bash
git init
git add .
git commit -m "Band Central"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

Then import that repo into Vercel as its own project. No env vars needed —
the Supabase URL and public anon key are already in `app.js`. That key is
safe to expose in client code; access is controlled entirely by the
database's Row Level Security policies, not by hiding the key.

## How accounts & projects work

1. **Sign up** with an email, password, and a username.
2. **Create a project**, choosing one of four types:
   - **Single Band** — the full band hub (shows, songs, finances, inventory,
     documentation, contacts), scoped to one auto-created band.
   - **Multiple Bands** — a collection of separate, switchable band hubs
     under one account.
   - **Label** / **Promoter** — in development; currently a placeholder
     screen.
3. Every table in the database is scoped by `band_id`, and Row Level Security
   only allows a request through if the requesting user owns the project
   that band belongs to. This was verified with live tests, not just written
   and assumed: a second, unrelated logged-in account was confirmed to see
   zero rows of another user's data, and an anonymous request was confirmed
   to see zero rows as well.

## What's genuinely still needed before this is a finished public product

- **Roles within a project** (e.g. admin vs. member, for bands with more
  than one person needing access).
- **Billing** — Stripe checkout, webhooks, plan-based feature gating.
- **Per-band storage quotas** in the `band-files` bucket (currently shared,
  unlimited within Supabase's own plan limits).
- **Label and Promoter templates** — currently stub screens; would need
  their own data model and UI, following the same banded/RLS pattern as
  Single Band and Multiple Bands.
- **Email deliverability** — confirmation emails and password resets go
  through Supabase's default email sending, which is fine for testing but
  should move to a real provider (e.g. Resend, Postmark) before real users
  rely on it.

## Fleeting Colours hub parity

The band-page template now includes the complete Fleeting Colours workflow for every band: enriched song statuses (demo, finished, interlude), audio uploads and timestamp markers, automatic catalog/setlist duration totals, release metadata, dynamic structure columns, reorderable tabs, curated reorderable setlists, events/practices with gear, documents, inventory plans, contacts, finances, links, and to-dos. All reads, writes, storage records, and realtime updates remain scoped to the active `band_id`.

To update an existing database, run the full `schema.sql`, then import the legacy Fleeting Colours rows while assigning the target Band Central `band_id`. Finally, set that UUID in `migration_audit.sql` and run it. A migration is only complete when the missing-table, missing-column, missing-policy, missing-owner, and integrity queries return no rows (or zero failures), and the row-count report matches the legacy database.

## Making changes later

No build step — edit `index.html` / `app.js` directly and push; Vercel picks
it up. For schema changes, apply them directly against the Supabase project
(SQL Editor in the dashboard, or ask Claude to do it via the Supabase
connector) and keep `schema.sql` in sync as the reference copy.
