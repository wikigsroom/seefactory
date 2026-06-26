import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac } from "node:crypto";
import { findCryptoToken, parseBridgeApiKeys, signPayload } from "../src/providers/crypto-bridge.provider.js";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");

function readSource(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function readWorkspaceSource(relativePath: string) {
  return readFileSync(resolve(workspaceRoot, relativePath), "utf8");
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

function assertNotIncludes(source: string, pattern: string, message: string) {
  assert.ok(!source.includes(pattern), message);
}

const bridgeProviderSource = readSource("src/providers/crypto-bridge.provider.ts");
const userRoutesSource = readSource("src/routes/user.routes.ts");
const adminRoutesSource = readSource("src/routes/admin.routes.ts");
const modelSource = readSource("src/models/index.ts");
const envSource = readSource("src/config/env.ts");
const walletServiceSource = readSource("src/services/wallet.service.ts");
const paymentServiceSource = readSource("src/services/payment.service.ts");
const paymentProviderTestSource = readSource("src/services/payment-provider-test.service.ts");
const workerSource = readSource("src/workers/crypto-payment.worker.ts");
const appApiSource = readWorkspaceSource("app/src/services/api.js");
const appWalletSource = readWorkspaceSource("app/src/pages/wallet/index.jsx");
const appRoutePickerSource = readWorkspaceSource("app/src/components/CryptoRoutePicker.jsx");
const adminNavigationSource = readWorkspaceSource("admin/src/data/navigation.ts");
const adminResourcePageSource = readWorkspaceSource("admin/src/pages/ResourcePage.tsx");
const adminPaymentPageSource = readWorkspaceSource("admin/src/pages/PaymentAcquiringPage.tsx");
const openApiSource = readWorkspaceSource("docs/api/openapi.yaml");
const paymentSkillBaselineDoc = readWorkspaceSource("docs/2026062090支付模块完整支付skill执行基线.md");
const paymentSkillBoundaryDoc = readWorkspaceSource("docs/2026062095完整支付skill环境密钥边界锁定说明.md");

function walk(relativePath: string, files: string[] = []) {
  const absolute = resolve(workspaceRoot, relativePath);
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const nextRelative = join(relativePath, entry.name);
    if (entry.isDirectory()) {
      if ([".git", "node_modules", "dist", ".swc"].includes(entry.name)) continue;
      walk(nextRelative, files);
    } else if (entry.isFile()) {
      files.push(nextRelative);
    }
  }
  return files;
}

function scanPaymentSecretLeaks() {
  const textExtensions = new Set([
    ".cjs",
    ".css",
    ".env",
    ".example",
    ".html",
    ".js",
    ".json",
    ".jsx",
    ".md",
    ".mjs",
    ".ts",
    ".tsx",
    ".txt",
    ".yaml",
    ".yml"
  ]);
  const forbidden = [
    {
      pattern: /BRIDGE_API_KEYS\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}:[A-Za-z0-9_-]{20,}/,
      label: "real-looking BRIDGE_API_KEYS pair"
    }
  ];
  const hits: string[] = [];
  for (const file of walk(".")) {
    const absolute = resolve(workspaceRoot, file);
    const extension = extname(file).toLowerCase();
    const name = basename(file).toLowerCase();
    if (!textExtensions.has(extension) && !name.includes(".env")) continue;
    if (statSync(absolute).size > 2 * 1024 * 1024) continue;
    const source = readFileSync(absolute, "utf8");
    for (const { pattern, label } of forbidden) {
      if (pattern.test(source)) {
        hits.push(`${relative(workspaceRoot, absolute)}: ${label}`);
      }
    }
  }
  assert.deepEqual(hits, [], "Complete payment skill forbids committing real Bridge credentials.");
}

assert.equal(parseBridgeApiKeys("key1:secret1,key2:secret2").length, 2);
assert.equal(
  signPayload("payload", "secret"),
  createHmac("sha256", "secret").update("payload").digest("hex")
);
assert.equal(findCryptoToken("tron", "USDT").bridgeCurrency, "USDTTRC");
assert.equal(findCryptoToken("base", "USDC").bridgeCurrency, "USDCBASE");
scanPaymentSecretLeaks();

