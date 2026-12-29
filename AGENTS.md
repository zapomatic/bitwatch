# Working on Bitwatch

## Before each push

Run `npm run check` (lint and unit tests, a few seconds). Use the Node version in `.nvmrc`, and run `npm ci` first if `node_modules` is missing or `package-lock.json` has changed.

Leave the browser suite (`npm run test:e2e`) to CI unless the change touches `tests/e2e` or you are debugging a browser failure. It takes several minutes and uses fixed ports, so only one checkout can run it at a time.

## Changelog

Do not edit `CHANGELOG.md` in a pull request. Add `changelog.d/<issue>.md` instead; see `changelog.d/README.md`. To prepare a release, run `npm run changelog`, then rename `## Unreleased` to the new version.

## Pull requests

A pull request does not need to be up to date with `main` to merge. Merge `main` into it only to resolve a conflict or when a change on `main` affects it, because each update runs CI again.
