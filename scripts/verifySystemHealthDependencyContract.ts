import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");

function readBackend(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function readWorkspace(relativePath: string) {
  return readFileSync(resolve(workspaceRoot, relativePath), "utf8");
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

const adminRoutesSource = readBackend("src/routes/admin.routes.ts");
const storageProviderSource = readBackend("src/providers/storage.provider.ts");
const settingsPageSource = readWorkspace("admin/src/pages/SettingsPage.tsx");

for (const pattern of [
  "getOssRuntimeStatus",
  "provider: \"aliyun-oss\"",
  "publicBaseUrlOrigin",
  "uploadEndpointOrigin",
  "accessKeySecret",
  "仅允许阿里云 OSS"
]) {
  assertIncludes(storageProviderSource, pattern, `OSS runtime status must include ${pattern}.`);
}

for (const pattern of [
  "paymentRuntimeRequirements",
  "wechat-miniapp",
  "alipay-miniapp",
  "douyin-miniapp",
  "qq-miniapp",
  "telegram-tma",
  "h5-google",
  "h5-x",
  "buildPaymentCoverage",
  "testPaymentProviderConfig(provider, { dryRun: true })",
  "testNewApiProviderConfig(provider, { dryRun: true })",
  "getOssRuntimeStatus()",
  "CryptoAcquiringSettingModel.find({ bridgeProvider: \"crypto_bridge\", enabled: true, active: true",
  "receiveAddressConfigured: Boolean(route.receiveAddress)",
  "CRYPTO_PAYMENT_POLLER_ENABLED",
  "dependencies:",
  "cryptoPayments:",
  "activeRouteCount",
  "pollIntervalMs"
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin health dependency contract must include ${pattern}.`);
}

assert.ok(
  !adminRoutesSource.includes("requestPreview: result.requestPreview"),
  "Admin health must not expose provider request previews."
);

for (const pattern of [
  "生产依赖",
  "OSS 存储",
  "NewAPI 渠道",
  "支付端覆盖",
  "Crypto 收单",
  "支付运行端",
  "Crypto bridge",
  "receiveAddressConfigured",
  "toneFromStatus"
]) {
  assertIncludes(settingsPageSource, pattern, `Admin settings page must render ${pattern}.`);
}

console.log(JSON.stringify({
  checked: [
    "OSS runtime status without secret values",
    "admin system health dependency matrix",
    "payment runtime coverage for all target clients",
    "dry-run payment and NewAPI provider checks",
    "crypto bridge active route and poller health",
    "admin settings dependency cards"
  ]
}, null, 2));
