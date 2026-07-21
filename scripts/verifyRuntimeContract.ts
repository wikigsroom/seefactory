import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app.js";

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

const appSource = readSource("src/app.ts");
const requestContextSource = readSource("src/middleware/requestContext.ts");
const auditServiceSource = readSource("src/services/audit.service.ts");
const modelsSource = readSource("src/models/index.ts");
const userRoutesSource = readSource("src/routes/user.routes.ts");
const seedServiceSource = readSource("src/services/seed.service.ts");
const generationToolCatalogSource = readSource("src/config/generationToolCatalog.ts");

assertIncludes(appSource, "app.use(requestContext);", "Request context must run before routes.");
assertIncludes(appSource, "app.use(helmet());", "Helmet must be enabled.");
assertIncludes(appSource, "app.use(cors({ origin: true, credentials: false }));", "CORS must allow any origin without credentials.");
assertIncludes(appSource, "express.json({ limit: \"5mb\" })", "JSON body limit must be explicit.");
assertIncludes(appSource, "app.use(env.API_PREFIX, rateLimit", "API prefix must be rate-limited.");
assertIncludes(appSource, "app.get(\"/health\"", "Root health endpoint must be registered.");
for (const pattern of [
  "morgan.token(\"request-id\"",
  "morgan.token(\"auth-user-id\"",
  "morgan.token(\"client-runtime\"",
  "morgan.token(\"client-version\"",
  "morgan.token(\"admin-client-version\"",
  "requestId=:request-id",
  "runtime=:client-runtime",
  "clientVersion=:client-version",
  "adminVersion=:admin-client-version",
  "app.use(morgan(requestLogFormat));"
]) {
  assertIncludes(appSource, pattern, `App request logging contract must include ${pattern}.`);
}

for (const pattern of [
  "normalizeHeader",
  "req.header(\"x-client-runtime\")",
  "req.header(\"x-client-version\")",
  "req.header(\"x-admin-client-version\")",
  "res.locals.clientRuntime",
  "res.locals.clientVersion",
  "res.locals.adminClientVersion"
]) {
  assertIncludes(requestContextSource, pattern, `Request context must capture client metadata: ${pattern}.`);
}

for (const pattern of [
  "clientRuntime: req.res?.locals.clientRuntime",
  "clientVersion: req.res?.locals.clientVersion",
  "adminClientVersion: req.res?.locals.adminClientVersion"
]) {
  assertIncludes(auditServiceSource, pattern, `Audit log writes must include client metadata: ${pattern}.`);
}

for (const pattern of [
  "clientRuntime: { type: String }",
  "clientVersion: { type: String }",
  "adminClientVersion: { type: String }"
]) {
  assertIncludes(modelsSource, pattern, `AuditLog model must include client metadata field: ${pattern}.`);
}

for (const pattern of [
  "home.videoMuted",
  "home.videoLoop",
  "home.mainCardOpacity"
]) {
  assertIncludes(seedServiceSource, pattern, `Initial AppConfig seed must include ${pattern}.`);
  assertIncludes(userRoutesSource, pattern, `/app/config response must include ${pattern}.`);
}

for (const pattern of [
  '["home.videoUrl", "/home-bg.mp4"]',
  '["home.posterUrl", "/home-bg-poster.jpg"]'
]) {
  assertIncludes(seedServiceSource, pattern, `Initial AppConfig seed must point to reachable dashboard home asset: ${pattern}.`);
}
const requiredBrandLogoUrl = "https://sf-oss.sidcloud.cn/branding/seefactory/home/2026/07/lAJalmQyrdKWH7PXSK.png";
assertIncludes(seedServiceSource, requiredBrandLogoUrl, "Initial AppConfig seed must use the approved sidcloud.cn OSS logo URL.");
assertIncludes(userRoutesSource, requiredBrandLogoUrl, "/app/config fallback must use the approved sidcloud.cn OSS logo URL.");
assert.ok(!seedServiceSource.includes("cdn.seefactory.ai/config/home"), "Initial AppConfig seed must not point home media to unresolved cdn.seefactory.ai URLs.");

for (const pattern of [
  "legal.operatorName",
  "legal.contactEmail",
  "legal.contactAddress",
  "legal.jurisdiction"
]) {
  assertIncludes(seedServiceSource, pattern, `Initial AppConfig seed must include ${pattern}.`);
  assertIncludes(userRoutesSource, pattern, `/app/config response must include ${pattern}.`);
}

