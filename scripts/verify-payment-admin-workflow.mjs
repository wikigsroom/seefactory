import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const adminRoot = resolve(scriptDir, "..");

function readSource(relativePath) {
  return readFileSync(resolve(adminRoot, relativePath), "utf8");
}

function assertIncludes(source, pattern, message) {
  assert.ok(source.includes(pattern), message);
}

function assertExcludes(source, pattern, message) {
  assert.ok(!source.includes(pattern), message);
}

const resourcePageSource = readSource("src/pages/ResourcePage.tsx");
const paymentAcquiringPageSource = readSource("src/pages/PaymentAcquiringPage.tsx");
const navigationSource = readSource("src/data/navigation.ts");
const packageSource = readSource("package.json");

assertExcludes(
  navigationSource,
  'path: "/wallet-withdrawals"',
  "Admin navigation must not expose a withdrawal review entry because withdrawals are closed."
);
assertIncludes(
  navigationSource,
  '"wallet-withdrawals": "历史提现记录"',
  "Admin resource titles must retain wallet withdrawals as historical records."
);

assertIncludes(
  paymentAcquiringPageSource,
  "/payment/acquiring-setting",
  "Payment acquiring page must call the active acquiring endpoint."
);
assertIncludes(
  paymentAcquiringPageSource,
  'readOnly aria-readonly="true"',
  "Payment acquiring page must show bridge currency as a read-only derived value."
);
assert.ok(
  !paymentAcquiringPageSource.includes("bridgeCurrency: form.bridgeCurrency"),
  "Payment acquiring page must not submit a manually supplied bridge currency."
);
assert.ok(
  !paymentAcquiringPageSource.includes("bridgeCurrency: event.target.value"),
  "Payment acquiring page must not allow manual bridge currency editing."
);

assertIncludes(
  resourcePageSource,
  "function EconomyRulesPanel",
  "Resource page must show the fixed economy rules panel."
);
assertIncludes(
  resourcePageSource,
  "20260622-fixed-v1",
  "Fixed economy rules panel must show the active rate version."
);
assertIncludes(
  resourcePageSource,
  "stripFixedPointRateFromConfig",
  "Admin must strip pointRate from editable config payloads."
);
assertIncludes(
  resourcePageSource,
  'if (resource === "wallet-withdrawals")',
  "Wallet withdrawals must remain available as read-only historical records."
);
assertExcludes(
  resourcePageSource,
  "updateWalletWithdrawal",
  "Admin must not expose withdrawal approve/reject/paid actions."
);
assertExcludes(
  resourcePageSource,
  "WalletWithdrawalActionModal",
  "Admin must not render a withdrawal payout modal."
);
assertExcludes(
  resourcePageSource,
  "setWithdrawalAction",
  "Admin must not queue withdrawal payout actions."
);

assertIncludes(
  packageSource,
  '"verify:payment-admin-workflow"',
  "Admin package verify must include the payment admin workflow checker."
);

console.log(JSON.stringify({
  checked: [
    "withdrawal review navigation hidden",
    "wallet withdrawals retained as historical read-only resource",
    "fixed economy rules panel",
    "fixed rate version display",
    "pointRate stripping for editable config JSON",
    "derived-only payment acquiring bridge currency",
    "withdrawal action workflow removed",
    "admin verify script registration"
  ]
}, null, 2));
