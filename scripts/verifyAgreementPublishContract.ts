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
const userRoutesSource = readBackend("src/routes/user.routes.ts");
const resourcePageSource = readWorkspace("admin/src/pages/ResourcePage.tsx");
const openApiSource = readWorkspace("docs/api/openapi.yaml");

for (const pattern of [
  "const agreementTypeSchema = z.enum([\"user\", \"privacy\", \"creator\", \"agent\"])",
  "async function publishAgreement",
  "AgreementModel.updateMany",
  "status: \"archived\"",
  "status = \"published\"",
  "publishedAt = new Date()",
  "updatedBy = req.auth!.objectId",
  "writeAudit(req, \"publish\", \"agreements\"",
  "adminRouter.get(\"/agreements/:type\"",
  "adminRouter.patch(\"/agreements/:type\"",
  "adminRouter.post(\"/agreements/:type/publish\"",
  "adminRouter.post(\"/agreements/by-id/:id/publish\"",
  "resource === \"agreements\"",
  "createAgreementDraft(req, body.type, body)",
  "updateAgreementDraft(req, agreement, req.body || {})"
]) {
  assertIncludes(adminRoutesSource, pattern, `Agreement publish backend contract must include ${pattern}.`);
}

assert.ok(
  adminRoutesSource.indexOf("adminRouter.post(\"/agreements/:type/publish\"") <
    adminRoutesSource.indexOf("adminRouter.get(\"/:resource\""),
  "Agreement publish route must be registered before generic admin resource routes."
);

for (const pattern of [
  "function toPublicAgreementPayload",
  "id: String(agreement._id || agreement.id)",
  "contentMarkdown: agreement.contentMarkdown",
  "publishedAt: agreement.publishedAt",
  "userRouter.get(\"/agreements/:type\"",
  "AgreementModel.findOne({ type, status: \"published\", deletedAt: null })",
  "ok(res, toPublicAgreementPayload(agreement))"
]) {
  assertIncludes(userRoutesSource, pattern, `Public agreement user API contract must include ${pattern}.`);
}
assert.ok(!userRoutesSource.includes("ok(res, agreement);"), "Public agreement API must not return raw database agreement documents.");

for (const pattern of [
  "value: \"archived\"",
  "/agreements/by-id/${id}/publish",
  "协议已发布",
  "发布中",
  "已归档",
  "草稿",
  "已发布"
]) {
  assertIncludes(resourcePageSource, pattern, `Admin ResourcePage agreement publish UI must include ${pattern}.`);
}

for (const pattern of [
  "/agreements/{type}:",
  "#/components/responses/AgreementResponse",
  "AgreementResponse:",
  "Agreement:",
  "contentMarkdown:",
  "/admin/agreements/{type}:",
  "/admin/agreements/{type}/publish:",
  "/admin/agreements/by-id/{id}/publish:",
  "按类型编辑协议草稿",
  "发布当前类型协议版本",
  "发布指定协议版本"
]) {
  assertIncludes(openApiSource, pattern, `OpenAPI agreement publish contract must include ${pattern}.`);
}

console.log(JSON.stringify({
  checked: [
    "admin agreement type routes",
    "single published agreement per type via archive update",
    "public agreement typed payload",
    "agreement publish audit log",
    "generic agreement create/update status publish reuse",
    "admin agreement publish button and status labels",
    "OpenAPI public and admin agreement routes"
  ]
}, null, 2));
