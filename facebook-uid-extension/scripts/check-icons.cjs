/**
 * Ensures manifest-referenced PNG icons exist (run: node scripts/check-icons.cjs).
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const sizes = [16, 32, 48, 128];
let failed = false;

for (const s of sizes) {
  const p = path.join(root, "icons", `icon${s}.png`);
  if (!fs.existsSync(p)) {
    console.error("FAIL: missing", path.relative(root, p));
    failed = true;
  } else {
    console.log("ok:", `icons/icon${s}.png`);
  }
}

if (failed) {
  console.error("\nRun: node generate-icons.js");
  process.exit(1);
}
console.log("\nIcon PNG check passed.");
