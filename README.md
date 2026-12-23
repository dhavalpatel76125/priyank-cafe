# priyank-cafe

Planet Yumm stall dashboard: menu, raw materials, sales, expenses and report.
All phones share one JSON database.

## Online (Vercel)

All records are in one private file, `db.json`, in the project's Vercel Blob storage. Set it up once:

1. In the Vercel project open **Storage** > **Create Storage** > **Blob**, choose **Private** and create it.
2. Push the code, or use **Deployments** > **Redeploy** if it is already there.
3. Open the site. The first phone chooses the team PIN, every other phone types it once.

To see the PIN again, tap **Synced** on a connected phone, or open `db.json` under Storage in Vercel.
The `backups` folder there has a copy for every hour in which something changed. Load one with
Data & Backups > Restore backup.

The free plan allows about 2,000 saves a month (one sale is one save). Above that Vercel locks the storage
for up to 30 days. Phones keep their own copy meanwhile.

## On your own computer

Needs Node.js 22 or newer. There is nothing to install.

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
