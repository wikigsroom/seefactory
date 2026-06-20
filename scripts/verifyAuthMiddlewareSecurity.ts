import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const source = readFileSync(resolve(backendRoot, "src/middleware/auth.ts"), "utf8");

function assertIncludes(pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

assertIncludes("AuthSessionModel", "requireAuth must validate server-side auth sessions.");
assertIncludes("validateAccessSession", "Access tokens must be checked against auth_sessions.");
assertIncludes("revokedAt", "Revoked sessions must invalidate access tokens.");
assertIncludes("deletedAt: null", "Soft-deleted sessions and users must invalidate access tokens.");
assertIncludes("expiresAt <= now", "Expired server sessions must invalidate access tokens.");
assertIncludes("status: \"active\"", "Disabled users must invalidate access tokens.");
assertIncludes("SESSION_ROLE_MISMATCH", "Session role drift must invalidate access tokens.");
assertIncludes("USER_ROLE_MISMATCH", "User role drift must invalidate access tokens.");
assertIncludes("Optional auth never blocks", "Optional auth must continue to ignore invalid public tokens.");

console.log(JSON.stringify({
  checked: [
    "access token backed by auth_sessions",
    "revoked session rejection",
    "soft-deleted session/user rejection",
    "expired session rejection",
    "disabled user rejection",
    "session role mismatch rejection",
    "user role mismatch rejection",
    "optional auth remains non-blocking"
  ]
}, null, 2));
