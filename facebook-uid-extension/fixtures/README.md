# DOM fixtures

- **`sample-thread.html`** — minimal structure with `role="main"`, `data-ad-preview="message"`, `UFI2Comment/body`, and `dir="auto"` text nodes used by `content/content.js` keyword scan.
- Run **`npm run test:fixtures`** from the repo root to verify the fixture still contains the strings the smoke script expects (no browser required).

When Facebook changes the real DOM, update **`FB_SELECTORS`** in `content/content.js` and extend this fixture so `selector-smoke` keeps catching regressions early.
