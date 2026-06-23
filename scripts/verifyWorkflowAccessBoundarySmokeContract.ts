import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const smokeSource = readFileSync(resolve(backendRoot, "scripts/smokeWorkflowAccessBoundaries.ts"), "utf8");
const packageSource = readFileSync(resolve(backendRoot, "package.json"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  if (!source.includes(pattern)) throw new Error(message);
}

for (const pattern of [
  "WORKFLOW_ACCESS_SMOKE_API_BASE",
  "WORKFLOW_ACCESS_SMOKE_KEEP_RECORDS",
  "workflow-access-smoke",
  "loginByProvider",
  "importSeed",
  "/workflow-cases?pageSize=50",
  "licenseMode === \"open_free\"",
  "licenseMode === \"closed_paid\"",
  "assertWorkflowGraphVisible",
  "assertWorkflowGraphHidden",
  "assertNoSensitiveManifest",
  "providerConfig",
  "apiKey",
  "data:image/",
  "`/workflow-cases/${openCase.id}/export`",
  "`/workflow-cases/${openCase.id}/clone`",
  "`/workflows/${clonedWorkflow.id}/export`",
  "\"/workflows/import\"",
  "closed workflow case export must be rejected.",
  "closed workflow case clone must be rejected.",
  "WorkflowModel.updateMany",
  "WorkflowManifestModel.updateMany",
  "AuthSessionModel.updateMany",
  "AuthIdentityModel.updateMany",
  "UserModel.updateOne"
]) {
  assertIncludes(smokeSource, pattern, `Workflow access boundary smoke must include ${pattern}.`);
}

for (const pattern of [
  "\"smoke:workflow-access-boundaries\"",
  "\"verify:workflow-access-boundary-smoke\""
]) {
  assertIncludes(packageSource, pattern, `package.json must register ${pattern}.`);
}

console.log("Workflow access boundary smoke contract verified.");
