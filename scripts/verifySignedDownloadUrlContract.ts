import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");

function readSource(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

function assertNotIncludes(source: string, pattern: string, message: string) {
  assert.ok(!source.includes(pattern), message);
}

process.env.NODE_ENV = "development";
process.env.ALIYUN_OSS_REGION = "oss-cn-hangzhou";
process.env.ALIYUN_OSS_BUCKET = "seefactory-download-contract";
process.env.ALIYUN_OSS_ACCESS_KEY_ID = "downloadContractAccessKeyId";
process.env.ALIYUN_OSS_ACCESS_KEY_SECRET = "downloadContractAccessKeySecret";
process.env.ALIYUN_OSS_SECURITY_TOKEN = "downloadContractStsToken";
process.env.ALIYUN_OSS_PUBLIC_BASE_URL = "https://cdn.seefactory-download.example/assets";
process.env.ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS = "300";

const storage = await import("../src/providers/storage.provider.js");
const ossKey = "generations/task-download-contract/0.png";
const publicUrl = storage.ossPublicUrl(ossKey);

const byKey = storage.resolveDownloadUrl({ url: publicUrl, ossKey, expiresIn: 120 });
assert.equal(byKey.provider, "aliyun-oss");
assert.equal(byKey.permanent, false);
assert.equal(byKey.signed, true);
assert.equal(byKey.configured, true);
assert.equal(byKey.expiresIn, 120);
assert.equal(byKey.source, "signed-oss-key");
assert.ok(byKey.expiresAt, "Signed download response must expose expiresAt.");

const signedUrl = new URL(byKey.url || "");
assert.equal(signedUrl.hostname, "cdn.seefactory-download.example");
assert.equal(signedUrl.pathname, `/assets/${ossKey}`);
assert.equal(signedUrl.searchParams.get("OSSAccessKeyId"), "downloadContractAccessKeyId");
assert.ok(Number(signedUrl.searchParams.get("Expires")) > Math.floor(Date.now() / 1000));
assert.ok((signedUrl.searchParams.get("Signature") || "").length > 0);
assert.equal(signedUrl.searchParams.get("security-token"), "downloadContractStsToken");

const byKnownPublicUrl = storage.resolveDownloadUrl(publicUrl);
assert.equal(byKnownPublicUrl.signed, true);
assert.equal(byKnownPublicUrl.permanent, false);
assert.equal(byKnownPublicUrl.expiresIn, 300);

const storageSource = readSource("src/providers/storage.provider.ts");
for (const pattern of [
  "function signDownloadUrl",
  "OSSAccessKeyId",
  "Expires",
  "Signature",
  "security-token",
  "source: \"signed-oss-key\"",
  "ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS"
]) {
  assertIncludes(storageSource, pattern, `Storage provider must keep signed download contract: ${pattern}`);
}

const userRoutesSource = readSource("src/routes/user.routes.ts");
for (const pattern of [
  "userRouter.get(\"/works/:id/download-url\", requireAuth",
  "AssetModel.findOne({",
  "resultAssetIds",
  "select(\"url ossKey\")",
  "resolveDownloadUrl({",
  "ossKey: resultAsset?.ossKey"
]) {
  assertIncludes(userRoutesSource, pattern, `Work download route must resolve download URL from result asset OSS key: ${pattern}`);
}
assertNotIncludes(
  userRoutesSource,
  "userRouter.get(\"/works/:id/download-url\", optionalAuth",
  "Work download URL route must require login; public browsing must not imply public download."
);

const openApiSource = readFileSync(resolve(backendRoot, "..", "docs/api/openapi.yaml"), "utf8");
for (const pattern of [
  "DownloadUrlResponse:",
  "signed-oss-key",
  "expiresAt:",
  "短期签名 URL"
]) {
  assertIncludes(openApiSource, pattern, `OpenAPI must document signed download response: ${pattern}`);
}
const downloadPathBlock = openApiSource.match(/  \/works\/\{id\}\/download-url:\n[\s\S]*?\n  \/works\/\{id\}\/publish-gallery:/)?.[0] || "";
assertIncludes(
  downloadPathBlock,
  "#/components/schemas/DownloadUrlResponse",
  "/works/{id}/download-url must use DownloadUrlResponse, not only a generic DataResponse."
);
assertNotIncludes(
  downloadPathBlock,
  "security: []",
  "/works/{id}/download-url must inherit bearerAuth and must not be documented as public."
);

console.log(JSON.stringify({
  checked: [
    "configured OSS signed GET download URL",
    "signed download URL uses the configured public allowlist domain",
    "download URL query signature parameters",
    "STS security-token propagation",
    "default download URL TTL",
    "known public URL to OSS key derivation",
    "work download route resultAssetIds lookup",
    "work download route passes asset ossKey",
    "work download route requires authenticated user",
    "OpenAPI signed download response schema"
  ]
}, null, 2));
