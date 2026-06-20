import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const adminRoutesSource = readFileSync(resolve(backendRoot, "src/routes/admin.routes.ts"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

function extractSetBody(name: string) {
  const match = adminRoutesSource.match(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\);`));
  assert.ok(match, `${name} must be declared as a Set.`);
  return match[1];
}

function assertSetIncludes(setName: string, values: string[]) {
  const body = extractSetBody(setName);
  for (const value of values) {
    assertIncludes(body, `"${value}"`, `${setName} must include ${value}.`);
  }
}

function assertSetExcludes(setName: string, values: string[]) {
  const body = extractSetBody(setName);
  for (const value of values) {
    assert.ok(!body.includes(`"${value}"`), `${setName} must not include ${value}.`);
  }
}

assert.ok(
  extractSetBody("genericCreateBlockedResources").includes("...genericBulkBlockedResources"),
  "genericCreateBlockedResources must inherit bulk blocked resources, including gallery-works."
);
assert.ok(
  extractSetBody("genericDeleteRestoreBlockedResources").includes("...genericBulkBlockedResources"),
  "genericDeleteRestoreBlockedResources must inherit bulk blocked resources, including gallery-works."
);
assert.ok(
  !extractSetBody("genericUpdateBlockedResources").includes("...genericBulkBlockedResources"),
  "genericUpdateBlockedResources must not inherit all bulk blocked resources because gallery-works must remain patchable."
);

assertSetIncludes("genericBulkBlockedResources", [
  "audit-logs",
  "export-tasks",
  "credit-transactions",
  "wallet-accounts",
  "wallet-transactions",
  "generation-tasks",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "crypto-payments",
  "wallet-withdrawals",
  "gallery-works"
]);

assertSetIncludes("genericCreateBlockedResources", [
  "assets",
  "works",
  "commission-records"
]);

assertSetIncludes("genericUpdateBlockedResources", [
  "audit-logs",
  "export-tasks",
  "credit-transactions",
  "wallet-accounts",
  "wallet-transactions",
  "generation-tasks",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "crypto-payments",
  "wallet-withdrawals",
  "assets",
  "works",
  "commission-records"
]);
assertSetExcludes("genericUpdateBlockedResources", ["gallery-works"]);

for (const pattern of [
  "function assertGenericMutationResource",
  "ADMIN_GENERIC_MUTATION_UNSUPPORTED",
  "assertGenericMutationResource(resource, \"create\")",
  "assertGenericMutationResource(resource, \"update\")",
  "assertGenericMutationResource(resource, \"delete\")",
  "assertGenericMutationResource(resource, \"restore\")",
  "PAYMENT_ORDER_STATUS_ACTION_REQUIRED"
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin generic mutation boundary must include ${pattern}.`);
}

for (const pattern of [
  "adminRouter.post(\"/gallery-works/:id/feature\"",
  "adminRouter.post(\"/gallery-works/:id/unfeature\"",
  "adminRouter.post(\"/gallery-works/:id/hide\"",
  "adminRouter.post(\"/gallery-works/:id/restore\"",
  "adminRouter.patch(\"/:resource/:id\"",
  "adminRouter.patch(\"/wallet-withdrawals/:id\"",
  "adminRouter.post(\"/payment-orders/:id/mark-paid\"",
  "adminRouter.post(\"/payment-orders/:id/close\"",
  "adminRouter.post(\"/payment-orders/:id/mark-failed\"",
  "adminRouter.post(\"/payment/crypto-orders/:id/sync\"",
  "adminRouter.post(\"/payment/telegram-stars-orders/:id/sync\""
]) {
  assertIncludes(adminRoutesSource, pattern, `Dedicated admin action route must remain available: ${pattern}.`);
}

console.log(JSON.stringify({
  checked: [
    "generic bulk mutation blocks audit, ledger, payment, withdrawal, task and gallery resources",
    "generic create blocks gallery works and system-owned asset, work and commission resources",
    "generic update blocks read-only resources while allowing gallery works display edits",
    "generic create/update/delete/restore routes enforce mutation boundaries",
    "payment order status still requires dedicated action endpoint",
    "dedicated gallery, withdrawal, payment and sub-order action routes remain available"
  ]
}, null, 2));
