# Fleeting Colours Band Hub — Public App Sandbox

This is a **separate copy** of the Fleeting Colours band hub, pointed at its own
Supabase project (`mvfrulwessdepnpcnglp`), completely independent from the
band's real, live site. Nothing you do here touches the band's actual data —
this exists so you can safely turn it into a general-purpose product without
any risk to the tool the band actually uses day to day.

## What's different from the live band site

- **Different Supabase project** — its own URL and anon key, baked into `app.js`.
- **Empty database** — same schema/tables as the real site, but zero rows.
  No shows, songs, finances, or inventory carried over.
- Otherwise **identical code** to the live site as of the day this was created.
  Every feature (Shows, Songs, Documentation, Contacts, etc.) works the same
  way — this is a real fork, not a stripped-down demo.

## Deploy it (same as before, just don't reuse the band's repo/Vercel project)

```bash
git init
git add .
git commit -m "Fleeting Colours public app — sandbox"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_NEW_REPO.git
git push -u origin main
```

Then import that repo into Vercel as its own project — a separate Vercel
project from the band's, since it needs its own URL. No env vars needed, same
as before.

## Where this needs to go to become "a full blown public app"

This clone gives you a clean, isolated place to build the multi-tenant
foundation without breaking anything live. In order, the big pieces still
needed:

1. **Auth + multi-tenancy** — a real `bands` table, a `band_id` column on
   every other table, and RLS policies scoped to "does this logged-in user
   belong to this band" instead of today's wide-open policies.
2. **Roles within a band** (admin vs. member).
3. **Billing** — Stripe checkout, webhooks, plan gating.
4. **Onboarding** — sign up → create a band → invite members → pick a plan.
5. **Per-band storage isolation** in the `band-files` bucket.
6. **Branding** — band name/accent color instead of "Fleeting Colours"
   hardcoded everywhere.

None of the existing features need to be rebuilt — the work above is mostly
about *who can see what*, not new functionality.
