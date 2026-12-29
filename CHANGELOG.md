# Changelog

## Unreleased

- The warning icon on a failed address now shows why the balance check failed, and saving an API endpoint that does not start with `http://` or `https://` is rejected.
- Extended key presets now select a receive or change branch. If you used a removed preset, edit the saved derivation path to include the branch your wallet uses and verify the first derived address. For example, use `m/84'/0'/0'/0` for native SegWit receive addresses from the first account.
