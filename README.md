# priyank-cafe

Planet Yumm stall dashboard: menu, raw materials, sales, expenses and report.
All phones share one JSON database.

## Start

Needs Node.js 18 or newer. There is nothing to install.

```
node server.js
```

The window shows the link for phones and the team PIN. Phones must be on the same Wi-Fi as the
computer. If Windows Firewall asks, allow Node.js on private networks. Each phone asks for the PIN once.

## Where the data is

| File | What it holds |
|---|---|
| `data/db.json` | All records: event, menu, materials, ledger. Money is in paise (₹80 = 8000). |
| `data/pin.txt` | Team PIN. Change it here, then restart the server. |
| `data/backups/` | One copy per hour in which something changed. Load one with Data & Backups > Restore backup. |

The `data` folder is not uploaded to GitHub. Stop the server before editing `db.json` by hand.

## Good to know

- Phones check for new records every 4 seconds.
- Without a connection, an open page keeps working and syncs later. Do not close or reload it while
  offline, because the page itself loads from the server.
- If two phones change the same field, the last one to sync wins. Separate entries are always kept.
- Opening `index.html` directly, without the server, saves only in that browser.
- `PORT`, `HOST` and `DATA_DIR` can be set as environment variables. On a public server, use HTTPS.
