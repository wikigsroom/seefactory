import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const smokeSource = readFileSync(resolve(backendRoot, "scripts/smokeWorkflowCommerce.ts"), "utf8");
const packageSource = readFileSync(resolve(backendRoot, "package.json"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  if (!source.includes(pattern)) throw new Error(message);
}

for (const pattern of [
  "WORKFLOW_SMOKE_API_BASE",
  "WORKFLOW_SMOKE_KEEP_RECORDS",
  "loginByProvider",
  "workflow-smoke",
  "adjustCredits",
  "/workflow-cases?pageSize=20",
  "/trial-run",
  "/purchase",
  "/purchase-status",
  "/run",
  "resolution: \"480P\"",
  "Closed workflow detail must not expose graph.",
  "Trial workflow outputs were not unlocked after purchase.",
  "Workflow creator income was not frozen after purchase.",
  "cleanupSmokeData",
  "releaseFrozenCredits",
  "GenerationTaskModel.updateMany",
  "WorkflowRunNodeModel.updateMany",
  "WorkModel.updateMany",
  "WorkflowPurchaseModel.updateOne"
]) {
  assertIncludes(smokeSource, pattern, `Workflow commerce smoke script must include ${pattern}.`);
}

for (const pattern of [
  "\"smoke:workflow-commerce\"",
  "\"verify:workflow-commerce-smoke\""
]) {
  assertIncludes(packageSource, pattern, `package.json must register ${pattern}.`);
}

console.log("Workflow commerce smoke contract verified.");
