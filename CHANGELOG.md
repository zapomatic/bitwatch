# Changelog

## Unreleased

- Bitwatch now refuses private extended keys (`xprv`, `yprv`, `zprv`), including inside descriptors, when you add or edit an entry or import a file. Before, they were accepted, saved in plain text in the database and written to the server log. Bitwatch only needs public keys (`xpub`). If you added a private key, move those funds to a new wallet, then delete the entry. Backups and exports made earlier still contain it.
- Collection, extended key and descriptor rows now show a warning while any of their addresses has a change to accept, including when equal amounts were received and sent. Before, those cancelled out and the row showed a green check.
- Adding an address now rejects text that is not a valid Bitcoin address, such as a mistyped character, so it is never saved as a watched address. Leading and trailing spaces are ignored. Telegram `/addaddress` uses the same check.
- Adding the same extended key with a second derivation path (for example `m/0` for receive and `m/1` for change) now creates a second entry instead of replacing the first and its addresses. Adding a name that is already used, or the same key and path twice, now returns an error. If you lost a branch this way, add it again.
- Telegram now sends each pending balance change once, even after a reconnect or restart, and alerts again when a balance returns to an earlier value. A failed send is retried at the next check. Pending changes are sent once more after upgrading.
- The address dialog stays open with your entries when Bitwatch rejects an address, such as a duplicate, and shows the reason. Saving with a missing name or address now says what is required, and a successful add shows a confirmation.
- Descriptors with a hardened step after the xpub, such as `wpkh(xpub/0'/*)`, are now rejected with a message showing where the hardened path belongs. Before, they silently watched a different set of addresses.
- Telegram setup now says to press Start on your bot before saving, shows why a save failed instead of always blaming the credentials, and says when Telegram is still off because the token or chat ID is missing.
- Nested SegWit multisig descriptors (`sh(wsh(multi(...)))` and `sh(wsh(sortedmulti(...)))`) now derive the correct addresses. Earlier versions watched addresses that are not part of your wallet, without any error. Delete and re-add any such descriptor, because saved addresses are not updated automatically.
- A mistyped or truncated extended key no longer stops the server. Adding or editing a key now shows the error, and monitoring keeps running.
- Databases from v1.4.5 and earlier no longer poll the API about 1,000 times a second. Bitwatch now uses the default 5000 ms API delay for them, and the Configuration page rejects a blank, zero or non-numeric API delay or parallel request limit with an error instead of saving it.
- Screen readers now announce whether an extended key or descriptor section is expanded.
- Clearer wording: WebSocket tracking names your configured Mempool server, the Telegram link option explains that API Endpoint links don't open from a phone on Umbrel, a failed address derivation says which path to try, and the installed app is called Bitwatch.
- Other websites open in your browser can no longer connect to Bitwatch and read or change its settings. If you run it behind your own reverse proxy, the proxy must pass the original `Host` header (in nginx, `proxy_set_header Host $host;`), or the page will not connect.
- The extended key and descriptor dialogs now stay open when saving fails, keeping what you typed and showing the error, instead of closing as if they had saved.
- Descriptors pasted with a `#` checksum at the end are now accepted. Combined `<0;1>` descriptors now say to add receive and change separately.
- "Track with WebSocket" now updates balances as soon as Mempool reports a transaction, instead of waiting for the regular check. Many Mempool servers allow only one live address by default; the others keep updating on the regular check.
- Address links now follow the API Endpoint when Mempool UI is blank, and Mempool UI is blank by default, so a local node setup no longer opens public mempool.space. If yours shows `https://mempool.space` and you use your own node, clear it and save.
- The web client no longer depends on `react-router-dom` or `@mui/icons-material`, so it installs with fewer packages. Pages, addresses and icons are unchanged.
- The browser console no longer prints wallet keys, addresses or integration settings, and deleting or renaming a collection removes its old name from browser storage. Cancelling a rename keeps the collection collapsed or expanded as before.
- Updated the Socket.IO server libraries to fix two flaws that let a website or a device on your network crash Bitwatch and stop monitoring.
- Stopping or restarting the container, or pressing Ctrl-C, now shuts the server down at once instead of waiting for the stop timeout.
- Telegram `/address`, `/accept` and `/refresh` now prefer an exact path, address or name, so `cold` can be selected when `cold 2` also exists.
- The server log no longer contains full extended keys, descriptors or the Telegram bot token. Logs written by earlier versions may still contain them, so check before sharing one.
- Telegram no longer drops commands sent just after it connects, and saving the integration is faster.
- A failed Telegram reply to `/start` or an ordinary message no longer stops the server.
- One Telegram chat that blocks the bot or has a wrong chat ID no longer disconnects the bot for every other chat. The failure is logged with the chat ID and reason.
- Telegram `/status`, `/address` and `/accept` now say when a balance check has failed or not run, instead of showing 0 sats or nothing pending.
- The Telegram `/backup` file no longer includes the bot token. If you ran `/backup` in a group chat before, revoke the token with @BotFather and save the new one.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
- `npm run dev` no longer deletes `server/data/db.json`, and no longer fails when that file is missing.
- Development no longer needs global `nodemon` or `concurrently` installs: the server reloads with `node --watch`. Removed the redundant `async` and TypeScript-ESLint packages.
- The Docker instructions now run the container in the background without `--rm`, so monitoring survives closing the terminal and reboots. They also cover Linux data folder ownership, keeping port 3117, upgrading, and the lack of a login.
- Corrected the development and testing instructions (Node 22, the Chromium install, port 3118) and the license (MIT, matching `LICENSE`). Removed the unedited Create React App `client/README.md`.
- Switching to another tab and back no longer closes open dialogs or discards text you typed in them. Balances stay on screen while the page refreshes its state.