for (const pattern of [
  "C:/dev/sandbox/GPT共享经济/docs/完整支付skill.md",
  "真实 Bridge Key 不得进入仓库",
  "/api/v2/create",
  "/api/v2/order",
  "HMAC-SHA256",
  "X-API-KEY",
  "X-API-SIGN",
  "最多 5 组 key",
  "Bridge 原始状态 `DONE`",
  "`refType + refId + type`",
  "`payoutRef`",
  "`bridgeCurrency` 必须由链和代币矩阵派生"
]) {
  assertIncludes(paymentSkillBaselineDoc, pattern, `Payment skill baseline doc must keep ${pattern}.`);
}

for (const pattern of [
  "C:/dev/sandbox/GPT共享经济/docs/完整支付skill.md",
  "BRIDGE_API_KEYS` 只允许通过后端运行环境变量注入",
  "Admin 不允许在 `payment-providers.configEncrypted`",
  "CRYPTO_BRIDGE_ADMIN_KEY_FORBIDDEN",
  "支付渠道测试中的 Crypto bridge 检查只读取 `env.BRIDGE_API_KEYS`"
]) {
  assertIncludes(paymentSkillBoundaryDoc, pattern, `Payment skill boundary doc must keep ${pattern}.`);
}

assertIncludes(bridgeProviderSource, "pickBridgeKeysForAttempt", "Bridge client must rotate configured API keys.");
assertIncludes(bridgeProviderSource, "Math.min(keys.length, 5)", "Bridge client must try at most five keys per request.");
assertIncludes(bridgeProviderSource, "X-API-KEY", "Bridge client must send X-API-KEY.");
assertIncludes(bridgeProviderSource, "X-API-SIGN", "Bridge client must send X-API-SIGN.");
assertIncludes(bridgeProviderSource, "direction: \"from\"", "Bridge create payload must use direction=from.");
assertIncludes(bridgeProviderSource, "type: \"fixed\"", "Bridge create payload must use fixed type.");
assertIncludes(bridgeProviderSource, "unsupported_crypto_route", "Unsupported chain/token combinations must return the skill-defined error code.");

assertIncludes(envSource, "PAYMENT_PROVIDER: z.string().default(\"crypto_bridge\")", "Default payment provider must be crypto_bridge.");
assertIncludes(envSource, "CRYPTO_PAYMENT_PROVIDER: z.string().default(\"crypto_bridge\")", "Crypto payment provider must be crypto_bridge.");
assertIncludes(envSource, "ALLOW_PRODUCTION_MOCK_RECHARGE: envBoolean(false)", "Production mock recharge must default to disabled.");
assertIncludes(envSource, "BRIDGE_API_BASE_URL: z.string().default(\"https://ff.io\")", "Bridge API base URL must be configurable.");
assertIncludes(envSource, "BRIDGE_API_KEYS: z.string().optional()", "Bridge API keys must be injected from environment.");
assertIncludes(envSource, "CRYPTO_PAYMENT_POLLER_ENABLED: envBoolean(true)", "Crypto payment poller must be enabled by default.");
assertIncludes(envSource, "hasValidBridgeApiKeys", "Production environment must validate bridge API keys.");
assertIncludes(envSource, "CRYPTO_PAYMENT_POLLER_ENABLED must be true in production.", "Production must reject a disabled crypto poller.");

