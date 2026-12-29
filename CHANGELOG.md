# Changelog

## Unreleased

- Updated the Socket.IO server libraries to fix two flaws that let a website or a device on your network crash Bitwatch and stop monitoring.
- Telegram `/address`, `/accept` and `/refresh` now prefer an exact path, address or name, so `cold` can be selected when `cold 2` also exists.
- The server log no longer contains full extended keys, descriptors or the Telegram bot token. Logs written by earlier versions may still contain them, so check before sharing one.
- Telegram no longer drops commands sent just after it connects, and saving the integration is faster.
- A failed Telegram reply to `/start` or an ordinary message no longer stops the server.
- Telegram `/status`, `/address` and `/accept` now say when a balance check has failed or not run, instead of showing 0 sats or nothing pending.
- The Telegram `/backup` file no longer includes the bot token. If you ran `/backup` in a group chat before, revoke the token with @BotFather and save the new one.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
