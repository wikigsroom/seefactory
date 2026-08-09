import assert from "node:assert/strict";
import { rm } from "node:fs/promises";

process.env.NODE_ENV = "development";
process.env.PUBLIC_API_BASE_URL = "https://seefactory-api.sidcloud.cn/api/v1";
delete process.env.ALIYUN_OSS_BUCKET;
delete process.env.ALIYUN_OSS_ACCESS_KEY_ID;
delete process.env.ALIYUN_OSS_ACCESS_KEY_SECRET;

const [{ createApp }, storage] = await Promise.all([
  import("../src/app.js"),
  import("../src/providers/storage.provider.js")
]);

const imageBytes = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const policy = storage.createUploadPolicy({
  userId: "local-upload-recovery",
  contentType: "image",
  filename: "recovery.png",
  mimeType: "image/png",
  size: imageBytes.length,
  clientRuntime: "wechat-miniapp"
});

assert.equal(policy.provider, "local");
assert.equal(policy.configured, true);
assert.equal(policy.uploadMode, "signed-post");
assert.equal(policy.uploadUrl, "https://seefactory-api.sidcloud.cn/api/v1/assets/local-upload");
assert.equal(new URL(policy.publicUrl).origin, "https://seefactory-api.sidcloud.cn");
const uploadHeaders = policy.headers as Record<string, string>;
const uploadToken = uploadHeaders["x-upload-token"];
assert.ok(uploadToken);
assert.equal(policy.fields["x-upload-token"], uploadToken);
const grant = storage.verifyLocalUploadToken(uploadToken);
assert.equal(grant.ossKey, policy.ossKey);
assert.equal(grant.mimeType, "image/png");
assert.equal(grant.declaredSize, imageBytes.length);

const server = createApp().listen(0, "127.0.0.1");
await new Promise<void>((resolve, reject) => {
  server.once("listening", resolve);
  server.once("error", reject);
});

try {
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const localBase = `http://127.0.0.1:${address.port}/api/v1`;
  const form = new FormData();
  for (const [key, value] of Object.entries(policy.fields)) form.append(key, String(value));
  form.append("file", new Blob([imageBytes], { type: "image/png" }), "recovery.png");

  const upload = await fetch(`${localBase}/assets/local-upload`, {
    method: "POST",
    body: form
  });
  assert.equal(upload.status, 200, await upload.text());

  const publicPath = new URL(policy.publicUrl).pathname.replace(/^\/api\/v1/, "");
  const download = await fetch(`${localBase}${publicPath}`);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("accept-ranges"), "bytes");
  assert.equal(download.headers.get("access-control-allow-origin"), "*");
  assert.equal(download.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), imageBytes);

  const partialDownload = await fetch(`${localBase}${publicPath}`, {
    headers: { range: "bytes=0-0" }
  });
  assert.equal(partialDownload.status, 206);
  assert.equal(partialDownload.headers.get("content-range"), `bytes 0-0/${imageBytes.length}`);
  assert.equal(Number(partialDownload.headers.get("content-length")), 1);
  assert.deepEqual(Buffer.from(await partialDownload.arrayBuffer()), imageBytes.subarray(0, 1));

  const rejected = await fetch(`${localBase}/assets/local-upload`, {
    method: "POST",
    headers: { "x-upload-token": `${uploadToken}x` }
  });
  assert.equal(rejected.status, 401);

  const stored = await storage.getLocalStoredObject(policy.ossKey);
  assert.ok(stored);
  await rm(stored.filePath, { force: true });
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

console.log(JSON.stringify({
  checked: [
    "local recovery upload policy",
    "short-lived signed upload token",
    "legacy miniapp signed form token fallback",
    "multipart upload through the public API route",
    "cross-origin download through the API file route",
    "single-byte HTTP range download",
    "tampered upload token rejection"
  ],
  generationSubmitted: false
}, null, 2));
