# Kelp Finance

A personal finance tracker for students in Malaysia (amounts in RM). Log active and passive income, bills, expenses and savings by month, see the balance and savings rate, and get an AI money-coach summary.

Plain HTML, CSS and JavaScript on Cloudflare Workers, with a D1 database. No build step.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `index.js` | Landing page |
| `account.html`, `account.js` | Sign in / sign up |
| `dashboard.html`, `dashboard.js` | Accounts, monthly entries, summary, AI coach |
| `common.js` | Shared helpers: API calls, money maths, toasts, icons |
| `index.css` | All styling |
| `cloudflare_worker.js` | The API (`/api/*`): login, accounts, entries, AI coach |
| `wrangler.json` | Cloudflare config (D1 `DB`, Workers AI `AI`, static files) |
| `schema.sql` | D1 tables (run once in the D1 Console) |
| `_headers` | Security headers for the pages |
| `.assetsignore` | Files that must not be served publicly (worker code, SQL, README) |
| `hero-kelp.jpg`, `favicon.ico` | Images |
| `useless_files/` | Old React / Supabase / Lovable project. Git-ignored. Safe to delete. |

## Database

Create the tables once by pasting the statements from `schema.sql` into the D1 Console of the `my-finance` database (one at a time), then run `/tables` to check.

Money is stored as whole sen (`amount_sen`) and shown as RM in the app.

## Deploy

1. Push this folder to GitHub (the `useless_files/` folder is ignored).
2. In Cloudflare: Workers & Pages, Create, Import a repository.
3. Leave the build command empty. Deploy command: `npx wrangler deploy`.

`wrangler.json` connects the database and AI automatically.

## Notes

* Passwords are hashed with PBKDF2; sessions use an HttpOnly cookie. After 5 wrong passwords an account is locked for 15 minutes.
* The AI coach uses Workers AI (model named in `cloudflare_worker.js`) and is limited to one request per account every 30 seconds.
* Password reset by email is not included (it needs an email service).
