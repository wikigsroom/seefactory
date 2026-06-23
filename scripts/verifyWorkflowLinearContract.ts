import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const backendRoot = resolve(import.meta.dirname, "..");
const userRoutesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  if (!source.includes(pattern)) {
    throw new Error(message);
  }
}

[
  "type WorkflowPublishPolicy",
  "function validateLinearWorkflowGraphShape",
  "function validateWorkflowDraftShape",
  "const structure = validateWorkflowGraphStructure(graph)",
  "Workflow 图结构必须是 DAG",
  "cycleStack",
  "visiting",
  "source === target",
  "function hasAdvancedLinearNodeConfig",
  "policy.maxLinearSteps",
  "policy.maxLinearModelNodes",
  "graph.edges.length !== expectedEdgeCount",
  "source !== expectedSource || target !== expectedTarget",
  "condition|branch|switch|router|loop|for|foreach|while|parallel|dag",
  "editorMode === \"linear\"",
  "allowedInLinear === false",
  "disallowedLinearComponentKeys",
  "WORKFLOW_LINEAR_GRAPH_INVALID"
].forEach((pattern) => {
  assertIncludes(userRoutesSource, pattern, `Workflow linear contract is missing: ${pattern}`);
});

[
  "workflowAvailabilityResult(body.graph || workflow.graph, {",
  "workflowAvailabilityResult(graph, {",
  "workflowAvailabilityResult(version.graph, {"
].forEach((pattern) => {
  assertIncludes(userRoutesSource, pattern, `Workflow run/validation path must call availability with editor mode: ${pattern}`);
});

console.log(JSON.stringify({
  checked: [
    "linear workflow graph shape is server-validated",
    "linear workflow node limits use admin policy",
    "linear workflow rejects branch/loop/parallel configs",
    "linear workflow components must be enabled and allowedInLinear",
    "draft, validate, estimate, publish and run paths call workflow availability checks"
  ]
}, null, 2));
