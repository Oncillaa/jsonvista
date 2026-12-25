<div align="center">

**[Open the app online →](https://oncillaa.github.io/apps/jsonvista/)** · [Downloads](https://github.com/Oncillaa/jsonvista/releases) · [All 15 portable tools](https://github.com/Oncillaa/oncilla-offline-studio/releases/tag/v1.1.0)

<img src="docs/banner.svg" width="100%" alt="JsonVista · A local JSON workspace">

[Русский](README.ru.md) · [Run locally](#run-locally) · [Comparison](docs/compare.png) · [Mobile screenshot](docs/mobile.png) · [MIT](LICENSE)

</div>

**Open a JSON file without changing what it says.** JsonVista validates, explores, formats, and compares JSON in your browser. Unlike a formatter built on JavaScript’s standard number conversion, it preserves values such as `9007199254740993` and `1e10000` exactly when formatting or downloading. No accounts, uploads, analytics, or runtime dependencies.

[![JsonVista desktop with the synthetic JSON tree and an exact large number in the inspector](docs/desktop.png)](docs/desktop.png)

## Workflow

1. **Open or paste.** Open a UTF-8 JSON file, drop it on a source panel, or paste text into the editor. Choose **Validate** to update the view. A malformed document shows the error and its source location when available.
2. **Explore.** Expand the tree, search keys or values, or start a search with `/` to match a JSON Pointer. Filter by type, inspect a value, copy its exact text or path, and format/save the source with two spaces, four spaces, or no extra whitespace.
3. **Compare.** Use A and B sources, then select **Compare A → B**. Browse additions, removals, and changed values. Inspect both values or swap the sources to reverse the comparison. The app comes with two synthetic configurations to try.
4. **Use a keyboard or phone.** `Ctrl+Enter` / `⌘+Enter` validates the active source or runs the comparison. Mobile starts with the editor collapsed; use its source header to open it. English and Russian are built in.

## What the comparison means

- Objects are compared by decoded key, independent of property order. Duplicate decoded keys are rejected so a value cannot disappear silently.
- Arrays are compared by index, not by an inferred ID. Inserting an array item at the front can therefore show changes at subsequent indices. A whole added/deleted subtree is counted once.
- Numbers are compared by exact decimal value: `1.0e2` and `100` match; neighboring integers above JavaScript’s safe integer limit do not. This comparison treats `-0` and `0` as equivalent, while formatting preserves the original number spelling. String escapes and ordinary whitespace may be normalized during formatting.
- Search results and large collections are paginated. Style and preview limits do not modify sources. Comparison is a read-only inspection, not a JSON Patch generator.

## Run locally

Requires Node.js 20+ for the included server or tests:

```bash
npm start
```

Open [http://127.0.0.1:8788/](http://127.0.0.1:8788/). No install step. The server binds to loopback and serves an explicit list of static files. Any other local static server also works; opening `index.html` directly as a file is not supported because the browser loads JavaScript modules.

For static hosting, publish **only** `index.html`, `src/`, and `assets/mark.svg`. The app uses relative paths and supports a GitHub Pages subpath. There is no backend or service worker.

## Limits and privacy

JSON stays in the current tab’s memory. Reloading starts with the samples. The optional language preference can persist; the app does not cache or store documents. Leading UTF-8 BOM is accepted. Limits per source: **2 MiB**, **30,000 values**, depth **96**, **60,000 UTF-16 code units** for an individual string or numeric token. Formatted output also has a size limit. Clipboard and downloads are opt-in and may contain private content; check what you copy or share.

## Verify

```bash
npm test                        # No npm install
# Optional real Chromium desktop + mobile acceptance test:
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/browser_smoke.py
```

Use `--screenshots docs` to refresh actual app captures and `--chromium /path/to/chromium` to use an existing browser binary. The suite covers the nested `/apps/jsonvista/` route, file import, validation errors, reversible structural comparison, large-number download, real clipboard copy, and mobile touch navigation. Physical phones and Safari were not tested.

[MIT license](LICENSE)