for (const pattern of [
  "function toPublicToolCategoryPayload",
  "function toPublicToolPayload",
  "ok(res, list.map(toPublicToolCategoryPayload))",
  "const modelContext = await buildPublicModelLogoContext(list)",
  "ok(res, list.map((tool) => toPublicToolPayload(tool, modelContext)))",
  "const modelContext = await buildPublicModelLogoContext([tool])",
  "ok(res, toPublicToolPayload(tool, modelContext))",
  "await ToolModel.findOne({ toolKey: req.params.toolKey, enabled: true, deletedAt: null }).lean()"
]) {
  assertIncludes(userRoutesSource, pattern, `Public tool APIs must use typed public payloads: ${pattern}.`);
}
assertIncludes(userRoutesSource, "homeRecommended: Boolean(tool.homeRecommended)", "Public tool APIs must use explicit homeRecommended without legacy featured fallback.");
assertNotIncludes(userRoutesSource, "homeRecommended: tool.homeRecommended ?? tool.featured", "Public tool APIs must not infer homeRecommended from featured.");
assertIncludes(generationToolCatalogSource, "homeRecommended: Boolean(item.homeRecommended)", "Generation tool catalog sync must read explicit homeRecommended.");
assertNotIncludes(generationToolCatalogSource, "homeRecommended: Boolean(item.featured)", "Generation tool catalog sync must not infer homeRecommended from featured.");
assertNotIncludes(generationToolCatalogSource, "...(item.featured ? [\"recommended\"] : [])", "Generation tool catalog sync must not infer recommended tab from featured.");

for (const pattern of [
  "function toPublicPromptCasePayload",
  "paged(res, list.map(toPublicPromptCasePayload), page, pageSize, total)",
  "ok(res, toPublicPromptCasePayload(promptCase))",
  "await PromptCaseModel.findOneAndUpdate(",
  "{ _id: req.params.id, public: true, deletedAt: null }",
  "await PromptCaseModel.findOne({ _id: req.params.id, public: true, deletedAt: null }).lean()"
]) {
  assertIncludes(userRoutesSource, pattern, `Public prompt case APIs must use typed public payloads: ${pattern}.`);
}

for (const pattern of [
  "function toPublicAssetPayload",
  "function toPublicGenerationTaskPayload",
  "function toPublicGenerationTaskSubmitPayload",
  "created(res, toPublicAssetPayload(asset))",
  "ok(res, toPublicAssetPayload(asset))",
  "created(res, toPublicGenerationTaskSubmitPayload(result))",
  "ok(res, toPublicGenerationTaskPayload(task))",
  "inputAssetIds: stringifyObjectIds(task.inputAssetIds)",
  "resultAssetIds: stringifyObjectIds(task.resultAssetIds)",
  "work: toPublicWorkPayload(result.work)"
]) {
  assertIncludes(userRoutesSource, pattern, `Public asset and generation APIs must use typed public payloads: ${pattern}.`);
}
for (const pattern of [
  "created(res, asset);",
  "ok(res, asset);",
  "created(res, result);",
  "ok(res, task);"
]) {
  assertNotIncludes(userRoutesSource, pattern, `Public asset and generation APIs must not leak raw documents: ${pattern}.`);
}

for (const pattern of [
  "function toPublicPaymentProviderPayload",
  "ok(res, list.map(toPublicPaymentProviderPayload))",
  "clientRuntimeScope: provider.clientRuntimeScope || []",
  "healthStatus: provider.healthStatus || \"unknown\"",
  ".select(\"-configEncrypted\")"
]) {
  assertIncludes(userRoutesSource, pattern, `Public payment provider API must use typed public payloads: ${pattern}.`);
}
for (const pattern of [
  "ok(res, list);"
]) {
  assertNotIncludes(userRoutesSource, pattern, `Public payment provider API must not leak raw provider configs: ${pattern}.`);
}

for (const pattern of [
  "function toPublicPaymentOrderPayload",
  "function toPublicCryptoPaymentPayload",
  "function toPublicTelegramStarsPaymentPayload",
  "function toPublicPlatformPaymentPayload",
  "created(res, toPublicPaymentOrderPayload(order))",
  "order: toPublicPaymentOrderPayload(order)",
  "ok(res, toPublicPaymentOrderPayload(order))",
  "created(res, toPublicCryptoPaymentPayload(payment))",
  "ok(res, toPublicCryptoPaymentPayload(latestPayment))",
  "created(res, toPublicCryptoPaymentPayload(crypto))",
  "ok(res, toPublicCryptoPaymentPayload(order))",
  "created(res, toPublicTelegramStarsPaymentPayload(stars))",
  "ok(res, toPublicTelegramStarsPaymentPayload(order))",
  "created(res, toPublicPlatformPaymentPayload(platformPayment))"
]) {
  assertIncludes(userRoutesSource, pattern, `Public payment order APIs must use typed public payloads: ${pattern}.`);
}
for (const pattern of [
  "created(res, order);",
  "ok(res, order);",
  "created(res, await createCryptoOrder({",
  "created(res, await createTelegramStarsOrder({",
  "created(res, await createPlatformPaymentOrder({"
]) {
  assertNotIncludes(userRoutesSource, pattern, `Public payment order APIs must not leak raw documents: ${pattern}.`);
}

