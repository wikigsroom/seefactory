import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");
const policySource = readFileSync(resolve(backendRoot, "src/services/workflow-policy.service.ts"), "utf8");
const userRoutesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");
const seedSource = readFileSync(resolve(backendRoot, "src/services/seed.service.ts"), "utf8");
const dashboardSource = readFileSync(resolve(workspaceRoot, "dashboard/src/main.tsx"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  if (!source.includes(pattern)) {
    throw new Error(message);
  }
}

for (const pattern of [
  "DEFAULT_WORKFLOW_PUBLISH_POLICY",
  "workflow.priceMinPoints",
  "workflow.priceMaxPoints",
  "workflow.trialLimitMaxPerUser",
  "workflow.commissionRate",
  "workflow.publishMaxPerDay",
  "workflow.publishMaxTotal",
  "workflow.publishLimitPolicyRef",
  "export async function getWorkflowPublishPolicy"
]) {
  assertIncludes(policySource, pattern, `Workflow publish policy service must include ${pattern}.`);
}

for (const pattern of [
  "workflow.priceMinPoints",
  "workflow.priceMaxPoints",
  "workflow.trialLimitMaxPerUser",
  "workflow.commissionRate",
  "workflow.publishMaxPerDay",
  "workflow.publishMaxTotal",
  "workflow.publishLimitPolicyRef"
]) {
  assertIncludes(seedSource, pattern, `Workflow publish policy seed must include ${pattern}.`);
}

for (const pattern of [
  "const workflowPolicy = await getWorkflowPublishPolicy()",
  "workflowPolicy",
  "WORKFLOW_PRICE_OUT_OF_RANGE",
  "WORKFLOW_TRIAL_LIMIT_TOO_HIGH",
  "WORKFLOW_NODE_LIMIT_EXCEEDED",
  "WORKFLOW_MODEL_NODE_LIMIT_EXCEEDED",
  "WORKFLOW_PUBLISH_DAILY_LIMIT_EXCEEDED",
  "WORKFLOW_PUBLISH_TOTAL_LIMIT_EXCEEDED",
  "policy.publishMaxPerDay",
  "policy.publishMaxTotal",
  "workflowModelNodeCount",
  "commissionRate: policy.commissionRate",
  "publishLimitPolicyRef: policy.publishLimitPolicyRef"
]) {
  assertIncludes(userRoutesSource, pattern, `Workflow publish route must enforce ${pattern}.`);
}

for (const pattern of [
  "type WorkflowPublishPolicy",
  "workflowPolicy?: WorkflowPublishPolicy",
  "workflowPolicy={appConfig?.workflowPolicy",
  "priceMinPoints",
  "priceMaxPoints",
  "trialLimitMaxPerUser",
  "publishMaxPerDay",
  "publishMaxTotal"
]) {
  assertIncludes(dashboardSource, pattern, `Dashboard workflow publisher must consume policy field ${pattern}.`);
}

console.log("Workflow publish policy contract verified.");