assertIncludes(modelSource, "const walletAccountSchema", "MongoDB models must include wallet accounts.");
assertIncludes(modelSource, "availableBalance", "Wallet accounts must store available balance.");
assertIncludes(modelSource, "frozenBalance", "Wallet accounts must store frozen balance.");
assertIncludes(modelSource, "totalRecharged", "Wallet accounts must store total recharge amount.");
assertIncludes(modelSource, "const walletTransactionSchema", "MongoDB models must include wallet transactions.");
assertIncludes(modelSource, "withdrawal_freeze", "Wallet transactions must include withdrawal_freeze.");
assertIncludes(modelSource, "withdrawal_paid", "Wallet transactions must include withdrawal_paid.");
assertIncludes(modelSource, "withdrawal_unfreeze", "Wallet transactions must include withdrawal_unfreeze.");
assertIncludes(modelSource, "{ refType: 1, refId: 1, type: 1 }", "Wallet transactions must enforce idempotency by refType/refId/type.");
assertIncludes(modelSource, "const walletWithdrawalAddressSchema", "MongoDB models must include withdrawal addresses.");
assertIncludes(modelSource, "const walletWithdrawalSchema", "MongoDB models must include wallet withdrawals.");
assertIncludes(modelSource, "enum: [\"pending\", \"approved\", \"rejected\", \"paid\", \"cancelled\"]", "Withdrawal status machine must include all skill states.");
assertIncludes(modelSource, "freezeTxId", "Withdrawals must keep freeze transaction reference.");
assertIncludes(modelSource, "paidTxId", "Withdrawals must keep paid transaction reference.");
assertIncludes(modelSource, "unfreezeTxId", "Withdrawals must keep unfreeze transaction reference.");
assertIncludes(modelSource, "payoutRef", "Withdrawals must store payout reference.");
assertIncludes(modelSource, "const cryptoAcquiringSettingSchema", "MongoDB models must include crypto acquiring settings.");
assertIncludes(modelSource, "bridgeCurrency", "Acquiring settings must store bridge currency.");
assertIncludes(modelSource, "receiveAddress", "Acquiring settings must store receiving address.");
assertIncludes(modelSource, "const cryptoPaymentSchema", "MongoDB models must include crypto payments.");
assertIncludes(modelSource, "bridgeOrderId", "Crypto payments must store bridge order id.");
assertIncludes(modelSource, "bridgeToken", "Crypto payments must store bridge token.");
assertIncludes(modelSource, "bridgeDepositAddress", "Crypto payments must store deposit address.");
assertIncludes(modelSource, "walletTransactionId", "Crypto wallet payments must store wallet transaction id.");

assertIncludes(userRoutesSource, "请选择支付链", "Crypto order APIs must require an explicit payment chain.");
assertIncludes(userRoutesSource, "请选择支付代币", "Crypto order APIs must require an explicit payment token.");
assertNotIncludes(userRoutesSource, "|| \"tron\"", "Wallet crypto order API must not silently default to TRON.");
assertNotIncludes(userRoutesSource, ".default(\"TRON\")", "Payment crypto order API must not silently default to TRON.");
assertNotIncludes(userRoutesSource, ".default(\"USDT\")", "Payment crypto order API must not silently default to USDT.");
assertIncludes(userRoutesSource, 'userRouter.get("/wallet/recharge-options"', "User APIs must expose wallet recharge options.");
assertIncludes(userRoutesSource, 'userRouter.post("/wallet/recharge/crypto/order"', "User APIs must create crypto wallet recharge orders.");
assertIncludes(userRoutesSource, 'userRouter.get("/wallet/recharge/crypto/orders/:id"', "User APIs must fetch crypto wallet order status.");
assertIncludes(userRoutesSource, 'userRouter.get("/wallet/withdrawal-address"', "User APIs must fetch withdrawal address.");
assertIncludes(userRoutesSource, 'userRouter.put("/wallet/withdrawal-address"', "User APIs must keep a closed withdrawal-address write route for legacy clients.");
assertIncludes(userRoutesSource, 'userRouter.get("/wallet/withdrawals"', "User APIs must list withdrawals.");
assertIncludes(userRoutesSource, 'userRouter.post("/wallet/withdrawals"', "User APIs must keep a closed withdrawal creation route for legacy clients.");
assertIncludes(userRoutesSource, 'userRouter.post("/wallet/withdrawals/:id/cancel"', "User APIs must keep a closed withdrawal cancellation route for legacy clients.");
assertIncludes(userRoutesSource, "throwWalletWithdrawalClosed()", "User withdrawal write routes must return the closed-withdrawal guard.");
assertNotIncludes(userRoutesSource, "await saveWithdrawalAddress({", "User routes must not save withdrawal addresses after withdrawals are closed.");
assertNotIncludes(userRoutesSource, "await createWalletWithdrawal({", "User routes must not create withdrawals after withdrawals are closed.");
assertNotIncludes(userRoutesSource, "await cancelWalletWithdrawal({", "User routes must not cancel withdrawals after withdrawals are closed.");

