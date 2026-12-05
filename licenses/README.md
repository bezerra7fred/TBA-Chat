# License texts

`THIRD_PARTY_NOTICES.md` lists the third-party packages distributed with TBA
Chat and points to the full texts in this directory.

- The Ruby list is produced from `Gemfile.lock` with the production bundle.
- The npm list is produced from `pnpm-lock.yaml` with production dependencies
  (`pnpm licenses list --json --prod`).
- Product-specific notices: `INTER.txt`, `VERO.txt`, `FREQUENCY-WORDS.txt`,
  `NSPELL.txt`, and `LAMEJS.txt`.

The public page at `/licenses` renders `THIRD_PARTY_NOTICES.md` and serves each
`.txt` file from this directory.

## Regenerating

1. Update the dependency lockfiles.
2. Regenerate the npm inventory with `pnpm licenses list --json --prod`.
3. Regenerate the Ruby inventory from the production bundle
   (`BUNDLE_WITHOUT=development:test bundle exec ruby` reading the installed
   gemspecs).
4. Rebuild `THIRD_PARTY_NOTICES.md` and add any new license text here.

Do not edit the canonical license texts except to replace them with a newer
official version from the license steward.
