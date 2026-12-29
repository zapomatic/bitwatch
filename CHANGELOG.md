# Changelog

## Unreleased

- The browser console no longer prints wallet keys, addresses or integration settings, and deleting or renaming a collection removes its old name from browser storage. Cancelling a rename keeps the collection collapsed or expanded as before.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