for (const pattern of [
  "/wallet/recharge-options:",
  "/wallet/recharge/crypto/order:",
  "/wallet/recharge/crypto/orders/{id}:",
  "/wallet/withdrawal-address:",
  "/wallet/withdrawals:",
  "/wallet/withdrawals/{id}/cancel:",
  "/admin/payment/acquiring-setting:",
  "/admin/payment/acquiring-settings:",
  "/admin/payment/crypto-orders:",
  "/admin/payment/crypto-orders/{id}/sync:",
  "/admin/wallet-withdrawals:",
  "/admin/wallet-withdrawals/{id}:"
]) {
  assertIncludes(openApiSource, pattern, `OpenAPI must document payment skill route ${pattern}`);
}

assertIncludes(adminRoutesSource, "findCryptoToken(normalizeCryptoAcquiringChain", "Admin acquiring must canonicalize chain/token through the bridge currency matrix.");
assertNotIncludes(adminRoutesSource, "bridgeCurrency: z.string().trim().min(1)", "Admin acquiring input must not require a manually supplied bridge currency.");
assertIncludes(adminRoutesSource, "bridgeCurrency: canonical.bridgeCurrency", "Admin acquiring must derive bridge currency from the canonical chain/token matrix.");
assertIncludes(adminRoutesSource, "payCurrency: canonical.bridgeCurrency", "Admin acquiring must derive pay currency from the canonical chain/token matrix.");
assertIncludes(adminRoutesSource, "bridge_receive_address_missing", "Active acquiring settings must require a platform receiving address.");
assertIncludes(adminRoutesSource, "reconcileSingleActiveCryptoAcquiringSetting", "Admin acquiring must reconcile to one active configuration.");
assertIncludes(adminRoutesSource, "assertCryptoBridgeProviderConfigPolicy", "Admin payment provider writes must reject crypto bridge secrets.");
assertIncludes(adminRoutesSource, "CRYPTO_BRIDGE_ADMIN_KEY_FORBIDDEN", "Admin payment provider writes must use a dedicated crypto bridge secret error code.");
assertIncludes(adminRoutesSource, "BRIDGE_API_KEYS 注入", "Admin payment provider writes must direct operators to environment-injected bridge keys.");
assertIncludes(adminRoutesSource, 'adminRouter.get("/payment/acquiring-setting"', "Admin APIs must expose the active acquiring setting.");
assertIncludes(adminRoutesSource, 'adminRouter.put("/payment/acquiring-setting"', "Admin APIs must save the active acquiring setting.");
assertIncludes(adminRoutesSource, 'adminRouter.get("/payment/acquiring-settings"', "Admin APIs must list acquiring settings.");
assertIncludes(adminRoutesSource, 'adminRouter.post("/payment/acquiring-settings"', "Admin APIs must create acquiring settings.");
assertIncludes(adminRoutesSource, 'adminRouter.patch("/payment/acquiring-settings/:id"', "Admin APIs must update acquiring settings.");
assertIncludes(adminRoutesSource, 'adminRouter.get("/crypto-payments"', "Admin APIs must list crypto payments.");
assertIncludes(adminRoutesSource, 'adminRouter.post("/crypto-payments/:id/sync"', "Admin APIs must manually sync crypto payments.");
assertIncludes(adminRoutesSource, 'adminRouter.get("/wallet-withdrawals"', "Admin APIs must list wallet withdrawals.");
assertIncludes(adminRoutesSource, 'adminRouter.patch("/wallet-withdrawals/:id"', "Admin APIs must keep a closed withdrawal review route for legacy clients.");
assertIncludes(adminRoutesSource, "throwWalletWithdrawalClosed()", "Admin withdrawal review route must return the closed-withdrawal guard.");
assertNotIncludes(adminRoutesSource, "adminUpdateWalletWithdrawal", "Admin routes must not invoke withdrawal approval, rejection or payout logic.");
assertNotIncludes(adminRoutesSource, "payoutRef.trim()", "Closed withdrawal route must not trim or persist payout references.");

