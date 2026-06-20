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

const modelSource = readBackend("src/models/index.ts");
const adminRoutesSource = readBackend("src/routes/admin.routes.ts");
const resourcePageSource = readWorkspace("admin/src/pages/ResourcePage.tsx");
const openApiSource = readWorkspace("docs/api/openapi.yaml");

assertIncludes(
  modelSource,
  "partialFilterExpression: { status: \"active\", deletedAt: null }",
  "Agent relations must enforce one non-deleted active relation per user."
);

for (const pattern of [
  "agentRelationCreateBodySchema",
  "agentRelationPatchBodySchema",
  "agentRelationRebindBodySchema",
  "assertAgentRelationParties",
  "AGENT_RELATION_SELF_BIND_FORBIDDEN",
  "reconcileActiveAgentRelation",
  "agent_relation_create",
  "agent_relation_update",
  "agent_relation_unbind",
  "agent_relation_rebind",
  "adminRouter.post(\"/agent-relations/:id/unbind\"",
  "adminRouter.post(\"/agent-relations/:id/rebind\"",
  "resource === \"agent-relations\"",
  "createAdminAgentRelation(req, req.body || {})",
  "updateAdminAgentRelation(req, relation, req.body || {})",
  "await unbindAdminAgentRelation(req, relation)",
  "relation.deletedAt = new Date()"
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin agent relation contract must include ${pattern}.`);
}

assert.ok(
  adminRoutesSource.indexOf("await reconcileActiveAgentRelation(relation.userId, relation._id, req.auth!.objectId);") <
    adminRoutesSource.indexOf("await writeAudit(req, \"agent_relation_rebind\""),
  "Rebind must reconcile the active relation before writing the final audit entry."
);

for (const pattern of [
  "AgentRelationRebindModal",
  "const unbindAgentRelation",
  "const rebindAgentRelation",
  "/agent-relations/${rowId(row)}/unbind",
  "/agent-relations/${rowId(row)}/rebind",
  "邀请关系已解绑",
  "邀请关系已改绑",
  "改绑邀请关系",
  "保存改绑"
]) {
  assertIncludes(resourcePageSource, pattern, `Admin UI must include agent relation workflow: ${pattern}.`);
}

for (const pattern of [
  "/admin/agent-relations/{id}/unbind:",
  "/admin/agent-relations/{id}/rebind:"
]) {
  assertIncludes(openApiSource, pattern, `OpenAPI must document ${pattern}`);
}

console.log(JSON.stringify({
  checked: [
    "single active agent relation partial index",
    "admin create/update validation schemas",
    "admin self-bind protection",
    "admin active relation reconciliation",
    "admin unbind and rebind routes",
    "generic create/update/delete agent relation boundaries",
    "admin UI unbind and rebind actions",
    "OpenAPI unbind and rebind routes"
  ]
}, null, 2));
