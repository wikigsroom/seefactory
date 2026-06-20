import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const adminRoot = resolve(scriptDir, "..");

function readSource(relativePath) {
  return readFileSync(resolve(adminRoot, relativePath), "utf8");
}

function parseEnvExample(source) {
  return source
    .split(/\r?\n/)
    .map((line, index) => ({ line: line.trim(), lineNumber: index + 1 }))
    .filter(({ line }) => line && !line.startsWith("#"))
    .map(({ line, lineNumber }) => {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      assert.ok(match, `.env.example line ${lineNumber} must be KEY=value.`);
      return { key: match[1], value: match[2] };
    });
}

function duplicateKeys(keys) {
  const counts = new Map();
  for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
  return Array.from(counts.entries()).filter(([, count]) => count > 1).map(([key]) => key);
}

const envExample = readSource(".env.example");
const apiSource = readSource("src/lib/api.ts");
const packageSource = readSource("package.json");
const entries = parseEnvExample(envExample);
const keys = entries.map((entry) => entry.key);
const envMap = new Map(entries.map((entry) => [entry.key, entry.value]));

assert.deepEqual(duplicateKeys(keys), [], "admin/.env.example must not define duplicate keys.");
assert.deepEqual(
  keys,
  ["VITE_API_BASE", "VITE_ADMIN_CLIENT_VERSION"],
  "admin/.env.example must document only the Admin Vite runtime variables."
);
assert.equal(
  envMap.get("VITE_API_BASE"),
  "http://127.0.0.1:10087/api/v1/admin",
  "VITE_API_BASE must point at the local Admin API prefix by default."
);
assert.match(
  envMap.get("VITE_ADMIN_CLIENT_VERSION") || "",
  /^\d+\.\d+\.\d+$/,
  "VITE_ADMIN_CLIENT_VERSION must be a semver-like version."
);

assert.ok(apiSource.includes("import.meta.env.VITE_API_BASE"), "Admin API client must read VITE_API_BASE.");
assert.ok(apiSource.includes(".replace(/\\/$/, \"\")"), "Admin API base URL must normalize trailing slashes.");
assert.ok(apiSource.includes("import.meta.env.VITE_ADMIN_CLIENT_VERSION"), "Admin API client must read VITE_ADMIN_CLIENT_VERSION.");
assert.ok(apiSource.includes("\"x-admin-client-version\": ADMIN_CLIENT_VERSION"), "Admin requests must send x-admin-client-version.");
assert.ok(packageSource.includes("\"verify:env-example\""), "Admin package must expose verify:env-example.");
assert.ok(
  packageSource.includes("pnpm verify:env-example"),
  "Admin package verify must run verify:env-example."
);

console.log(JSON.stringify({
  checked: [
    "Admin .env.example syntax",
    "Admin Vite runtime key allow-list",
    "VITE_API_BASE default Admin API prefix",
    "VITE_ADMIN_CLIENT_VERSION semver-like value",
    "API base trailing slash normalization",
    "Admin client version request header",
    "Admin verify script registration"
  ]
}, null, 2));