assertIncludes(walletServiceSource, "session.withTransaction", "Legacy crypto wallet settlement must use Mongo transactions.");
assertIncludes(walletServiceSource, "refType: \"crypto_payment\"", "Legacy crypto wallet records must remain linkable by historical transaction reference.");
assertIncludes(walletServiceSource, "existingTx", "Legacy crypto wallet settlement must preserve existing historical wallet transaction links.");
assertIncludes(walletServiceSource, "payment.status === \"paid\"", "Legacy crypto wallet settlement must be idempotent after prior payment sync.");
assertIncludes(walletServiceSource, "walletCreditDisabled: true", "Crypto DONE status for legacy wallet orders must not create new wallet credits.");
assertNotIncludes(walletServiceSource, "balanceAfter: moneyNumber(afterAvailable)", "Closed wallet crypto settlement must not create new recharge wallet transactions.");
assertIncludes(walletServiceSource, "export function throwWalletRechargeClosed(): never", "Wallet recharge service must expose an explicit closed-wallet recharge guard.");
assertIncludes(walletServiceSource, "export function throwWalletWithdrawalClosed(): never", "Wallet withdrawal service must expose an explicit closed-withdrawal guard.");
assertIncludes(walletServiceSource, "WALLET_WITHDRAWAL_CLOSED", "Closed withdrawal guard must use a stable error code.");
assertIncludes(walletServiceSource, "WALLET_RECHARGE_DISABLED", "Closed wallet recharge guard must use a stable error code.");
assertNotIncludes(walletServiceSource, "WalletWithdrawalModel.create", "Closed withdrawal service must not create new withdrawal rows.");
assertNotIncludes(walletServiceSource, "createWalletTransaction", "Closed withdrawal service must not retain active freeze/paid/unfreeze transaction writers.");
assertNotIncludes(walletServiceSource, "unfreezeWithdrawal", "Closed withdrawal service must not retain active unfreeze transitions.");
assertNotIncludes(walletServiceSource, "withdrawal_payout_ref_required", "Closed withdrawal service must not retain payout operation validation.");
assertNotIncludes(walletServiceSource, "createBridgeOrder", "Closed wallet recharge service must not create bridge payment orders.");
for (const pattern of [
  "const zh = {",
  "const en = {",
  "const ru = {",
  "rechargeTitle:",
  "rechargeUnavailable:",
  "createOrder:",
  "payChain:",
  "payToken:",
  "depositAddress:",
  "copyAddress:",
  "orderPending:",
  "orderProcessing:",
  "orderPaid:",
  "orderExpired:",
  "withdrawalTitle:",
  "withdrawalAddress:",
  "saveWithdrawalAddress:",
  "submitWithdrawal:",
  "insufficientBalance:",
  "payoutRefRequired:"
]) {
  assertIncludes(walletServiceSource, pattern, `Wallet payment messages must keep skill-defined i18n key ${pattern}`);
}
assertIncludes(workerSource, "pollPendingCryptoPayments()", "Crypto poller must process wallet recharge orders.");
assertIncludes(workerSource, 'env.PAYMENT_PROVIDER !== "crypto_bridge"', "Crypto poller must not start when PAYMENT_PROVIDER is not crypto_bridge.");
assertIncludes(workerSource, 'env.CRYPTO_PAYMENT_PROVIDER !== "crypto_bridge"', "Crypto poller must not start when CRYPTO_PAYMENT_PROVIDER is not crypto_bridge.");

