import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const adminRoutesSource = readFileSync(resolve(backendRoot, "src/routes/admin.routes.ts"), "utf8");
const modelSource = readFileSync(resolve(backendRoot, "src/models/index.ts"), "utf8");
const providerServiceSource = readFileSync(resolve(backendRoot, "src/services/provider.service.ts"), "utf8");
const publicRoutesSource = readFileSync(resolve(backendRoot, "src/routes/index.ts"), "utf8");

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
  "function objectIdText(value: unknown)",
  "candidate.toHexString",
  "text !== \"[object Object]\"",
  "mongoose.isValidObjectId(objectId)",
  "sanitized.id = sanitized._id",
  "const providerBodySchema = z.object",
  "providerPatchBodySchema = providerBodySchema.omit({ providerKey: true })",
  "endpointBaseUrl: z.string().trim().min(1).max(500)",
  "apiKey: z.string().trim().max(500)",
  "weight: z.coerce.number().int().min(1).max(1000).default(1)",
  "priority: z.coerce.number().int().min(1).max(10000).default(100)",
  "priceCents: z.coerce.number().int().min(0).optional()",
  "adminRouter.get(\"/provider-models\"",
  "adminRouter.get(\"/provider-models/:id\"",
  "attachProviderModelMappings",
  "mappedModelKey: model.modelKey",
  "mappedPriceCents: model.priceCents ?? model.pricePoints ?? 0",
  "normalizeAdminResourceWriteForMutation(resource, req.body || {})",
  "normalizeAdminResourceWriteForMutation(resource, req.body || {}, before)"
]) {
  assertIncludes(adminRoutesSource, pattern, `Provider/model admin contract must include ${pattern}.`);
}

for (const pattern of [
  "function adminToolModeOptions",
  "async function assertAdminToolConfig",
  "ADMIN_TOOL_CONFIG_INVALID",
  "Home tabs only support recommended, ai_image and ai_video.",
  "Mode outputType must be included in tool outputTypes.",
  "adminRequiredSlots",
  "adminHasRequiredAssetType",
  "adminFindRequiredSlot",
  "Image-driven mode must define at least one required image asset slot.",
  "text_to_image mode must not require input asset slots.",
  "multi_image_fusion requires one image asset slot with minCount at least 2.",
  "video_extend requires a required source_video asset slot accepting video.",
  "first_last_frame_video requires first_frame and last_frame image slots.",
  "action_clone_video requires a motion_reference asset slot.",
  "defaultModelKey must be included in allowedModels/options.models.",
  "ModelCapabilityModel.find({ modelKey: { $in: modelKeys }, deletedAt: null })",
  "adminCapabilityInputModalities",
  "adminCapabilityOutputModalities"
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin tool config validation must include ${pattern}.`);
}

for (const pattern of [
  "provider: { type: String, index: true }",
  "priceCents: { type: Number, default: 0 }"
]) {
  assertIncludes(modelSource, pattern, `Model capability schema must include ${pattern}.`);
}

for (const pattern of [
  "protocol: \"QuantumNous/new-api-compatible\"",
  "const priceCents = numericOption(options, \"priceCents\", \"pricePoints\", 0)",
  "provider: providerModel.providerKey",
  "priceCents,",
  "pricePoints: priceCents",
  "status: selectedRoute ? options.status || \"online\" : \"testing\"",
  "publicEnabled: Boolean(selectedRoute)",
  "const providerKey = capability.providerKey || capability.provider"
]) {
  assertIncludes(providerServiceSource, pattern, `Provider service contract must include ${pattern}.`);
}

for (const pattern of [
  "priceCents: item.priceCents ?? item.pricePoints ?? 0",
  "provider: item.provider || item.providerKey",
  "providerKey: item.providerKey || item.provider"
]) {
  assertIncludes(publicRoutesSource, pattern, `Public model capability response must include ${pattern}.`);
}

for (const pattern of [
  "adminRouter.post(\"/gallery-works/:id/feature\"",
  "adminRouter.post(\"/gallery-works/:id/unfeature\"",
  "adminRouter.post(\"/gallery-works/:id/hide\"",
  "adminRouter.post(\"/gallery-works/:id/restore\"",
  "adminRouter.post(\"/case-contents/:id/feature\"",
  "adminRouter.post(\"/case-contents/:id/unfeature\"",
  "adminRouter.post(\"/case-contents/:id/hide\"",
  "adminRouter.post(\"/case-contents/:id/list\"",
  "adminRouter.post(\"/case-contents/:id/disable\"",
  "updateWorkflowCaseGovernance(req, \"disable\")",
  "workflow_case_${action}",
  "adminRouter.patch(\"/:resource/:id\"",
  "adminRouter.post(\"/payment-orders/:id/mark-paid\"",
  "adminRouter.post(\"/payment-orders/:id/close\"",
  "adminRouter.post(\"/payment-orders/:id/mark-failed\"",
  "adminRouter.post(\"/payment/crypto-orders/:id/sync\"",
  "adminRouter.post(\"/payment/telegram-stars-orders/:id/sync\""
]) {
  assertIncludes(adminRoutesSource, pattern, `Dedicated admin action route must remain available: ${pattern}.`);
}
assertIncludes(adminRoutesSource, "adminRouter.patch(\"/wallet-withdrawals/:id\"", "Closed wallet withdrawal patch route must remain available for legacy clients.");
assertIncludes(adminRoutesSource, "throwWalletWithdrawalClosed()", "Wallet withdrawal patch route must be closed to approval, rejection and payout actions.");
assert.ok(!adminRoutesSource.includes("adminUpdateWalletWithdrawal"), "Admin routes must not invoke wallet withdrawal mutation service.");

console.log(JSON.stringify({
  checked: [
    "generic bulk mutation blocks audit, ledger, payment, withdrawal, task and gallery resources",
    "generic create blocks gallery works and system-owned asset, work and commission resources",
    "generic update blocks read-only resources while allowing gallery works display edits",
    "generic create/update/delete/restore routes enforce mutation boundaries",
    "admin sanitizer converts Mongo ObjectId values to stable string ids",
    "provider/model admin contract aligns provider fields, priceCents and mapped upstream model DTOs",
    "tool admin writes validate modes, asset slots, multimodal mode boundaries, homepage tabs and model capabilities",
    "payment order status still requires dedicated action endpoint",
    "dedicated gallery, workflow case, payment and sub-order action routes remain available",
    "wallet withdrawal patch route is preserved only as a closed legacy guard"
  ]
}, null, 2));
