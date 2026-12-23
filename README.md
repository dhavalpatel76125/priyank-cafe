# priyank-cafe

Planet Yumm stall dashboard: menu, raw materials, sales, expenses and report.
All phones share one JSON database.

## Online (Vercel)

Vercel cannot keep a `db.json` file, so `api/data.js` stores the same JSON in a free Upstash Redis
database. Set it up once in the Vercel project:

1. **Storage** > **Create Database** > **Upstash for Redis**. Choose the Mumbai region and the free plan,
   then connect it to this project.
2. **Settings** > **Environment Variables**: add `STALL_PIN` with 8 or more characters. This is the team PIN.
3. **Deployments** > open the latest one > **Redeploy**.

Each phone asks for the PIN once. A copy is kept for every hour in which something changed, for 30 days,
under `planet-yumm:backup:...` in the Upstash data browser. Save one as a `.json` file to load it with
Data & Backups > Restore backup.

## On your own computer

Needs Node.js 18 or newer. There is nothing to install.

```
node server.js
```

The window shows the link for phones on the same Wi-Fi and the team PIN. Records are in `data/db.json`,
the PIN is in `data/pin.txt` and hourly copies are in `data/backups/`. This folder is not uploaded to
GitHub, and it is separate from the online database. Stop the server before editing `db.json` by hand.

## Good to know

- Phones check for new records every 4 seconds.
- Without a connection, an open page keeps working and syncs later. Do not close or reload it while
  offline, because the page itself loads from the server.
- If two phones change the same field, the last one to sync wins. Separate entries are always kept.
- Money is stored in paise (₹80 = 8000).