for (const pattern of [
  "function toPublicWorkPayload",
  "function toPublicGalleryWorkPayload",
  "favorited: Boolean(options.favorited)",
  "favoriteWorkIdSet(req.auth!.objectId",
  "toPublicWorkPayload(work, { favorited:",
  "toPublicGalleryWorkPayload(work, { favorited:",
  "downloadEnabled: work.downloadEnabled !== false",
  "galleryStatus: work.galleryStatus || \"private\"",
  "nickname: work.userId?.nickname || DEFAULT_AUTHOR_NAME",
  "avatarUrl: work.userId?.avatarUrl || \"\""
]) {
  assertIncludes(userRoutesSource, pattern, `Public work and gallery APIs must use typed public payloads: ${pattern}.`);
}
for (const pattern of [
  "...work.toJSON()",
  "userId: undefined"
]) {
  assertNotIncludes(userRoutesSource, pattern, `Public work and gallery APIs must not leak raw work documents: ${pattern}.`);
}

const healthIndex = appSource.indexOf("app.get(\"/health\"");
const notFoundIndex = appSource.indexOf("app.use(notFound)");
assert.ok(healthIndex > -1 && notFoundIndex > healthIndex, "Health endpoint must be registered before notFound middleware.");

const server = createServer(createApp());

await new Promise<void>((resolveListen, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => resolveListen());
});

try {
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const origin = "https://admin.seefactory.example";

  const healthResponse = await fetch(`${baseUrl}/health`, {
    headers: {
      Origin: origin,
      "x-request-id": "runtime-contract-trace",
      "x-client-runtime": "h5-google",
      "x-client-version": "0.1.0",
      "x-admin-client-version": "0.1.0"
    }
  });
  assert.equal(healthResponse.status, 200, "GET /health must return 200.");
  assert.equal(healthResponse.headers.get("x-request-id"), "runtime-contract-trace", "Request context must echo caller supplied x-request-id.");
  assert.equal(healthResponse.headers.get("access-control-allow-origin"), origin, "CORS must echo arbitrary origins.");
  assert.notEqual(healthResponse.headers.get("access-control-allow-credentials"), "true", "CORS credentials must remain disabled.");
  assert.ok(healthResponse.headers.get("x-content-type-options"), "Helmet security headers must be present.");
  const healthBody = await healthResponse.json() as any;
  assert.equal(healthBody.success, true, "Health response must use the success envelope.");
  assert.equal(healthBody.data?.status, "ok", "Health response must report ok status.");
  assert.equal(healthBody.requestId, "runtime-contract-trace", "Health response body must include caller supplied requestId.");

  const preflightResponse = await fetch(`${baseUrl}/api/v1/tools`, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET"
    }
  });
  assert.ok([200, 204].includes(preflightResponse.status), "CORS preflight must be accepted.");
  assert.equal(preflightResponse.headers.get("access-control-allow-origin"), origin, "Preflight must echo arbitrary origins.");

  const missingResponse = await fetch(`${baseUrl}/missing-runtime-contract`, {
    headers: { Origin: origin }
  });
  assert.equal(missingResponse.status, 404, "Unknown routes must return 404.");
  assert.equal(missingResponse.headers.get("access-control-allow-origin"), origin, "404 responses must still include CORS headers.");
  const missingBody = await missingResponse.json() as any;
  assert.equal(missingBody.success, false, "404 response must use the error envelope.");
  assert.equal(missingBody.code, "NOT_FOUND", "404 response must expose NOT_FOUND code.");
  assert.ok(typeof missingBody.requestId === "string" && missingBody.requestId.length > 0, "404 response must include requestId.");
} finally {
  await new Promise<void>((resolveClose, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolveClose();
    });
  });
}

console.log(JSON.stringify({
  checked: [
    "request context before routes",
    "request context client metadata capture",
    "helmet enabled",
    "CORS any-origin without credentials",
    "explicit JSON body limit",
    "request log requestId, user and client metadata tokens",
    "audit log client metadata fields",
    "home video visual AppConfig fields",
    "legal operator AppConfig fields",
    "public tool payload fields",
    "public prompt case payload fields",
    "public asset and generation payload fields",
    "public payment provider payload fields",
    "public payment order payload fields",
    "public work and gallery payload fields",
    "API prefix rate limit",
    "health route before notFound",
    "runtime x-request-id echo",
    "runtime GET /health success envelope",
    "runtime CORS preflight",
    "runtime 404 error envelope"
  ]
}, null, 2));
