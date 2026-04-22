/**
 * Smoke tests for uid-json-extract.js (Node: vm + Buffer atob polyfill).
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const code = fs.readFileSync(
  path.join(__dirname, "../content/uid-json-extract.js"),
  "utf8"
);

const sandbox = {
  globalThis: {},
  atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const { extractUidStringsFromJsonText } = sandbox.__fbUidJsonExtract;

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assert failed");
}

// 1. Quoted string values
let u = extractUidStringsFromJsonText(
  JSON.stringify({ actor_id: "615512345678901234", noise: "x" })
);
assert(u.includes("615512345678901234"), "quoted actor_id");

// 2. Minified numeric (no quotes)
u = extractUidStringsFromJsonText('{"user_id":615512345678901234,"x":1}');
assert(u.includes("615512345678901234"), "numeric user_id");

// 3. Anti-XSSI prefix
u = extractUidStringsFromJsonText(
  'for (;;);{"viewer_id":"615512345678901234"}'
);
assert(u.includes("615512345678901234"), "for(;;); prefix");

// 4. Relay-style base64 global id (User:UID)
const relay = Buffer.from("User:615512345678901234", "binary").toString("base64");
u = extractUidStringsFromJsonText(`{"id":"${relay}"}`);
assert(u.includes("615512345678901234"), "relay id");

// 5. Typed string
u = extractUidStringsFromJsonText('{"id":"User:615512345678901234"}');
assert(u.includes("615512345678901234"), "User: prefix");

// 6. Non-JSON should return empty
u = extractUidStringsFromJsonText("<html></html>");
assert(u.length === 0, "html empty");

// 7. Very short id rejected (implementation uses min 6 digits)
u = extractUidStringsFromJsonText('{"user_id":"12345"}');
assert(!u.includes("12345"), "5-digit id rejected");

console.log("uid-json-extract smoke: OK");
