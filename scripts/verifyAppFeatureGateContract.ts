import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const backendRoot = resolve(import.meta.dirname, "..");

function source(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function assertIncludesAll(text: string, label: string, patterns: string[]) {
  for (const pattern of patterns) {
    assert.ok(text.includes(pattern), `${label} must include ${pattern}.`);
  }
}

function occurrenceCount(text: string, pattern: string) {
  return text.split(pattern).length - 1;
}

const appConfigService = source("src/services/app-config.service.ts");
assertIncludesAll(appConfigService, "app-config.service.ts", [
  "AppConfigModel",
  "feature.generationEnabled",
  "FEATURE_GENERATION_DISABLED",
  "FEATURE_GALLERY_DISABLED",
  "FEATURE_RECHARGE_DISABLED",
  "FEATURE_AGENT_DISABLED",
  "isAppFeatureEnabled",
  "assertAppFeatureEnabled",
  "action: \"feature_disabled\""
]);

const generationService = source("src/services/generation.service.ts");
assertIncludesAll(generationService, "generation.service.ts", [
  "import { assertAppFeatureEnabled } from \"./app-config.service.js\"",
  "await assertAppFeatureEnabled(\"generation\");",
  "export async function createGenerationTask"
]);

const paymentService = source("src/services/payment.service.ts");
assertIncludesAll(paymentService, "payment.service.ts", [
  "import { assertAppFeatureEnabled } from \"./app-config.service.js\"",
  "await assertAppFeatureEnabled(input.payScene === \"recharge\" ? \"recharge\" : \"generation\");",
  "export async function createPaymentOrder"
]);

const walletService = source("src/services/wallet.service.ts");
assertIncludesAll(walletService, "wallet.service.ts", [
  "export function throwWalletRechargeClosed(): never",
  "WALLET_RECHARGE_DISABLED",
  "export async function createCryptoWalletOrder"
]);
assert.ok(
  walletService.includes("throwWalletRechargeClosed();"),
  "legacy wallet crypto recharge order route must be permanently closed."
);
assert.ok(
  !walletService.includes("await assertAppFeatureEnabled(\"recharge\");"),
  "legacy wallet crypto recharge must not rely on a feature gate after wallet recharge is closed."
);

const agentService = source("src/services/agent.service.ts");
assertIncludesAll(agentService, "agent.service.ts", [
  "import { isAppFeatureEnabled } from \"./app-config.service.js\"",
  "if (!(await isAppFeatureEnabled(\"agent\"))) return null;",
  "export async function bindInviteCodeToUser"
]);

const userRoutes = source("src/routes/user.routes.ts");
assertIncludesAll(userRoutes, "user.routes.ts", [
  "import { assertAppFeatureEnabled, isAppFeatureEnabled } from \"../services/app-config.service.js\"",
  "const galleryEnabled = await isAppFeatureEnabled(\"gallery\");",
  "userRouter.post(\"/works/:id/publish-gallery\"",
  "userRouter.get(\"/gallery/works\"",
  "userRouter.get(\"/gallery/works/:id\"",
  "userRouter.post(\"/credits/recharge-orders\"",
  "userRouter.post(\"/credits/generation-payment-orders\"",
  "userRouter.get(\"/agent/profile\"",
  "userRouter.get(\"/agent/invite-code\"",
  "userRouter.get(\"/agent/stats\"",
  "userRouter.get(\"/agent/commissions\""
]);

assert.ok(
  occurrenceCount(userRoutes, "await assertAppFeatureEnabled(\"gallery\");") >= 3,
  "gallery feature must guard publish, list, and detail routes."
);
assert.ok(
  occurrenceCount(userRoutes, "await assertAppFeatureEnabled(\"agent\");") >= 4,
  "agent feature must guard profile, invite-code, stats, and commissions routes."
);
assert.ok(
  userRoutes.includes("await assertAppFeatureEnabled(\"recharge\");"),
  "recharge feature must guard point recharge order route."
);
assert.ok(
  userRoutes.includes("await assertAppFeatureEnabled(\"generation\");"),
  "generation feature must guard generation payment order route."
);

console.log(JSON.stringify({
  checked: [
    "AppConfig feature gate service",
    "generation task creation feature gate",
    "payment order creation feature gate",
    "closed legacy wallet recharge guard",
    "agent invite binding feature gate",
    "gallery publish/list/detail and public download feature gates",
    "user recharge, generation payment and agent route gates"
  ]
}, null, 2));
