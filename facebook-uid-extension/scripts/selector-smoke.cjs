/**
 * Smoke check: fixture HTML still contains markers used by FB UID scanners.
 * Run: npm run test:fixtures
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const fixturePath = path.join(root, "fixtures", "sample-thread.html");
const html = fs.readFileSync(fixturePath, "utf8");

const checks = [
  ["role=main", /role="main"/i.test(html)],
  ["data-ad-preview=message", /data-ad-preview="message"/i.test(html)],
  ["UFI2Comment/body", /UFI2Comment\/body/i.test(html)],
  ["dir=auto", /dir="auto"/i.test(html)],
  ["profile.php?id=", /profile\.php\?id=\d+/i.test(html)],
];

let failed = false;
for (const [label, ok] of checks) {
  if (!ok) {
    console.error("FAIL:", label);
    failed = true;
  } else {
    console.log("ok:", label);
  }
}

if (failed) {
  console.error("\nUpdate fixtures/sample-thread.html or FB_SELECTORS in content/content.js.");
  process.exit(1);
}
console.log("\nAll fixture selector smoke checks passed.");
