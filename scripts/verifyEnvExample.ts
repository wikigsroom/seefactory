import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");

function readSource(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function schemaEnvKeys(source: string) {
  const match = source.match(/const schema = z\.object\(\{\r?\n([\s\S]*?)\r?\n\}\);/);
  assert.ok(match, "env.ts must expose runtime variables through const schema = z.object({...}).");
  return Array.from(match[1].matchAll(/^\s{2}([A-Z0-9_]+):/gm)).map((item) => item[1]);
}

function exampleEnvEntries(source: string) {
  return source
    .split(/\r?\n/)
    .map((line, index) => ({ line: line.trim(), lineNumber: index + 1 }))
    .filter(({ line }) => line && !line.startsWith("#"))
    .map(({ line, lineNumber }) => {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      assert.ok(match, `.env.example line ${lineNumber} must be KEY=value.`);
      return { key: match[1], value: match[2], lineNumber };
    });
}

function duplicateKeys(keys: string[]) {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
  return Array.from(counts.entries()).filter(([, count]) => count > 1).map(([key]) => key);
}

function assertNoRealBridgeKey(value: string) {
  assert.ok(
    !/[A-Za-z0-9_-]{20,}:[A-Za-z0-9_-]{20,}/.test(value),
    "BRIDGE_API_KEYS in .env.example must remain a placeholder, never a real-looking apiKey:apiSecret pair."
  );
  assert.ok(
    value.includes("<API_KEY>") && value.includes("<API_SECRET>"),
    "BRIDGE_API_KEYS in .env.example must document the <API_KEY>:<API_SECRET> placeholder format."
  );
}

const envSource = readSource("src/config/env.ts");
const exampleSource = readSource(".env.example");
const schemaKeys = schemaEnvKeys(envSource);
const entries = exampleEnvEntries(exampleSource);
const exampleKeys = entries.map((entry) => entry.key);

assert.deepEqual(duplicateKeys(schemaKeys), [], "env.ts schema must not define duplicate environment keys.");
assert.deepEqual(duplicateKeys(exampleKeys), [], ".env.example must not define duplicate environment keys.");

const missing = schemaKeys.filter((key) => !exampleKeys.includes(key));
const extra = exampleKeys.filter((key) => !schemaKeys.includes(key));
assert.deepEqual(missing, [], ".env.example must include every key declared in src/config/env.ts.");
assert.deepEqual(extra, [], ".env.example must not include keys that are absent from src/config/env.ts.");

const exampleMap = new Map(entries.map((entry) => [entry.key, entry.value]));

for (const requiredKey of [
  "NODE_ENV",
  "PUBLIC_H5_APP_URL",
  "MONGODB_URI",
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "TELEGRAM_BOT_TOKEN",
  "WECHAT_MINIAPP_APP_ID",
  "ALIPAY_APP_PRIVATE_KEY",
  "ALIPAY_PUBLIC_KEY",
  "DOUYIN_MINIAPP_APP_ID",
  "QQ_MINIAPP_APP_ID",
  "GOOGLE_CLIENT_ID",
  "X_CLIENT_ID",
  "NEWAPI_KEYS",
  "PAYMENT_PROVIDER",
  "CRYPTO_PAYMENT_PROVIDER",
  "BRIDGE_API_BASE_URL",
  "BRIDGE_API_KEYS",
  "CRYPTO_PAYMENT_POLLER_ENABLED",
  "CNY_USD_RATE",
  "ALIYUN_OSS_BUCKET",
  "ALIYUN_OSS_ACCESS_KEY_ID",
  "ALIYUN_OSS_ACCESS_KEY_SECRET"
]) {
  assert.ok(exampleMap.has(requiredKey), `.env.example must document ${requiredKey}.`);
}

assert.equal(exampleMap.get("PAYMENT_PROVIDER"), "crypto_bridge", "PAYMENT_PROVIDER example must default to crypto_bridge.");
assert.equal(exampleMap.get("CRYPTO_PAYMENT_PROVIDER"), "crypto_bridge", "CRYPTO_PAYMENT_PROVIDER example must default to crypto_bridge.");
assert.equal(exampleMap.get("ALLOW_PRODUCTION_MOCK_RECHARGE"), "false", "Production mock recharge must be disabled in .env.example.");
assert.equal(exampleMap.get("CRYPTO_PAYMENT_POLLER_ENABLED"), "true", "Crypto payment poller must be enabled in .env.example.");
assert.equal(exampleMap.get("BRIDGE_API_BASE_URL"), "https://ff.io", "Bridge base URL example must match the required provider.");
assert.equal(exampleMap.get("CNY_USD_RATE"), "7", "CNY_USD_RATE example must keep the 1 USD = 7 CNY reference rate.");
assertNoRealBridgeKey(exampleMap.get("BRIDGE_API_KEYS") || "");

for (const forbiddenKey of [
  "OSS_PROVIDER",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "S3_BUCKET",
  "TENCENT_COS_SECRET_ID",
  "WECHAT_PAY_MCH_ID",
  "WECHAT_PAY_API_V3_KEY",
  "WECHAT_PAY_PRIVATE_KEY",
  "DOUYIN_PAY_MCH_ID",
  "QQ_PAY_MCH_ID",
  "NOWPAYMENTS_API_KEY"
]) {
  assert.ok(!exampleMap.has(forbiddenKey), `.env.example must not document unsupported or removed key ${forbiddenKey}.`);
}

console.log(JSON.stringify({
  checked: [
    `${schemaKeys.length} env.ts schema keys`,
    `${exampleKeys.length} .env.example keys`,
    "no duplicate environment keys",
    "no missing or extra example keys",
    "multi-platform login variables",
    "NewAPI worker variables",
    "crypto bridge payment variables",
    "Aliyun OSS only variables",
    "no real-looking Bridge credentials",
    "no unsupported payment or storage provider variables"
  ]
}, null, 2));
