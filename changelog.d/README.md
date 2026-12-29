# Changelog entries

Add one file per change here instead of editing `CHANGELOG.md`, so that open pull requests do not conflict with each other.

- Name it after the issue, such as `91.md`. Without an issue, use a short name, such as `faster-startup.md`.
- Write one or more `- ` list items for someone who uses Bitwatch: what changed and what they need to do.

```markdown
- Stopping the container now shuts the server down at once instead of waiting for the stop timeout.
```

When preparing a release, run `npm run changelog`. It moves every entry into the `## Unreleased` section of `CHANGELOG.md` and deletes the files.
