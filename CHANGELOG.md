# Changelog

## Unreleased

- `npm run dev` no longer deletes `server/data/db.json`, and no longer fails when that file is missing.
- Development no longer needs global `nodemon` or `concurrently` installs: the server reloads with `node --watch`. Removed the redundant `async` and TypeScript-ESLint packages.
- The Telegram `/backup` file no longer includes the bot token. If you ran `/backup` in a group chat before, revoke the token with @BotFather and save the new one.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
