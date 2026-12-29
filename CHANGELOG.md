# Changelog

## Unreleased

- Updated the Socket.IO server libraries to fix two flaws that let a website or a device on your network crash Bitwatch and stop monitoring.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
