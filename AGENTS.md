# Working on Bitwatch

## Before each push

Run `npm run check` (lint and unit tests, a few seconds). Use the Node version in `.nvmrc`, and run `npm ci` first if `node_modules` is missing or `package-lock.json` has changed.

Leave the browser suite (`npm run test:e2e`) to CI unless the change touches `tests/e2e` or you are debugging a browser failure. It takes a few minutes. To run it while another checkout is running it too, give this one its own ports with `E2E_PORT_OFFSET`, such as `CI=1 E2E_PORT_OFFSET=100 npm run test:e2e`.

## Changelog

Do not edit `CHANGELOG.md` in a pull request. Add `changelog.d/<issue>.md` instead; see `changelog.d/README.md`. To prepare a release, run `npm run changelog`, then rename `## Unreleased` to the new version.

## Releasing

Before tagging a release, refresh the pinned hashes so the release picks up Node, Alpine, and workflow security fixes:

1. **Refresh the `node:22-alpine` base image digest** in `Dockerfile` (both `FROM` lines must use the same multi-platform OCI index digest, covering `linux/amd64` and `linux/arm64`):
   ```bash
   docker buildx imagetools inspect node:22-alpine
   ```
   Copy the top-level `Digest: sha256:...` into both `FROM` lines in `Dockerfile`.
2. **Refresh the GitHub Actions commit SHAs** in `.github/workflows/*.yml`:
   Resolve each action's release tag to its full 40-character commit SHA (dereferencing annotated tags) and update both the SHA and the `# vX.Y.Z` comment:
   ```bash
   gh api repos/<owner>/<repo>/git/ref/tags/<tag> --jq '.object'
   # If type is "tag", dereference it to the commit SHA:
   gh api repos/<owner>/<repo>/git/tags/<tag-sha> --jq '.object.sha'
   ```
3. **Prepare the changelog** by running `npm run changelog` and renaming `## Unreleased` to the new version.

## Pull requests

A pull request does not need to be up to date with `main` to merge. Merge `main` into it only to resolve a conflict or when a change on `main` affects it, because each update runs CI again.
