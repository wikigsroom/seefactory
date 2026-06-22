import { AppConfigModel } from "../models/index.js";

export type WorkflowPublishPolicy = {
  priceMinPoints: number;
  priceMaxPoints: number;
  trialLimitMaxPerUser: number;
  commissionRate: number;
  maxGraphNodes: number;
  maxGraphModelNodes: number;
  maxLinearSteps: number;
  maxLinearModelNodes: number;
  maxConcurrentRunsPerUser: number;
  runTimeoutMinutes: number;
  nodeRetryMax: number;
  publishMaxPerDay: number;
  publishMaxTotal: number;
  publishLimitPolicyRef: string;
};

export const DEFAULT_WORKFLOW_PUBLISH_POLICY: WorkflowPublishPolicy = {
  priceMinPoints: 7,
  priceMaxPoints: 7000,
  trialLimitMaxPerUser: 20,
  commissionRate: 0.15,
  maxGraphNodes: 20,
  maxGraphModelNodes: 5,
  maxLinearSteps: 8,
  maxLinearModelNodes: 5,
  maxConcurrentRunsPerUser: 5,
  runTimeoutMinutes: 60,
  nodeRetryMax: 1,
  publishMaxPerDay: 0,
  publishMaxTotal: 0,
  publishLimitPolicyRef: "default-workflow-publish-limit"
};

const CONFIG_KEYS = {
  priceMinPoints: "workflow.priceMinPoints",
  priceMaxPoints: "workflow.priceMaxPoints",
  trialLimitMaxPerUser: "workflow.trialLimitMaxPerUser",
  commissionRate: "workflow.commissionRate",
  maxGraphNodes: "workflow.maxGraphNodes",
  maxGraphModelNodes: "workflow.maxGraphModelNodes",
  maxLinearSteps: "workflow.maxLinearSteps",
  maxLinearModelNodes: "workflow.maxLinearModelNodes",
  maxConcurrentRunsPerUser: "workflow.maxConcurrentRunsPerUser",
  runTimeoutMinutes: "workflow.runTimeoutMinutes",
  nodeRetryMax: "workflow.nodeRetryMax",
  publishMaxPerDay: "workflow.publishMaxPerDay",
  publishMaxTotal: "workflow.publishMaxTotal",
  publishLimitPolicyRef: "workflow.publishLimitPolicyRef"
} as const;

function numberFromConfig(value: unknown, fallback: number, options: { min?: number; max?: number; integer?: boolean } = {}) {
  const parsed = Number(value);
  let next = Number.isFinite(parsed) ? parsed : fallback;
  if (options.integer) next = Math.floor(next);
  if (options.min !== undefined) next = Math.max(options.min, next);
  if (options.max !== undefined) next = Math.min(options.max, next);
  return next;
}

export async function getWorkflowPublishPolicy(): Promise<WorkflowPublishPolicy> {
  const rows = await AppConfigModel.find({
    key: { $in: Object.values(CONFIG_KEYS) },
    enabled: true,
    deletedAt: null
  }).lean();
  const configMap = Object.fromEntries(rows.map((row: any) => [row.key, row.value]));
  const priceMinPoints = numberFromConfig(
    configMap[CONFIG_KEYS.priceMinPoints],
    DEFAULT_WORKFLOW_PUBLISH_POLICY.priceMinPoints,
    { min: 0, integer: true }
  );
  const priceMaxPoints = Math.max(
    priceMinPoints,
    numberFromConfig(configMap[CONFIG_KEYS.priceMaxPoints], DEFAULT_WORKFLOW_PUBLISH_POLICY.priceMaxPoints, { min: 0, integer: true })
  );

  return {
    priceMinPoints,
    priceMaxPoints,
    trialLimitMaxPerUser: numberFromConfig(configMap[CONFIG_KEYS.trialLimitMaxPerUser], DEFAULT_WORKFLOW_PUBLISH_POLICY.trialLimitMaxPerUser, { min: 0, integer: true }),
    commissionRate: numberFromConfig(configMap[CONFIG_KEYS.commissionRate], DEFAULT_WORKFLOW_PUBLISH_POLICY.commissionRate, { min: 0, max: 1 }),
    maxGraphNodes: numberFromConfig(configMap[CONFIG_KEYS.maxGraphNodes], DEFAULT_WORKFLOW_PUBLISH_POLICY.maxGraphNodes, { min: 1, integer: true }),
    maxGraphModelNodes: numberFromConfig(configMap[CONFIG_KEYS.maxGraphModelNodes], DEFAULT_WORKFLOW_PUBLISH_POLICY.maxGraphModelNodes, { min: 1, integer: true }),
    maxLinearSteps: numberFromConfig(configMap[CONFIG_KEYS.maxLinearSteps], DEFAULT_WORKFLOW_PUBLISH_POLICY.maxLinearSteps, { min: 1, integer: true }),
    maxLinearModelNodes: numberFromConfig(configMap[CONFIG_KEYS.maxLinearModelNodes], DEFAULT_WORKFLOW_PUBLISH_POLICY.maxLinearModelNodes, { min: 1, integer: true }),
    maxConcurrentRunsPerUser: numberFromConfig(configMap[CONFIG_KEYS.maxConcurrentRunsPerUser], DEFAULT_WORKFLOW_PUBLISH_POLICY.maxConcurrentRunsPerUser, { min: 1, integer: true }),
    runTimeoutMinutes: numberFromConfig(configMap[CONFIG_KEYS.runTimeoutMinutes], DEFAULT_WORKFLOW_PUBLISH_POLICY.runTimeoutMinutes, { min: 1, integer: true }),
    nodeRetryMax: numberFromConfig(configMap[CONFIG_KEYS.nodeRetryMax], DEFAULT_WORKFLOW_PUBLISH_POLICY.nodeRetryMax, { min: 0, integer: true }),
    publishMaxPerDay: numberFromConfig(configMap[CONFIG_KEYS.publishMaxPerDay], DEFAULT_WORKFLOW_PUBLISH_POLICY.publishMaxPerDay, { min: 0, integer: true }),
    publishMaxTotal: numberFromConfig(configMap[CONFIG_KEYS.publishMaxTotal], DEFAULT_WORKFLOW_PUBLISH_POLICY.publishMaxTotal, { min: 0, integer: true }),
    publishLimitPolicyRef: String(configMap[CONFIG_KEYS.publishLimitPolicyRef] || DEFAULT_WORKFLOW_PUBLISH_POLICY.publishLimitPolicyRef).trim()
  };
}
