# Changelog

## Unreleased

- A failed save, such as a full disk, no longer empties `db.json`. The database is written to a temporary file and then renamed into place, and actions that fail to save report an error instead of appearing to succeed.
- Screen readers now announce whether an extended key or descriptor section is expanded.
- Clearer wording: WebSocket tracking names your configured Mempool server, the Telegram link option explains that API Endpoint links don't open from a phone on Umbrel, a failed address derivation says which path to try, and the installed app is called Bitwatch.
- The web client no longer depends on `react-router-dom` or `@mui/icons-material`, so it installs with fewer packages. Pages, addresses and icons are unchanged.
- The browser console no longer prints wallet keys, addresses or integration settings, and deleting or renaming a collection removes its old name from browser storage. Cancelling a rename keeps the collection collapsed or expanded as before.
- Updated the Socket.IO server libraries to fix two flaws that let a website or a device on your network crash Bitwatch and stop monitoring.
- Stopping or restarting the container, or pressing Ctrl-C, now shuts the server down at once instead of waiting for the stop timeout.
- Telegram `/address`, `/accept` and `/refresh` now prefer an exact path, address or name, so `cold` can be selected when `cold 2` also exists.
- The server log no longer contains full extended keys, descriptors or the Telegram bot token. Logs written by earlier versions may still contain them, so check before sharing one.
- Telegram no longer drops commands sent just after it connects, and saving the integration is faster.
- A failed Telegram reply to `/start` or an ordinary message no longer stops the server.
- Telegram `/status`, `/address` and `/accept` now say when a balance check has failed or not run, instead of showing 0 sats or nothing pending.
- The Telegram `/backup` file no longer includes the bot token. If you ran `/backup` in a group chat before, revoke the token with @BotFather and save the new one.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
- `npm run dev` no longer deletes `server/data/db.json`, and no longer fails when that file is missing.
- Development no longer needs global `nodemon` or `concurrently` installs: the server reloads with `node --watch`. Removed the redundant `async` and TypeScript-ESLint packages.
