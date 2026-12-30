# Deadline Extractor

A simple web app that finds deadlines in your Gmail (or from a Gmail screenshot) and adds them to your Google Calendar **after you approve them**.

## What it does
- **Sign in with Google** (anyone can sign in).
- **Scan recent unread Gmail** for anything with a date (deadlines, meetings, appointments, etc.). Results go to a review list - nothing is added automatically.
- **Upload a Gmail screenshot** to extract deadlines from the image. The screenshot is **not saved** after reading.
- **Review & approve**: edit, dismiss, or add a deadline to your **main Google Calendar**.
- Avoids duplicates (the same Gmail message won't be imported twice).

## Tech (for hosting)
- Next.js (web app) hosted on **Vercel**
- **Supabase** (Postgres) for storing users/tokens/deadlines
- **Google** OAuth (Gmail read + Calendar events)
- **Gemini (Google AI)** for smart extraction (text + screenshots)

## Setup (what you need to do)

### 1. Supabase (the "filing cabinet")
1. Create a Supabase project.
2. In SQL Editor, run the SQL in `supabase/migrations/0001_init.sql`.
3. Copy these values (Project Settings -> API):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (keep this secret)

### 2. Google Cloud (the "key badge" for Gmail + Calendar)
1. Go to Google Cloud Console and create/select a project.
2. Enable APIs: **Gmail API** and **Google Calendar API**.
3. Configure the OAuth consent screen (External is fine; add yourself as a test user while in testing).
4. Create OAuth credentials: **OAuth client ID** -> **Web application**.
5. Add redirect URIs:
   - Local: `http://localhost:3000/api/auth/callback/google`
   - Vercel: `https://YOUR-VERCEL-DOMAIN/api/auth/callback/google`
6. Copy the **Client ID** and **Client Secret**.

### 3. Gemini (smart reader)
- Create a Gemini API key (Google AI Studio) and use it as `GEMINI_API_KEY`.
- The model defaults to `gemini-3.8-flash` (can be changed via `GEMINI_MODEL`).

### 4. Environment variables
Copy `.env.example` to `.env.local` and fill in values:

```bash
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=use-a-long-random-string
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-3.8-flash
```

> Never commit real secrets. `.env.local` is ignored by git.

### 5. Run locally
Requires Node.js 18+.

```bash
npm install
npm run dev
```
Open http://localhost:3000.

### 6. Deploy to Vercel (the "shop")
1. Push this repo to GitHub (repo: `prathamesh-sanap/EDI-Project`).
2. In Vercel, **Add New Project** -> import the GitHub repo.
3. Add the same environment variables in Vercel (set `NEXTAUTH_URL` to your real Vercel URL, e.g. `https://your-app.vercel.app`).
4. Deploy.
5. Make sure the Vercel callback URL is added in Google Cloud: `https://your-app.vercel.app/api/auth/callback/google`.

## How to use
1. Open the site and **Sign in with Google** (grant Gmail read + Calendar access).
2. Click **Scan recent unread emails** OR upload a screenshot.
3. Review the found items, edit if needed, then click **Add to Calendar** (or Dismiss).

## Notes / limits
- Scans the **10 most recent unread inbox emails from the last 30 days** (to keep it fast/safe).
- "Deadline" = anything with a date (due dates, meetings, appointments, etc.), per your choice.
- Screenshots are processed in memory and **not stored**.
- Emails are scanned one at a time with a short pause between them. On Gemini 429/503/timeout errors, extraction retries up to 3 times with increasing delays (honouring `Retry-After` / Gemini's `retryDelay`), then falls back to `gemini-3.5-flash-lite` if your API key has access. Each email gets a 24-second slice within a 48-second total scan budget (under Vercel's 60-second limit): successful results are saved as they go, and any remaining emails are left for the next scan. Failed emails are never marked as processed.
- The Google refresh token is stored in Supabase so scanning can work; keep your service role key private.

## Important security notes
- Never commit real secrets. `.env.local` is ignored by git.
- Tokens/keys shared in chat should be revoked/rotated after setup.

See `/privacy` for the published privacy policy.