assertIncludes(paymentServiceSource, "allowedProvidersForRuntime", "Payment provider selection must be centralized by client runtime.");
assertIncludes(paymentServiceSource, "export function allowedProvidersForRuntime", "Payment provider runtime rules must be reusable outside payment order creation.");
assertIncludes(paymentServiceSource, "PAYMENT_DEV_RUNTIME_FORBIDDEN", "Production must reject the dev payment runtime.");
assertIncludes(paymentServiceSource, "PAYMENT_MOCK_FORBIDDEN", "Production must reject mock payment providers.");
assertIncludes(paymentServiceSource, "CLIENT_RUNTIME_UNSUPPORTED", "Unknown client runtimes must be rejected instead of silently falling back.");
assertIncludes(userRoutesSource, "allowedProvidersForRuntime(runtime)", "Payment provider discovery must reuse the same runtime gate as payment order creation.");
assertIncludes(userRoutesSource, "req.header(\"x-client-runtime\")", "Payment provider discovery must accept the client runtime request header.");
assertNotIncludes(userRoutesSource, "PAYMENT_RUNTIME_PROVIDER[runtime] || []", "Payment provider discovery must not silently return an empty list for unsupported runtimes.");
assertIncludes(paymentServiceSource, "syncPendingCryptoPaymentOrders(limit = 50)", "Payment service must expose point/generation crypto order polling.");
assertIncludes(workerSource, "syncPendingCryptoPaymentOrders()", "Crypto poller must process point/generation payment orders.");
assertIncludes(paymentServiceSource, "markPaymentOrderPaid", "Payment orders must use a single paid settlement path.");
assertIncludes(paymentServiceSource, "idempotencyKey: `${creditType}:${order._id.toString()}`", "Point settlement must be idempotent.");
assertIncludes(paymentServiceSource, "applyCryptoPaymentCredit", "Manual crypto sync must route legacy wallet crypto orders through the closed-wallet handler.");
assertIncludes(walletServiceSource, "walletCreditDisabled: true", "Legacy wallet crypto orders must not create new wallet balance after withdrawals are closed.");
assertIncludes(walletServiceSource, "fixed_point_economy_20260625", "Legacy wallet crypto orders must keep an explicit closed-wallet audit marker.");
assertNotIncludes(walletServiceSource, "totalRecharged: moneyNumber(payment.amount)", "Closed wallet crypto settlement must not increase withdrawable wallet totals.");
assertIncludes(paymentProviderTestSource, 'readString({}, [], env.BRIDGE_API_KEYS)', "Crypto bridge payment provider testing must read Bridge keys from environment only.");
assertIncludes(paymentProviderTestSource, 'readString({}, [], env.BRIDGE_API_BASE_URL, "default")', "Crypto bridge payment provider testing must read Bridge base URL from environment only.");
assertNotIncludes(paymentProviderTestSource, 'readString(config, ["bridgeApiKeys"]', "Crypto bridge payment provider testing must not accept Admin-stored bridge keys.");

assertIncludes(appApiSource, "fetchWalletRechargeOptions", "User app API layer must fetch wallet recharge options.");
assertIncludes(appApiSource, "createWalletCryptoOrder", "User app API layer must create crypto wallet orders.");
assertIncludes(appApiSource, "fetchWalletCryptoOrder", "User app API layer must refresh crypto wallet orders.");
assertIncludes(appApiSource, "fetchWithdrawalAddress", "User app API layer must fetch withdrawal address.");
assertNotIncludes(appApiSource, "saveWithdrawalAddress", "User app API layer must not expose withdrawal address writes after withdrawals are closed.");
assertNotIncludes(appApiSource, "createWalletWithdrawal", "User app API layer must not expose withdrawal creation after withdrawals are closed.");
assertNotIncludes(appApiSource, "cancelWalletWithdrawal", "User app API layer must not expose withdrawal cancellation after withdrawals are closed.");
assertIncludes(appWalletSource, "fetchWalletAccount", "Wallet page must keep historical wallet overview readable.");
assertIncludes(appWalletSource, "fetchWalletWithdrawals", "Wallet page must keep historical withdrawal records readable.");
assertIncludes(appWalletSource, "wallet-balance-grid", "Wallet page must display historical wallet balances.");
assertIncludes(appWalletSource, "disabled", "Wallet page must show recharge and withdrawal as disabled.");
assertNotIncludes(appWalletSource, "<CryptoRoutePicker", "Wallet page must not expose wallet recharge chain/token pickers after withdrawals are closed.");
assertNotIncludes(appWalletSource, "createWalletWithdrawal(", "Wallet page must not submit new withdrawals after withdrawals are closed.");
assertIncludes(appRoutePickerSource, "Picker", "Crypto route picker must use native miniapp-friendly selector controls.");

