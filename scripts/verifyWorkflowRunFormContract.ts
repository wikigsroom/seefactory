import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const userRoutesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");

function assertIncludes(pattern: string, message: string) {
  if (!userRoutesSource.includes(pattern)) {
    throw new Error(message);
  }
}

for (const pattern of [
  "function sanitizeWorkflowRunInputByRunForm",
  "workflowRunFormFields(runForm)",
  "workflowRunFieldOptions(field)",
  "isWorkflowRunUploadField(field)",
  "workflowRunUploadMinCount(field)",
  "workflowRunUploadMaxCount(field)",
  "Types.ObjectId.isValid(id)",
  "assignWorkflowRunValue(input, field, value)",
  "if (key !== \"prompt\") assignWorkflowRunValue(params, field, value)",
  "WORKFLOW_RUN_FIELD_REQUIRED",
  "WORKFLOW_RUN_FIELD_INVALID"
]) {
  assertIncludes(pattern, `Workflow runForm sanitization contract must include ${pattern}.`);
}

const trialRoute = userRoutesSource.slice(
  userRoutesSource.indexOf("userRouter.post(\"/workflow-cases/:id/trial-run\""),
  userRoutesSource.indexOf("userRouter.post(\"/workflow-cases/:id/run\"")
);
const runRoute = userRoutesSource.slice(
  userRoutesSource.indexOf("userRouter.post(\"/workflow-cases/:id/run\""),
  userRoutesSource.indexOf("userRouter.get(\"/workflow-purchases\"")
);

for (const [label, source] of [["trial run", trialRoute], ["formal run", runRoute]] as const) {
  if (!source.includes("const runInput = sanitizeWorkflowRunInputByRunForm(body, version.runForm);")) {
    throw new Error(`${label} must sanitize payload by published runForm before execution.`);
  }
  if (!source.includes("input: runInput")) {
    throw new Error(`${label} must pass sanitized runInput to startWorkflowCaseRun.`);
  }
}

console.log("Workflow runForm sanitization contract verified.");
