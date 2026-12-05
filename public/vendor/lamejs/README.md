# lamejs

Vendored, unmodified `@breezystack/lamejs` 1.2.7, used only to encode voice
notes as MP3.

- `lamejs.js` is the package's unminified ES module (`dist/lamejs.js`).
- `LICENSE` is the package's license file; lamejs is LGPL-3.0.
- Source of version 1.2.7, pinned to the commit published as 1.2.7 (the
  repository has no 1.2.7 tag):
  https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c
- Package archive: https://registry.npmjs.org/@breezystack/lamejs/-/lamejs-1.2.7.tgz
- Upstream project: https://github.com/zhuker/lamejs

The application loads this file as a separate module from
`/vendor/lamejs/lamejs.js` after the first MP3 conversion is requested. It is
not bundled or minified with application code, so it can be replaced by
overwriting this file with another compatible lamejs build.

Full license texts: `licenses/LGPL-3.0.txt` and `licenses/GPL-3.0.txt`.
