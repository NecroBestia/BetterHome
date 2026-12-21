# Publishing BetterHome to the Obsidian Community directory

This document tracks what is ready and the remaining manual steps to submit
**BetterHome** (`id: better-home`) to the official Obsidian Community
directory. See also the official guide:
[Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)
and the
[Submission requirements for plugins](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins).

## Ready in the repository

- Public repository: `https://github.com/NecroBestia/BetterHome`.
- `manifest.json` with `id: better-home`, display name `BetterHome`, valid
  description (≤ 250 characters, ends with a period), `authorUrl`,
  `minAppVersion: 1.11.5` and `isDesktopOnly: false` (no Node.js or Electron
  APIs are used).
- `README.md` in English with features, installation, usage, network-use
  disclosure and privacy/security notes.
- `LICENSE` (MIT) and `CHANGELOG.md`.
- `versions.json` in the flat `version → minAppVersion` format expected by
  Obsidian (`{ "0.5.0": "1.11.5" }`).
- `.github/workflows/verify.yml` (typecheck + tests + build on push/PR) and
  `.github/workflows/release.yml` (build, attest and attach `main.js`,
  `manifest.json` and `styles.css` to a draft GitHub release when a tag is
  pushed).
- `docs/runtime-provenance.md` with the vendored runtime patches and SHA-256.
- A GitHub release tagged **`0.5.0`** (no `v` prefix) with the three release
  assets attached as binary attachments.

## Submit (requires the maintainer's Obsidian account)

1. Sign in at [community.obsidian.md](https://community.obsidian.md/) and link
   the GitHub account `NecroBestia` to the Obsidian profile.
2. Open the developer dashboard and add a plugin, choosing the repository
   `NecroBestia/BetterHome`.
3. Complete the listing (name **BetterHome**, description, categories/tags,
   screenshots if desired) and submit.
4. The directory reviews the `manifest.json` at the default branch and the
   release whose tag matches its `version`. Reviews usually report within a few
   minutes; once approved, the plugin appears in the Community plugins browser
   within 24 hours.
5. After publication, future versions only need a new GitHub release (tag =
   manifest version) — no new submission.

## Releasing a new version

1. Bump `version` in `manifest.json`, `package.json` and `package-lock.json`.
2. If the minimum Obsidian version changed, update `minAppVersion` in
   `manifest.json` and add `"<version>": "<minAppVersion>"` to `versions.json`.
3. Update `CHANGELOG.md` and run `npm run verify`.
4. Commit, then create and push an annotated tag with the exact version (no
   `v` prefix — `.npmrc` sets `tag-version-prefix=""`):

   ```bash
   git tag -a 0.5.0 -m "0.5.0"
   git push origin main 0.5.0
   ```

5. Let `.github/workflows/release.yml` finish. It creates a **draft** release
   with `main.js`, `manifest.json` and `styles.css` plus a build provenance
   attestation. Review the notes and publish the release.

## Pre-submission checklist

- [x] `manifest.json` id is unique lowercase/hyphenated and does not contain
      `obsidian` or end with `plugin`.
- [x] `manifest.json` description is short, generic, ends with `.`.
- [x] `main.js`, `manifest.json` and `styles.css` are built from source by CI
      (`npm run verify` runs typecheck + tests + build).
- [x] No obfuscated code, ads, telemetry or self-updaters.
- [x] Network use (Vikunja) is disclosed in the README; secrets are stored in
      Obsidian's `SecretStorage` and excluded from exports.
- [x] `LICENSE` (MIT) is present; bundled code provenance is documented.
- [ ] Maintainer submits the listing from community.obsidian.md.
- [ ] Maintainer verifies the plugin installs from the Community browser in a
      clean vault (and optionally on mobile).
