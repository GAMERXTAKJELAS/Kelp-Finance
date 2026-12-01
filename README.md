# Kelp Finance

A personal finance tracker for students in Malaysia (amounts in RM). Log active and passive income, bills, expenses and savings by month, carry your balance forward, and get an AI money-coach summary that learns your patterns.

Plain HTML, CSS and JavaScript on Cloudflare Workers, with a D1 database. No build step.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `index.js` | Landing page |
| `account.html`, `account.js` | Sign in / sign up (email or Google) |
| `dashboard.html`, `dashboard.js` | Accounts, monthly entries, summary, history, AI coach |
| `profile.html`, `profile.js` | Display name and your own AI key |
| `common.js` | Shared helpers: API calls, money maths, toasts, icons |
| `index.css` | All styling |
| `cloudflare_worker.js` | The API (`/api/*`) |
| `wrangler.json` | Cloudflare config (D1 `DB`, Workers AI `AI`, static files) |
| `schema.sql` | D1 tables, plus the upgrade statements for an older database |
| `_headers` | Security headers for the pages |
| `.assetsignore` | Files that must not be served publicly (worker code, SQL, README) |
| `hero-kelp.jpg`, `favicon.ico` | Images |
| `useless_files/` | Old React / Supabase / Lovable project. Git-ignored. Safe to delete. |

## Accounts, cash vs online, transfers

* Every account has a type: **Physical cash**, **Bank account** or **E-wallet**. Bank and e-wallet count as "online".
* The dashboard shows what you hold as cash, as online money, and in total.
* **Transfers** move money between two of your accounts (ATM withdrawal, e-wallet top-up, cash deposit). They change both balances but are never counted as income or spending. They carry over like any other balance.
* Deleting an account also deletes the transfers to or from it.

## How months work

* **Carry-over:** money left at the end of a month is added to the next month ("Carried over from earlier months"). Overspending carries over as a negative.
* **Repeating items:** active income, passive income and bills are copied into a new month the first time you open it. Savings and expenses are not.
* **Passive income** is copied as an *estimate* (average of the last 3 months). Editing it confirms the real amount.
* **Promos:** a bill can have a promo price for N months. After that it switches to its regular price by itself. Expenses can record a normal price to show how much a discount saved.
* **Removing:** removing a repeating item asks whether to remove it from this month only, or from this and all future months.
* **History:** the "Month-by-month history" table shows income, spending, savings and the running balance.

## AI coach

* Built-in: Cloudflare Workers AI (`gpt-oss-120b`, falling back to Llama 3.3 70B). Limited to 5 summaries per user per day, 30 seconds apart.
* Own key: on the Profile page a user can pick Gemini, OpenAI, Anthropic, Groq or OpenRouter and paste their own key. The key is encrypted with AES-GCM before it is stored. No daily limit.
* The coach reads this month, the last 6 months and its own earlier notes, so it can spot patterns.

## Secrets (Cloudflare, Settings, Variables and Secrets, type Secret)

| Name | Needed for |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google |
| `KEY_ENCRYPTION_SECRET` | Letting users save their own AI key (any random text, 32+ characters) |

Never change `KEY_ENCRYPTION_SECRET` after users have saved keys, or their keys will stop working.

## Database

New database: paste the statements from `schema.sql` into the D1 Console one at a time.
Older database: run only the "UPGRADE" statements at the bottom of `schema.sql`.

Money is stored as whole sen (`amount_sen`) and shown as RM in the app.

## Deploy

1. Push this folder to GitHub (the `useless_files/` folder is ignored).
2. In Cloudflare: Workers & Pages, Create, Import a repository.
3. Leave the build command empty. Deploy command: `npx wrangler deploy`.

## Notes

* Passwords are hashed with PBKDF2; sessions use an HttpOnly cookie. After 5 wrong passwords an account is locked for 15 minutes.
* The current month is worked out in Malaysia time (UTC+8).
* Password reset by email is not included (it needs an email service).
