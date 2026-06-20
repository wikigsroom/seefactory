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
const agentServiceSource = readBackend("src/services/agent.service.ts");
const agentWorkerSource = readBackend("src/workers/agent-commission.worker.ts");
const serverSource = readBackend("src/server.ts");
const adminRoutesSource = readBackend("src/routes/admin.routes.ts");
const resourcePageSource = readWorkspace("admin/src/pages/ResourcePage.tsx");
const openApiSource = readWorkspace("docs/api/openapi.yaml");

for (const pattern of [
  "settledAt",
  "index({ status: 1, settleAt: 1, deletedAt: 1 })"
]) {
  assertIncludes(modelSource, pattern, `Agent commission model must include ${pattern}.`);
}

for (const pattern of [
  "const COMMISSION_SETTLE_DAYS = 7",
  "settleAt: settleDate(input.paidAt)",
  "export async function settleDueAgentCommissions",
  "status: \"pending\"",
  "settleAt: { $lte: now }",
  "status: \"settled\"",
  "settledAt: now",
  "modifiedCount",
  "settledIds"
]) {
  assertIncludes(agentServiceSource, pattern, `Agent commission service must include ${pattern}.`);
}

assertIncludes(agentWorkerSource, "startAgentCommissionSettlementWorker", "Backend must expose agent commission settlement worker.");
assertIncludes(agentWorkerSource, "setInterval(run, AGENT_COMMISSION_SETTLEMENT_INTERVAL_MS)", "Settlement worker must run repeatedly.");
assertIncludes(agentWorkerSource, "settleDueAgentCommissions()", "Settlement worker must call the idempotent settlement service.");
assertIncludes(serverSource, "startAgentCommissionSettlementWorker", "Server startup must start the agent commission settlement worker.");

for (const pattern of [
  "agentCommissionSettleBodySchema",
  "adminRouter.post(\"/commission-records/settle-due\"",
  "settleDueAgentCommissions({ limit: body.limit })",
  "agent_commission_settle_due",
  "writeAudit(req, \"agent_commission_settle_due\""
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin commission settlement route must include ${pattern}.`);
}

for (const pattern of [
  "/commission-records/settle-due",
  "到期佣金已结算",
  "结算到期",
  "结算中"
]) {
  assertIncludes(resourcePageSource, pattern, `Admin UI must expose commission settlement action: ${pattern}.`);
}

assertIncludes(openApiSource, "/admin/commission-records/settle-due:", "OpenAPI must document commission settlement route.");

for (const forbidden of [
  "agent-withdrawals",
  "agent-withdrawal",
  "agent_payout"
]) {
  assert.ok(!resourcePageSource.includes(forbidden), `Admin UI must not introduce agent withdrawal entry: ${forbidden}.`);
  assert.ok(!adminRoutesSource.includes(forbidden), `Admin routes must not introduce agent withdrawal endpoint: ${forbidden}.`);
}

console.log(JSON.stringify({
  checked: [
    "agent commission settledAt field",
    "agent commission due settlement index",
    "7-day settleAt creation",
    "idempotent due commission settlement service",
    "automatic settlement worker",
    "server worker startup",
    "admin settle-due action route and audit",
    "admin commission page settlement button",
    "OpenAPI commission settlement route",
    "no agent withdrawal endpoint or UI entry"
  ]
}, null, 2));
