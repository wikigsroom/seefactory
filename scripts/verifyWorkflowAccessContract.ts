import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const routesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");

function assertIncludes(pattern: string, message: string) {
  if (!routesSource.includes(pattern)) {
    throw new Error(message);
  }
}

for (const pattern of [
  "function workflowCaseAccessState",
  "canRun",
  "runBlockedReason",
  "hasReplacementModel",
  "purchaseId",
  "workflowVisibilityOf",
  "publiclyListed",
  "purchaseRecord = caseContent.workflowVersionId",
  "access.runBlockedReason",
  "toWorkflowPurchasePayload(purchase",
  "case: caseContent ? toCaseContentPayload(caseContent, { version, purchase }) : undefined"
]) {
  assertIncludes(pattern, `Workflow access contract must include ${pattern}.`);
}

for (const pattern of [
  "runnable: access.runnable",
  "disabled: access.disabled",
  "disabledReason: access.disabledReason",
  "replacementAvailable: access.replacementAvailable",
  "trialRemaining: Math.max(0",
  "userRouter.get(\"/workflow-purchases\"",
  "userRouter.get(\"/workflow-cases/:id/purchase-status\""
]) {
  assertIncludes(pattern, `Workflow purchase status payload must include ${pattern}.`);
}

console.log("Workflow access contract verified.");
