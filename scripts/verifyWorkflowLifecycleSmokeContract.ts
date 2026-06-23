import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const smokeSource = readFileSync(resolve(backendRoot, "scripts/smokeWorkflowLifecycle.ts"), "utf8");
const packageSource = readFileSync(resolve(backendRoot, "package.json"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  if (!source.includes(pattern)) throw new Error(message);
}

for (const pattern of [
  "WORKFLOW_LIFECYCLE_SMOKE_API_BASE",
  "WORKFLOW_LIFECYCLE_SMOKE_KEEP_RECORDS",
  "workflow-lifecycle-smoke",
  "createClosedWorkflowCase",
  "licenseMode: \"closed_paid\"",
  "pricePoints: 7",
  "`/workflow-cases/${caseId}/purchase`",
  "`/workflow-cases/${caseId}/hide`",
  "`/workflow-cases/${caseId}/delete`",
  "`/workflow-cases/${caseId}/purchase-status`",
  "`/workflow-purchases?pageSize=30`",
  "Hidden workflow must reject new purchases.",
  "Author-deleted workflow must reject new purchases.",
  "Purchased workflow must remain runnable after author hide.",
  "Purchased workflow must remain runnable after author delete.",
  "Purchased template library must retain graphless runnable entitlement after author hide.",
  "Purchased template library must include creator and purchased version display fields.",
  "Purchased template library must include latest workflow run display fields.",
  "hiddenPurchase.creator?.nickname",
  "hiddenPurchase.versionLabel",
  "afterRunPurchase?.lastRunAt",
  "afterRunPurchase.lastRunStatus",
  "Governance disabled workflow must retain purchase and creator income records.",
  "Disabled purchased workflow must reject formal run.",
  "CaseContentModel.updateOne",
  "WorkflowVersionModel.updateOne",
  "releaseFrozenCredits",
  "GenerationTaskModel.updateMany",
  "WorkflowRunNodeModel.updateMany",
  "WorkflowPurchaseModel.updateMany",
  "WorkflowCreatorIncomeModel.updateMany"
]) {
  assertIncludes(smokeSource, pattern, `Workflow lifecycle smoke must include ${pattern}.`);
}

for (const pattern of [
  "\"smoke:workflow-lifecycle\"",
  "\"verify:workflow-lifecycle-smoke\""
]) {
  assertIncludes(packageSource, pattern, `package.json must register ${pattern}.`);
}

console.log("Workflow lifecycle smoke contract verified.");
