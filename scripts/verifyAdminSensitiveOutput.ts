import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const adminRoutesSource = readFileSync(resolve(backendRoot, "src/routes/admin.routes.ts"), "utf8");

assert.ok(
  adminRoutesSource.includes("function sanitizeAdminResource"),
  "admin routes must use a resource-aware response sanitizer"
);
assert.ok(
  adminRoutesSource.includes('"passwordHash"') &&
    adminRoutesSource.includes('"accessTokenEncrypted"') &&
    adminRoutesSource.includes('"refreshTokenEncrypted"') &&
    adminRoutesSource.includes('"sessionKeyEncrypted"'),
  "admin response sanitizer must remove password and login token fields"
);
assert.ok(
  adminRoutesSource.includes("configEditableResources") &&
    adminRoutesSource.includes('"payment-providers"') &&
    adminRoutesSource.includes('"newapi-providers"') &&
    adminRoutesSource.includes('"generation-provider-configs"') &&
    adminRoutesSource.includes('"crypto-acquiring-settings"'),
  "admin detail responses must only allow configEncrypted for editable configuration resources"
);
assert.ok(
  adminRoutesSource.includes("sanitizeAdminResource(module, row)") &&
    adminRoutesSource.includes("sanitizeAdminResource(task.module, row)"),
  "admin CSV export creation and download fallback must sanitize rows before rendering"
);
assert.ok(
  adminRoutesSource.includes("list.map((item) => sanitizeAdminResource(resource, item))"),
  "generic admin list response must sanitize every row"
);
assert.ok(
  adminRoutesSource.includes("sanitizeAdminResource(resource, doc, { includeConfigEncrypted: true })"),
  "generic admin detail response must use explicit configEncrypted allow-listing"
);
assert.ok(
  adminRoutesSource.includes("created(res, sanitizeAdminResource(resource, doc))") &&
    adminRoutesSource.includes("ok(res, sanitizeAdminResource(resource, doc))"),
  "generic admin mutation responses must sanitize saved documents"
);
assert.ok(
  !adminRoutesSource.includes("created(res, doc);") &&
    !adminRoutesSource.includes("ok(res, doc);"),
  "generic admin routes must not return raw documents directly"
);

console.log(JSON.stringify({
  checked: [
    "resource-aware admin response sanitizer",
    "password and login token field removal",
    "configEncrypted detail allow-list",
    "sanitized CSV export rows",
    "sanitized generic admin list rows",
    "sanitized generic admin detail response",
    "sanitized generic admin mutation responses"
  ]
}, null, 2));
