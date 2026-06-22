import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workflowServiceSource = readFileSync(resolve(backendRoot, "src/services/workflow.service.ts"), "utf8");

function assertIncludes(pattern: string, message: string) {
  if (!workflowServiceSource.includes(pattern)) {
    throw new Error(message);
  }
}

for (const pattern of [
  "async function attachWorkflowNodeWorkState",
  "workLockedUntilPurchase",
  "workDownloadEnabled",
  "workIsTrialOutput",
  "workIsIntermediateOutput",
  "workGalleryVisible",
  "workGalleryStatus",
  "lockedUntilPurchase",
  "downloadEnabled",
  "return { run, nodes: await attachWorkflowNodeWorkState",
  "toWorkflowRunNodePayload"
]) {
  assertIncludes(pattern, `Workflow run node work-state contract must include ${pattern}.`);
}

console.log("Workflow node work-state contract verified.");
