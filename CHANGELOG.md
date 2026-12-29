# Changelog

## Unreleased

- Telegram no longer drops commands sent just after it connects, and saving the integration is faster.
- A failed Telegram reply to `/start` or an ordinary message no longer stops the server.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
