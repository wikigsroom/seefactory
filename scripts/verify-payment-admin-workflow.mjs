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

const resourcePageSource = readSource("src/pages/ResourcePage.tsx");
const paymentAcquiringPageSource = readSource("src/pages/PaymentAcquiringPage.tsx");
const navigationSource = readSource("src/data/navigation.ts");
const packageSource = readSource("package.json");

assertIncludes(
  navigationSource,
  'path: "/wallet-withdrawals"',
  "Admin navigation must expose the wallet withdrawal review page."
);
assertIncludes(
  navigationSource,
  '"wallet-withdrawals"',
  "Admin resource titles must include wallet withdrawals."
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
  'const updateWalletWithdrawal = async (row: Row, status: "approved" | "rejected" | "paid"',
  "Wallet withdrawal action helper must support approved, rejected and paid transitions."
);
assertIncludes(
  resourcePageSource,
  "apiRequest(`/wallet-withdrawals/${rowId(row)}`",
  "Wallet withdrawal actions must call the admin withdrawal endpoint."
);
assertIncludes(
  resourcePageSource,
  "body: JSON.stringify({ status, ...payload })",
  "Wallet withdrawal actions must submit status and action payload."
);
assertIncludes(
  resourcePageSource,
  'onClick={() => updateWalletWithdrawal(row, "approved")}',
  "Pending withdrawals must expose an approve action."
);
assertIncludes(
  resourcePageSource,
  'onClick={() => updateWalletWithdrawal(row, "rejected")}',
  "Pending or approved withdrawals must expose a reject action."
);
assertIncludes(
  resourcePageSource,
  'onClick={() => setWithdrawalAction({ row, status: "paid" })}',
  "Pending or approved withdrawals must expose a paid action modal."
);
assertIncludes(
  resourcePageSource,
  'onSave={(payload) => updateWalletWithdrawal(withdrawalAction.row, "paid", payload)}',
  "Paid action modal must submit through the wallet withdrawal action helper."
);
assertIncludes(
  resourcePageSource,
  "if (!payoutRef.trim())",
  "Paid withdrawal action must require a payout reference before submission."
);
assertIncludes(
  resourcePageSource,
  'disabled={!["pending", "approved"].includes(String(row.status)) || updatingWithdrawal}',
  "Reject and paid actions must be disabled outside pending or approved states."
);

assertIncludes(
  packageSource,
  '"verify:payment-admin-workflow"',
  "Admin package verify must include the payment admin workflow checker."
);

console.log(JSON.stringify({
  checked: [
    "wallet withdrawal review navigation",
    "derived-only payment acquiring bridge currency",
    "approved/rejected/paid status action helper",
    "admin wallet withdrawal endpoint usage",
    "approve action button",
    "reject action button",
    "paid action modal",
    "payout reference validation",
    "state-based action disabling",
    "admin verify script registration"
  ]
}, null, 2));
