# Daybook: setup guide (about 15 minutes, all free)

Daybook is a web app you install on your phone and computer. It has three parts:

| Part | What it does | Where it runs |
|---|---|---|
| The app (`index.html`, `sw.js`, icons) | Everything you see; works offline | GitHub Pages (free) |
| Database + accounts | Stores your tasks, syncs them live between devices | Supabase (free plan) |
| `reminders` function | Sends push notifications every minute | Supabase Edge Functions (free plan) |

Until step 4 is done the app still works, but only saves on the device you're using.

---

## 1. Create a Supabase project
1. Go to **supabase.com** → sign up → **New project**. Any name, choose a database password and a region near you.
2. Wait about a minute for it to start.
3. Open **Project Settings → API**. Keep this tab open: you need the **Project URL** and the **anon public** key.
   Your *project ref* is the part of the Project URL before `.supabase.co`.

## 2. Create the database
1. Open `supabase/setup.sql` from this folder.
2. Replace `YOUR-PROJECT-REF` (near the bottom) with your project ref.
3. In Supabase, go to **SQL Editor → New query**, paste the whole file and click **Run**. It should say *Success*.

## 3. Deploy the reminders function
**In the dashboard (no tools needed):**
1. **Edge Functions → Deploy a new function → Via Editor**.
2. Name it exactly `reminders`.
3. Replace the sample code with the contents of `supabase/functions/reminders/index.ts`, then **Deploy**.
4. Open the function's **Details / Settings** and turn **Enforce JWT verification** (Verify JWT) **OFF**, then save.
   (The every-minute timer calls it without a login; the function checks logins itself where needed.)

**Or with the Supabase CLI:** `supabase functions deploy reminders --no-verify-jwt --project-ref YOUR-PROJECT-REF`

Optional: under **Edge Functions → Secrets**, add `PUSH_CONTACT` = `mailto:you@yourdomain.com` (push services use it to contact the sender if something goes wrong).

The push encryption keys are created automatically the first time the function runs. You never handle them.

## 4. Connect the app
Edit `config.js`:
```js
window.DAYBOOK_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT-REF.supabase.co',
  supabaseAnonKey: 'your anon public key',
};
```
Both values are safe to publish: row-level security means each person can only read their own data.

## 5. Put it online with GitHub Pages
1. Commit and push `config.js`.
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**. Pick the branch that has the `daybook-app` folder, folder **/ (root)**, then **Save**.
3. After a minute it's live at **https://sannanraza.github.io/web-design/daybook-app/**
4. Back in Supabase: **Authentication → URL Configuration**. Set **Site URL** to that address and add it under **Redirect URLs**. This makes confirmation and password-reset emails open the app.

(Any static host with HTTPS works too: Netlify, Cloudflare Pages or Vercel. Upload the `daybook-app` folder.)

## 6. Install it and turn on push, on each device
- **iPhone / iPad (iOS 16.4 or later):** open the link in **Safari** → **Share** → **Add to Home Screen** → open Daybook **from the Home Screen** → sign in → **Settings → Push notifications → Turn on** → Allow.
  Apple only allows web push for Home Screen apps, not Safari tabs.
- **Android:** open in Chrome → sign in → **Settings → Push notifications → Turn on**. Use **Install app** (or Chrome menu → *Install app*) for a home-screen icon.
- **Mac / Windows:** open in Chrome, Edge, Firefox or Safari → sign in → turn on push. Chrome and Edge can install it as an app from the address bar.

**Send test** in Settings confirms push works on that device.

## Moving tasks over from the Claude version
In the Claude version: **Settings → Backup → Copy backup**. In the new app: **Settings → Backup → Restore…**, paste, **Restore**.

---

## How reminders work
- A task gets a reminder when it has a **time** (for example `tomorrow 3pm`), using either its own reminder (`!30m`, or the Reminder field) or the automatic one in Settings.
- The app saves the exact reminder moment to the database. Every minute the function sends any that are due to all devices where you turned push on, so they arrive within about a minute, even when Daybook is closed.
- Each reminder is sent once. Changing the time schedules a new one, and completing the task cancels it.

## Troubleshooting
| Problem | Fix |
|---|---|
| "The reminders function isn't deployed yet" | Step 3: check the function is named `reminders` and JWT verification is off. |
| Test works but real reminders don't arrive | Check that step 2 used your real project ref. In SQL Editor run `select * from cron.job_run_details order by start_time desc limit 5;` to see the timer's runs. |
| No push option on iPhone | Open Daybook from the Home Screen icon, not Safari. iOS 16.4 or later is required. |
| "Notifications are blocked" | Allow notifications for the site in your browser or phone settings, then press Turn on again. |
| Confirmation email link opens the wrong address | Step 5.4: set Site URL and Redirect URLs. |
| Function logs show push errors | **Edge Functions → reminders → Logs**. Devices that uninstalled the app are cleaned up automatically. |

## Files
```
daybook-app/
  index.html               the app
  config.js                your Supabase URL + anon key
  sw.js                    offline cache + push notification display
  manifest.webmanifest     install info (name, icons)
  icons/                   app icons
  supabase/setup.sql       database tables, security rules, every-minute timer
  supabase/functions/reminders/index.ts   push sender
```
