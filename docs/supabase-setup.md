# Supabase setup — Etsy Studio

Supabase project ref: enthxmzjmeaaxjaahlqm

## Step 1 — Create the schema

1. Open the Supabase project dashboard.
2. In the left menu, open **SQL Editor**.
3. Choose **New query**.
4. Open supabase/schema.sql in this repository.
5. Copy the complete SQL into the editor and click **Run**.
6. Confirm the query completes successfully.

This creates the MVP tables, indexes, updated-at triggers, and Row Level Security policies. Each business row is scoped to the authenticated Supabase user. Images remain in Google Drive; the database stores metadata and links.

## Step 2 — Configure Google sign-in (after schema)

1. Open **Authentication → Providers → Google** and enable Google.
2. Create/configure an OAuth client in Google Cloud Console.
3. Add the Supabase callback URL shown in the Google provider setup to the Google OAuth client's Authorized redirect URIs.
4. Add the GitHub Pages site URL to **Authentication → URL Configuration → Redirect URLs**.
5. Add the Google Client ID and Client Secret in Supabase's provider settings only.

Do not put the Google Client Secret or Supabase service-role key in this repository or browser code.

## Step 3 — Frontend connection (next implementation stage)

The browser may use the Supabase project URL and publishable/anon key only after RLS has been installed and tested. Never expose the service-role key.

The current frontend remains local-demo mode until the Supabase client and authenticated data adapter are implemented and tested.

## Important

- Do not paste database passwords, OAuth secrets, or service-role keys into ChatGPT or GitHub.
- The SQL uses auth.uid() and owner-scoped policies. Test with the intended Google account after configuring auth.
- Soft deletion is represented by deleted_at; the UI should restore rows by clearing it. A scheduled 30-day purge is a later step.