assertIncludes(adminNavigationSource, 'path: "/payment/acquiring-setting"', "Admin navigation must expose payment acquiring settings.");
assertNotIncludes(adminNavigationSource, 'path: "/wallet-withdrawals"', "Admin navigation must hide wallet withdrawal review because withdrawals are closed.");
assertIncludes(adminNavigationSource, '"wallet-withdrawals": "历史提现记录"', "Admin resource titles must keep historical wallet withdrawal records.");
assertIncludes(adminPaymentPageSource, "/payment/acquiring-setting", "Admin payment page must call the acquiring setting endpoint.");
assertIncludes(adminPaymentPageSource, "bridgeCurrency", "Admin payment page must display derived bridge currency.");
assertIncludes(adminPaymentPageSource, 'readOnly aria-readonly="true"', "Admin payment page must keep bridge currency read-only.");
assertNotIncludes(adminPaymentPageSource, "bridgeCurrency: form.bridgeCurrency", "Admin payment page must not submit manually supplied bridge currency.");
assertNotIncludes(adminPaymentPageSource, "bridgeCurrency: event.target.value", "Admin payment page must not allow manually editing bridge currency.");
assertIncludes(adminPaymentPageSource, "receiveAddress", "Admin payment page must edit receiving address.");
assertIncludes(adminResourcePageSource, "EconomyRulesPanel", "Admin resource page must show fixed economy rules.");
assertIncludes(adminResourcePageSource, "stripFixedPointRateFromConfig", "Admin resource page must strip fixed pointRate from editable configs.");
assertNotIncludes(adminResourcePageSource, 'updateWalletWithdrawal(row, "approved")', "Admin resource page must not support withdrawal approval.");
assertNotIncludes(adminResourcePageSource, 'updateWalletWithdrawal(row, "rejected")', "Admin resource page must not support withdrawal rejection.");
assertNotIncludes(adminResourcePageSource, 'setWithdrawalAction({ row, status: "paid" })', "Admin resource page must not support marking withdrawals paid.");

console.log(JSON.stringify({
  checked: [
    "bridge HMAC signing",
    "payment skill baseline documentation",
    "payment skill env-only boundary documentation",
    "payment secret leak scan",
    "multi bridge key parsing",
    "bridge key rotation with at most five attempts",
    "supported chain/token bridge currency mapping",
    "production crypto bridge environment constraints",
    "MongoDB wallet/payment model contract",
    "complete user payment routes and closed withdrawal route guards",
    "OpenAPI payment and withdrawal route documentation",
    "complete admin acquiring/payment routes and read-only withdrawal history",
    "explicit crypto order chain/token inputs",
    "admin acquiring canonicalization",
    "derived-only admin bridge currency",
    "single active acquiring reconciliation",
    "admin payment provider bridge secret rejection",
    "legacy wallet crypto payments do not create new wallet credits",
    "closed withdrawal write flows and historical withdrawal model retention",
    "crypto bridge provider-gated poller",
    "payment message i18n key completeness",
    "crypto poller wallet and point payment coverage",
    "manual crypto sync respects historical wallet read-only mode",
    "env-only crypto bridge provider testing",
    "production dev runtime rejection",
    "production mock provider rejection",
    "unknown runtime rejection",
    "user miniapp historical wallet read-only UI",
    "admin payment acquiring and withdrawal history read-only UI"
  ]
}, null, 2));
