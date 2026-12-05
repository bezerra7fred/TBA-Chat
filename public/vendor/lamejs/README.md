# lamejs

Vendored, unmodified `@breezystack/lamejs` 1.2.7, used only to encode voice
notes as MP3.

- `lamejs.js` is the package's unminified ES module (`dist/lamejs.js`).
- `LICENSE` is the package's license file; lamejs is LGPL-3.0.
- Source: https://github.com/zhuker/lamejs and
  https://github.com/breezystack/lamejs

The application loads this file as a separate module from
`/vendor/lamejs/lamejs.js` after the first MP3 conversion is requested. It is
not bundled or minified with application code, so it can be replaced by
overwriting this file with another compatible lamejs build.

Full license texts: `licenses/LGPL-3.0.txt` and `licenses/GPL-3.0.txt`.
