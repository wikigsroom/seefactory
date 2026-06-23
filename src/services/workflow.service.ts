import { Types } from "mongoose";
import { BUSINESS_LIMITS } from "../config/business.js";
import {
  GenerationTaskModel,
  ModelCapabilityModel,
  WorkModel,
  WorkflowRunModel,
  WorkflowRunNodeModel,
  type User
} from "../models/index.js";
import { ApiError } from "../utils/apiError.js";
import { freezeCredits, releaseFrozenCredits, settleFrozenCredits } from "./credit.service.js";
import { createGenerationTask, quoteGenerationCost } from "./generation.service.js";

type WorkflowGraph = {
  schemaVersion?: string;
  nodes?: any[];
  edges?: any[];
};

type WorkflowCaseRecord = {
  _id: Types.ObjectId;
  workflowVersionId: Types.ObjectId;
  creatorUserId?: Types.ObjectId;
  title?: string;
};

type WorkflowVersionRecord = {
  _id: Types.ObjectId;
  workflowId?: Types.ObjectId;
  userId?: Types.ObjectId;
  graph?: WorkflowGraph;
  replacementPolicy?: Record<string, unknown>;
  replacementAvailable?: boolean;
};

type WorkflowRunInput = {
  input?: Record<string, any>;
  params?: Record<string, any>;
};

type ExecutableWorkflowNode = {
  id: string;
  label: string;
  componentKey: string;
  toolKey: string;
  prompt: string;
  modeKey?: string;
  modelKey?: string;
  params: Record<string, unknown>;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
  isTerminalOutput: boolean;
  requestedModelKey?: string;
  replacementApplied?: boolean;
};

function normalizedWorkflowGraph(graph: any): Required<WorkflowGraph> {
  return graph && typeof graph === "object"
    ? {
        schemaVersion: graph.schemaVersion || "seeFactory.workflow.v1",
        nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
        edges: Array.isArray(graph.edges) ? graph.edges : []
      }
    : { schemaVersion: "seeFactory.workflow.v1", nodes: [], edges: [] };
}

function nodeIdOf(node: any, index: number) {
  return String(node?.id || node?.nodeId || node?.key || `node_${index + 1}`).trim();
}

function nodeConfigOf(node: any) {
  return node?.config && typeof node.config === "object" ? node.config : {};
}

function pathValue(source: Record<string, any>, path: string) {
  return path.split(".").reduce<any>((value, key) => {
    if (value && typeof value === "object" && key in value) return value[key];
    return undefined;
  }, source);
}

function renderTemplate(template: unknown, values: Record<string, any>) {
  const text = String(template || "").trim();
  if (!text) return "";
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, key) => {
    const value = pathValue(values, key);
    return value === undefined || value === null ? "" : String(value);
  }).trim();
}

function objectIdList(value: unknown) {
  return ([] as unknown[])
    .concat(value as any || [])
    .map((item) => String(item || "").trim())
    .filter((item) => Types.ObjectId.isValid(item))
    .map((item) => new Types.ObjectId(item));
}

function objectIdSlotMap(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .map(([slotKey, ids]) => [slotKey, objectIdList(ids)] as const)
    .filter(([, ids]) => ids.length);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function stringList(value: unknown) {
  return ([] as unknown[])
    .concat(value as any || [])
    .map((item) => String(item || "").trim())
    .filter(Boolean);
}

function replacementModelMap(policy: unknown) {
  const source = policy && typeof policy === "object" && !Array.isArray(policy) ? policy as Record<string, any> : {};
  const map = new Map<string, string>();
  const objectMaps = [source.map, source.maps, source.mapping, source.mappings, source.models, source.modelMap, source.replacementMap];
  for (const objectMap of objectMaps) {
    if (!objectMap || typeof objectMap !== "object" || Array.isArray(objectMap)) continue;
    for (const [from, to] of Object.entries(objectMap)) {
      const fromKey = String(from || "").trim();
      const toKey = String(to || "").trim();
      if (fromKey && toKey) map.set(fromKey, toKey);
    }
  }
  const replacementRows = ([] as unknown[]).concat(source.replacements || source.rules || []);
  for (const row of replacementRows) {
    if (!row || typeof row !== "object") continue;
    const payload = row as Record<string, unknown>;
    const fromKey = String(payload.from || payload.source || payload.old || payload.modelKey || "").trim();
    const toKey = String(payload.to || payload.target || payload.new || payload.replacement || payload.replacementModelKey || "").trim();
    if (fromKey && toKey) map.set(fromKey, toKey);
  }
  return map;
}

function replacementFallbackModelKeys(policy: unknown) {
  const source = policy && typeof policy === "object" && !Array.isArray(policy) ? policy as Record<string, unknown> : {};
  return stringList([
    source.fallbackModelKey,
    source.defaultModelKey,
    source.replacementModelKey,
    source.fallbackModels,
    source.defaultModels
  ]);
}

async function firstOnlineModelKey(keys: string[]) {
  const uniqueKeys = [...new Set(keys.map((key) => String(key || "").trim()).filter(Boolean))];
  if (!uniqueKeys.length) return "";
  const model = await ModelCapabilityModel.findOne({
    modelKey: { $in: uniqueKeys },
    status: "online",
    deletedAt: null
  }).select("modelKey").lean() as any;
  return model?.modelKey || "";
}

async function applyWorkflowReplacementPolicy(
  nodes: ExecutableWorkflowNode[],
  version: WorkflowVersionRecord
) {
  const policy = version.replacementPolicy || {};
  const mappings = replacementModelMap(policy);
  const fallbackKeys = replacementFallbackModelKeys(policy);
  if (!mappings.size && !fallbackKeys.length) return nodes;

  const currentKeys = [...new Set(nodes.map((node) => node.modelKey).filter(Boolean) as string[])];
  const currentModels = currentKeys.length
    ? await ModelCapabilityModel.find({ modelKey: { $in: currentKeys }, deletedAt: null }).select("modelKey status").lean()
    : [];
  const statusByModelKey = new Map(currentModels.map((model: any) => [String(model.modelKey), String(model.status || "")]));

  const mappedTargetKeys = await Promise.all(nodes.map(async (node) => {
    const requestedModelKey = String(node.modelKey || "").trim();
    const mappedKey = requestedModelKey ? mappings.get(requestedModelKey) : "";
    const mappedOnlineKey = mappedKey ? await firstOnlineModelKey([mappedKey]) : "";
    if (mappedOnlineKey) return mappedOnlineKey;
    const currentStatus = requestedModelKey ? statusByModelKey.get(requestedModelKey) : "";
    if (requestedModelKey && currentStatus && currentStatus !== "online") {
      return firstOnlineModelKey(fallbackKeys);
    }
    if (!requestedModelKey && fallbackKeys.length) {
      return firstOnlineModelKey(fallbackKeys);
    }
    return "";
  }));

  return nodes.map((node, index) => {
    const replacementModelKey = mappedTargetKeys[index];
    if (!replacementModelKey || replacementModelKey === node.modelKey) return node;
    return {
      ...node,
      requestedModelKey: node.modelKey,
      replacementApplied: true,
      modelKey: replacementModelKey,
      params: {
        ...node.params,
        modelKey: replacementModelKey
      }
    };
  });
}

function nodeInputOf(runInput: WorkflowRunInput, nodeId: string) {
  const input = runInput.input || {};
  const params = runInput.params || {};
  const scopedInput = input[nodeId] && typeof input[nodeId] === "object" ? input[nodeId] : {};
  const scopedParams = params[nodeId] && typeof params[nodeId] === "object" ? params[nodeId] : {};
  return {
    input,
    params,
    scopedInput,
    scopedParams
  };
}

function executableToolKey(node: any) {
  const config = nodeConfigOf(node);
  return String(node?.toolKey || config.toolKey || config.tool || "").trim();
}

function isGenerationLikeNode(node: any) {
  const config = nodeConfigOf(node);
  const text = [
    node?.type,
    node?.nodeType,
    node?.componentKey,
    config.type,
    config.nodeType,
    config.componentKey
  ].map((item) => String(item || "").toLowerCase()).join(" ");
  return Boolean(executableToolKey(node)) || /ai|model|tool|generate|generation|image|video|生成/.test(text);
}

function terminalNodeIds(graph: Required<WorkflowGraph>, executableIds: Set<string>) {
  const nonTerminal = new Set<string>();
  for (const edge of graph.edges) {
    const source = String(edge?.source || edge?.from || edge?.sourceNodeId || "").trim();
    const target = String(edge?.target || edge?.to || edge?.targetNodeId || "").trim();
    if (source && target && executableIds.has(source) && executableIds.has(target)) {
      nonTerminal.add(source);
    }
  }
  return new Set([...executableIds].filter((id) => !nonTerminal.has(id)));
}

function parseExecutableNodes(graphInput: any, runInput: WorkflowRunInput) {
  const graph = normalizedWorkflowGraph(graphInput);
  const candidateNodes = graph.nodes
    .map((node, index) => ({ node, index, id: nodeIdOf(node, index) }))
    .filter(({ node }) => executableToolKey(node));
  const executableIds = new Set(candidateNodes.map(({ id }) => id));
  const terminalIds = terminalNodeIds(graph, executableIds);

  return candidateNodes.map(({ node, id }) => {
    const config = nodeConfigOf(node);
    const { input, params, scopedInput, scopedParams } = nodeInputOf(runInput, id);
    const templateValues = {
      ...input,
      ...params,
      ...scopedInput,
      ...scopedParams,
      input,
      params,
      node: scopedInput
    };
    const prompt = String(
      scopedInput.prompt ||
      scopedParams.prompt ||
      renderTemplate(config.promptTemplate || node.promptTemplate, templateValues) ||
      config.prompt ||
      node.prompt ||
      input.prompt ||
      params.prompt ||
      ""
    ).trim();

    const mergedParams = {
      ...(config.params && typeof config.params === "object" ? config.params : {}),
      ...(params || {}),
      ...(scopedParams || {}),
      ...(scopedInput.params && typeof scopedInput.params === "object" ? scopedInput.params : {})
    } as Record<string, unknown>;
    delete mergedParams[id];
    delete mergedParams.prompt;

    const inputAssetIds = objectIdList(scopedInput.inputAssetIds || scopedParams.inputAssetIds || input.inputAssetIds);
    const inputAssets = objectIdSlotMap(scopedInput.inputAssets || scopedParams.inputAssets || input.inputAssets);

    return {
      id,
      label: String(node?.label || node?.name || config.label || config.name || id),
      componentKey: String(node?.componentKey || config.componentKey || ""),
      toolKey: executableToolKey(node),
      prompt,
      modeKey: String(scopedInput.modeKey || scopedParams.modeKey || config.modeKey || "").trim() || undefined,
      modelKey: String(scopedInput.modelKey || scopedParams.modelKey || mergedParams.modelKey || mergedParams.model || config.modelKey || "").trim() || undefined,
      params: mergedParams,
      inputAssetIds: inputAssetIds.length ? inputAssetIds : undefined,
      inputAssets,
      isTerminalOutput: terminalIds.has(id)
    } satisfies ExecutableWorkflowNode;
  });
}

function publicNodeRecords(graphInput: any, executableIds: Set<string>) {
  const graph = normalizedWorkflowGraph(graphInput);
  return graph.nodes
    .map((node, index) => {
      const id = nodeIdOf(node, index);
      if (executableIds.has(id)) return null;
      const config = nodeConfigOf(node);
      return {
        nodeId: id,
        componentKey: String(node?.componentKey || config.componentKey || ""),
        label: String(node?.label || node?.name || config.label || config.name || id),
        status: isGenerationLikeNode(node) ? "failed" : "skipped",
        input: {},
        output: {},
        errorMessage: isGenerationLikeNode(node) ? "该节点缺少 toolKey，暂不能调度生成。" : "",
        finishedAt: new Date()
      };
    })
    .filter(Boolean);
}

function taskStatusToNodeStatus(status: string) {
  if (status === "success") return "success";
  if (status === "failed") return "failed";
  if (status === "canceled") return "failed";
  if (status === "processing") return "processing";
  return "queued";
}

export function toWorkflowRunPayload(run: any) {
  return {
    id: String(run._id || run.id),
    workflowId: run.workflowId ? String(run.workflowId) : undefined,
    workflowVersionId: run.workflowVersionId ? String(run.workflowVersionId) : undefined,
    caseContentId: run.caseContentId ? String(run.caseContentId) : undefined,
    templateCreatorUserId: run.templateCreatorUserId ? String(run.templateCreatorUserId) : undefined,
    status: run.status || "queued",
    isTrial: Boolean(run.isTrial),
    input: run.input || {},
    params: run.params || {},
    estimatedPoints: run.estimatedPoints ?? 0,
    actualPoints: run.actualPoints ?? 0,
    frozenPoints: run.frozenPoints ?? 0,
    settledPoints: run.settledPoints ?? 0,
    releasedPoints: run.releasedPoints ?? 0,
    outputWorkIds: Array.isArray(run.outputWorkIds) ? run.outputWorkIds.map((id: any) => String(id)) : [],
    intermediateWorkIds: Array.isArray(run.intermediateWorkIds) ? run.intermediateWorkIds.map((id: any) => String(id)) : [],
    failureReason: run.failureReason || "",
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt
  };
}

export function toWorkflowRunNodePayload(node: any) {
  const hasWork = Boolean(node.workId || node.workStatus || node.workLockedUntilPurchase !== undefined || node.workDownloadEnabled !== undefined);
  return {
    id: String(node._id || node.id),
    workflowRunId: String(node.workflowRunId),
    workflowVersionId: node.workflowVersionId ? String(node.workflowVersionId) : undefined,
    generationTaskId: node.generationTaskId ? String(node.generationTaskId) : undefined,
    workId: node.workId ? String(node.workId) : undefined,
    workStatus: hasWork ? node.workStatus || "" : undefined,
    workDownloadEnabled: hasWork ? node.workDownloadEnabled !== false : undefined,
    workLockedUntilPurchase: hasWork ? Boolean(node.workLockedUntilPurchase) : undefined,
    workIsTrialOutput: hasWork ? Boolean(node.workIsTrialOutput) : undefined,
    workIsIntermediateOutput: hasWork ? Boolean(node.workIsIntermediateOutput) : undefined,
    workGalleryVisible: hasWork ? Boolean(node.workGalleryVisible) : undefined,
    workGalleryStatus: hasWork ? node.workGalleryStatus || "" : undefined,
    nodeId: node.nodeId,
    componentKey: node.componentKey || "",
    label: node.label || "",
    status: node.status || "queued",
    input: node.input || {},
    output: node.output || {},
    costPoints: node.costPoints ?? 0,
    isTerminalOutput: Boolean(node.isTerminalOutput),
    isIntermediateOutput: Boolean(node.isIntermediateOutput),
    errorMessage: node.errorMessage || "",
    startedAt: node.startedAt,
    finishedAt: node.finishedAt,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt
  };
}

async function attachWorkflowNodeWorkState(nodes: any[]) {
  const workIds = nodes.map((node) => node.workId).filter(Boolean);
  if (!workIds.length) {
    return nodes.map((node) => node.toObject ? node.toObject() : node);
  }
  const works = await WorkModel.find({ _id: { $in: workIds }, deletedAt: null })
    .select("_id status downloadEnabled galleryVisible galleryStatus isTrialOutput lockedUntilPurchase isIntermediateOutput")
    .lean();
  const workById = new Map(works.map((work: any) => [String(work._id), work]));
  return nodes.map((node) => {
    const row = node.toObject ? node.toObject() : node;
    const work: any = row.workId ? workById.get(String(row.workId)) : null;
    if (!work) return row;
    return {
      ...row,
      workStatus: work.status || "",
      workDownloadEnabled: work.downloadEnabled !== false,
      workLockedUntilPurchase: Boolean(work.lockedUntilPurchase),
      workIsTrialOutput: Boolean(work.isTrialOutput),
      workIsIntermediateOutput: Boolean(work.isIntermediateOutput),
      workGalleryVisible: Boolean(work.galleryVisible),
      workGalleryStatus: work.galleryStatus || "private"
    };
  });
}

export async function startWorkflowCaseRun(options: {
  user: User & { _id: Types.ObjectId };
  caseContent: WorkflowCaseRecord;
  version: WorkflowVersionRecord;
  input: WorkflowRunInput;
  isTrial?: boolean;
}) {
  const executableNodes = await applyWorkflowReplacementPolicy(
    parseExecutableNodes(options.version.graph, options.input),
    options.version
  );
  if (!executableNodes.length) {
    throw new ApiError(422, "WORKFLOW_NO_EXECUTABLE_NODES", "Workflow 没有可执行的生成节点，请检查节点 toolKey 配置。");
  }
  const promptless = executableNodes.find((node) => !node.prompt);
  if (promptless) {
    throw new ApiError(422, "WORKFLOW_NODE_PROMPT_REQUIRED", `${promptless.label} 缺少提示词或运行输入。`, {
      fieldErrors: { [`nodes.${promptless.id}.prompt`]: "请补充提示词" },
      action: "fix_form"
    });
  }

  const activeCount = await GenerationTaskModel.countDocuments({
    userId: options.user._id,
    status: { $in: ["queued", "processing"] },
    deletedAt: null
  });
  if (activeCount + executableNodes.length > BUSINESS_LIMITS.maxActiveTasksPerUser) {
    throw new ApiError(429, "ACTIVE_TASK_LIMIT", "当前生成任务较多，请等待已有任务完成后再运行 workflow。", {
      retryable: true,
      action: "retry"
    });
  }

  const quotes = [];
  for (const node of executableNodes) {
    quotes.push(await quoteGenerationCost({
      userId: options.user._id,
      toolKey: node.toolKey,
      prompt: node.prompt,
      modeKey: node.modeKey,
      params: node.params,
      modelKey: node.modelKey,
      inputAssetIds: node.inputAssetIds,
      inputAssets: node.inputAssets
    }));
  }
  const estimatedPoints = quotes.reduce((sum, quote) => sum + Math.max(0, Number(quote.costPoints || 0)), 0);
  const availablePoints = Number(options.user.creditBalance || 0) - Number((options.user as any).creditFrozenBalance || 0);
  if (availablePoints < estimatedPoints) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", "点数不足，请充值后再运行 workflow。", {
      action: "refresh_payment"
    });
  }

  const runId = new Types.ObjectId();
  let freezeTransaction: any = null;
  let run: any = null;
  try {
    freezeTransaction = await freezeCredits({
      userId: options.user._id,
      amount: estimatedPoints,
      reason: "workflow_run_freeze",
      relatedId: runId,
      idempotencyKey: `workflow_run_freeze:${runId.toString()}`
    });

    run = await WorkflowRunModel.create({
      _id: runId,
      userId: options.user._id,
      workflowId: options.version.workflowId,
      workflowVersionId: options.version._id,
      caseContentId: options.caseContent._id,
      templateCreatorUserId: options.caseContent.creatorUserId || options.version.userId,
      status: "processing",
      isTrial: Boolean(options.isTrial),
      input: options.input.input || {},
      params: options.input.params || {},
      estimatedPoints,
      actualPoints: 0,
      frozenPoints: estimatedPoints,
      freezeTransactionId: freezeTransaction?._id,
      startedAt: new Date()
    });
  } catch (error) {
    if (freezeTransaction && estimatedPoints > 0) {
      await releaseFrozenCredits({
        userId: options.user._id,
        amount: estimatedPoints,
        reason: "workflow_run_create_failed",
        relatedId: runId,
        idempotencyKey: `workflow_run_release:${runId.toString()}`
      }).catch((releaseError) => {
        console.error("Workflow run freeze release failed", releaseError);
      });
    }
    throw error;
  }

  const executableIds = new Set(executableNodes.map((node) => node.id));
  const baseNodeRows = publicNodeRecords(options.version.graph, executableIds);
  if (baseNodeRows.length) {
    await WorkflowRunNodeModel.create(baseNodeRows.map((row: any) => ({
      ...row,
      workflowRunId: run._id,
      userId: options.user._id,
      workflowVersionId: options.version._id
    })));
  }

  const createdNodes = [];
  const createdTaskIds: Types.ObjectId[] = [];
  const createdWorkIds: Types.ObjectId[] = [];
  try {
    for (const [index, node] of executableNodes.entries()) {
      const taskResult = await createGenerationTask({
        user: options.user,
        toolKey: node.toolKey,
        prompt: node.prompt,
        modeKey: node.modeKey,
        params: node.params,
        modelKey: node.modelKey,
        inputAssetIds: node.inputAssetIds,
        inputAssets: node.inputAssets,
        creditMode: "external"
      });
      createdTaskIds.push(taskResult.task._id);
      createdWorkIds.push(taskResult.work._id);
      const isIntermediateOutput = !node.isTerminalOutput;
      await WorkModel.updateOne(
        { _id: taskResult.work._id },
        {
          $set: {
            sourceWorkflowVersionId: options.version._id,
            sourceCaseContentId: options.caseContent._id,
            templateCreatorUserId: options.caseContent.creatorUserId || options.version.userId,
            generatedByWorkflowRunId: run._id,
            isTrialOutput: Boolean(options.isTrial),
            lockedUntilPurchase: Boolean(options.isTrial),
            isIntermediateOutput
          }
        }
      );
      const runNode = await WorkflowRunNodeModel.create({
        workflowRunId: run._id,
        userId: options.user._id,
        workflowVersionId: options.version._id,
        generationTaskId: taskResult.task._id,
        workId: taskResult.work._id,
        nodeId: node.id,
        componentKey: node.componentKey,
        label: node.label,
        status: "queued",
        input: {
          toolKey: node.toolKey,
          prompt: node.prompt,
          modeKey: node.modeKey,
          modelKey: node.modelKey,
          requestedModelKey: node.requestedModelKey,
          replacementApplied: Boolean(node.replacementApplied),
          params: node.params
        },
        output: {
          generationTaskId: String(taskResult.task._id),
          workId: String(taskResult.work._id)
        },
        costPoints: quotes[index]?.costPoints ?? taskResult.task.costPoints ?? 0,
        isTerminalOutput: node.isTerminalOutput,
        isIntermediateOutput,
        startedAt: new Date()
      });
      createdNodes.push(runNode);
    }
  } catch (error) {
    const failureReason = error instanceof Error ? error.message : "Workflow 调度失败";
    if (createdTaskIds.length) {
      await GenerationTaskModel.updateMany(
        { _id: { $in: createdTaskIds }, status: { $in: ["queued", "processing"] } },
        {
          $set: { status: "canceled", failureReason, finishedAt: new Date() },
          $unset: { processingStartedAt: 1 }
        }
      );
      await WorkflowRunNodeModel.updateMany(
        { workflowRunId: run._id, generationTaskId: { $in: createdTaskIds }, status: { $in: ["queued", "processing"] } },
        { status: "failed", errorMessage: failureReason, finishedAt: new Date() }
      );
    }
    if (createdWorkIds.length) {
      await WorkModel.updateMany(
        { _id: { $in: createdWorkIds }, status: { $in: ["queued", "processing"] } },
        { status: "canceled", failureReason }
      );
    }
    run.status = "failed";
    run.failureReason = failureReason;
    run.finishedAt = new Date();
    const successfulDispatchTasks = createdTaskIds.length
      ? await GenerationTaskModel.find({ _id: { $in: createdTaskIds }, status: "success" }).select("costPoints").lean()
      : [];
    const settledOnFailure = successfulDispatchTasks.reduce((sum: number, task: any) => sum + Math.max(0, Number(task.costPoints || 0)), 0);
    if (settledOnFailure > 0 && !run.settleTransactionId) {
      const settle = await settleFrozenCredits({
        userId: options.user._id,
        amount: settledOnFailure,
        reason: "workflow_run_dispatch_partial_settle",
        relatedId: run._id,
        idempotencyKey: `workflow_run_settle:${run._id.toString()}`
      });
      run.actualPoints = settledOnFailure;
      run.settledPoints = settledOnFailure;
      run.settleTransactionId = settle?._id;
    }
    const releasePoints = Math.max(0, estimatedPoints - settledOnFailure);
    if (releasePoints > 0 && !run.releaseTransactionId) {
      const release = await releaseFrozenCredits({
        userId: options.user._id,
        amount: releasePoints,
        reason: "workflow_run_dispatch_failed",
        relatedId: run._id,
        idempotencyKey: `workflow_run_release:${run._id.toString()}`
      });
      run.releasedPoints = releasePoints;
      run.releaseTransactionId = release?._id;
    }
    await run.save();
    throw error;
  }

  return syncWorkflowRunStatus(run._id, options.user._id, { allowProcessing: true, fallbackNodes: createdNodes });
}

export async function syncWorkflowRunStatus(
  runId: Types.ObjectId,
  userId?: Types.ObjectId,
  options: { allowProcessing?: boolean; fallbackNodes?: any[] } = {}
) {
  const runQuery: Record<string, unknown> = { _id: runId, deletedAt: null };
  if (userId) runQuery.userId = userId;
  const run: any = await WorkflowRunModel.findOne(runQuery);
  if (!run) {
    throw new ApiError(404, "WORKFLOW_RUN_NOT_FOUND", "Workflow 运行记录不存在");
  }

  const nodes: any[] = await WorkflowRunNodeModel.find({ workflowRunId: run._id, deletedAt: null }).sort({ createdAt: 1 });
  const generationNodes = nodes.filter((node) => node.generationTaskId);
  if (!generationNodes.length) {
    return { run, nodes: await attachWorkflowNodeWorkState(options.fallbackNodes || nodes) };
  }

  const taskIds = generationNodes.map((node) => node.generationTaskId).filter(Boolean);
  const workIds = generationNodes.map((node) => node.workId).filter(Boolean);
  const [tasks, works] = await Promise.all([
    GenerationTaskModel.find({ _id: { $in: taskIds }, deletedAt: null }).lean(),
    WorkModel.find({ _id: { $in: workIds }, deletedAt: null }).lean()
  ]);
  const taskById = new Map(tasks.map((task: any) => [String(task._id), task]));
  const workById = new Map(works.map((work: any) => [String(work._id), work]));

  const outputWorkIds: Types.ObjectId[] = [];
  const intermediateWorkIds: Types.ObjectId[] = [];
  let actualPoints = 0;
  let hasPending = false;
  let hasFailed = nodes.some((node) => !node.generationTaskId && node.status === "failed");
  let failureReason = nodes.find((node) => !node.generationTaskId && node.status === "failed")?.errorMessage || "";

  for (const node of generationNodes) {
    const task: any = taskById.get(String(node.generationTaskId));
    const work: any = workById.get(String(node.workId));
    if (!task) {
      hasFailed = true;
      failureReason ||= `${node.label || node.nodeId} 对应生成任务不存在`;
      node.status = "failed";
      node.errorMessage = failureReason;
      node.finishedAt = node.finishedAt || new Date();
      await node.save();
      continue;
    }

    const nextStatus = taskStatusToNodeStatus(task.status);
    if (nextStatus === "queued" || nextStatus === "processing") hasPending = true;
    if (nextStatus === "failed") {
      hasFailed = true;
      failureReason ||= task.failureReason || `${node.label || node.nodeId} 生成失败`;
    }
    if (nextStatus === "success") {
      actualPoints += Math.max(0, Number(task.costPoints || 0));
      if (node.isIntermediateOutput) {
        if (node.workId) intermediateWorkIds.push(node.workId);
      } else if (node.workId) {
        outputWorkIds.push(node.workId);
      }
    }

    node.status = nextStatus;
    node.costPoints = task.costPoints ?? node.costPoints ?? 0;
    node.errorMessage = nextStatus === "failed" ? task.failureReason || "生成失败" : "";
    node.output = {
      ...(node.output || {}),
      generationTaskId: String(task._id),
      workId: work ? String(work._id) : node.workId ? String(node.workId) : undefined,
      resultUrls: task.resultUrls || work?.resultUrls || [],
      coverUrl: task.coverUrl || work?.coverUrl || "",
      status: task.status,
      failureReason: task.failureReason || ""
    };
    if (nextStatus === "success" || nextStatus === "failed") {
      node.finishedAt = node.finishedAt || task.finishedAt || new Date();
    }
    await node.save();
  }

  if (hasPending) {
    if (options.allowProcessing || run.status !== "processing") {
      run.status = "processing";
    }
  } else if (hasFailed) {
    run.status = "failed";
    run.failureReason = failureReason || "Workflow 部分节点运行失败";
    run.finishedAt = run.finishedAt || new Date();
  } else {
    run.status = "success";
    run.failureReason = "";
    run.finishedAt = run.finishedAt || new Date();
  }

  if (!hasPending) {
    const frozenPoints = Math.max(0, Number(run.frozenPoints || run.estimatedPoints || 0));
    const settledPoints = Math.min(frozenPoints, actualPoints);
    const releasePoints = Math.max(0, frozenPoints - settledPoints);
    if (settledPoints > 0 && !run.settleTransactionId) {
      const settle = await settleFrozenCredits({
        userId: run.userId,
        amount: settledPoints,
        reason: "workflow_run_settle",
        relatedId: run._id,
        idempotencyKey: `workflow_run_settle:${run._id.toString()}`
      });
      run.settleTransactionId = settle?._id;
    }
    if (releasePoints > 0 && !run.releaseTransactionId) {
      const release = await releaseFrozenCredits({
        userId: run.userId,
        amount: releasePoints,
        reason: "workflow_run_release",
        relatedId: run._id,
        idempotencyKey: `workflow_run_release:${run._id.toString()}`
      });
      run.releaseTransactionId = release?._id;
    }
    run.settledPoints = settledPoints;
    run.releasedPoints = releasePoints;
  }
  run.actualPoints = actualPoints;
  run.outputWorkIds = outputWorkIds;
  run.intermediateWorkIds = intermediateWorkIds;
  await run.save();

  const freshNodes = await WorkflowRunNodeModel.find({ workflowRunId: run._id, deletedAt: null }).sort({ createdAt: 1 }).lean();
  return { run: run.toObject ? run.toObject() : run, nodes: await attachWorkflowNodeWorkState(freshNodes) };
}

export async function cancelWorkflowRun(runId: Types.ObjectId, userId: Types.ObjectId) {
  const run: any = await WorkflowRunModel.findOne({ _id: runId, userId, deletedAt: null });
  if (!run) {
    throw new ApiError(404, "WORKFLOW_RUN_NOT_FOUND", "Workflow 运行记录不存在。");
  }
  if (!["queued", "processing"].includes(String(run.status))) {
    throw new ApiError(400, "WORKFLOW_RUN_NOT_CANCELABLE", "仅排队中或生成中的 Workflow 可以取消。");
  }

  const nodes: any[] = await WorkflowRunNodeModel.find({ workflowRunId: run._id, deletedAt: null });
  const taskIds = nodes.map((node) => node.generationTaskId).filter(Boolean);
  const workIds = nodes.map((node) => node.workId).filter(Boolean);
  const failureReason = "用户取消 Workflow 运行";
  const frozenPoints = Math.max(0, Number(run.frozenPoints || run.estimatedPoints || 0));
  const alreadySettled = Math.max(0, Number(run.settledPoints || 0));
  const alreadyReleased = Math.max(0, Number(run.releasedPoints || 0));
  const successfulTasks = taskIds.length
    ? await GenerationTaskModel.find({ _id: { $in: taskIds }, status: "success", deletedAt: null }).select("costPoints").lean()
    : [];
  const successfulPoints = successfulTasks.reduce((total: number, task: any) => total + Math.max(0, Number(task.costPoints || 0)), 0);
  const settlePoints = Math.max(0, Math.min(frozenPoints, successfulPoints) - alreadySettled);
  if (settlePoints > 0 && !run.settleTransactionId) {
    const settle = await settleFrozenCredits({
      userId: run.userId,
      amount: settlePoints,
      reason: "workflow_run_cancel_settle",
      relatedId: run._id,
      idempotencyKey: `workflow_run_cancel_settle:${run._id.toString()}`
    });
    run.settleTransactionId = settle?._id;
    run.settledPoints = alreadySettled + settlePoints;
  }
  if (taskIds.length) {
    await GenerationTaskModel.updateMany(
      { _id: { $in: taskIds }, status: { $in: ["queued", "processing"] }, deletedAt: null },
      { $set: { status: "canceled", failureReason, finishedAt: new Date() }, $unset: { processingStartedAt: 1 } }
    );
  }
  if (workIds.length) {
    await WorkModel.updateMany(
      { _id: { $in: workIds }, status: { $in: ["queued", "processing"] }, deletedAt: null },
      { $set: { status: "canceled", failureReason } }
    );
  }
  await WorkflowRunNodeModel.updateMany(
    { workflowRunId: run._id, status: { $in: ["queued", "processing"] }, deletedAt: null },
    { $set: { status: "failed", errorMessage: failureReason, finishedAt: new Date() } }
  );

  const settledPoints = Math.max(0, Number(run.settledPoints || 0));
  const releasePoints = Math.max(0, frozenPoints - settledPoints - alreadyReleased);
  if (releasePoints > 0 && !run.releaseTransactionId) {
    const release = await releaseFrozenCredits({
      userId: run.userId,
      amount: releasePoints,
      reason: "workflow_run_canceled",
      relatedId: run._id,
      idempotencyKey: `workflow_run_cancel_release:${run._id.toString()}`
    });
    run.releaseTransactionId = release?._id;
    run.releasedPoints = alreadyReleased + releasePoints;
  }
  run.status = "canceled";
  run.failureReason = failureReason;
  run.finishedAt = new Date();
  await run.save();

  const freshNodes = await WorkflowRunNodeModel.find({ workflowRunId: run._id, deletedAt: null }).sort({ createdAt: 1 }).lean();
  return { run: run.toObject ? run.toObject() : run, nodes: await attachWorkflowNodeWorkState(freshNodes) };
}

export async function syncActiveWorkflowRuns(options: { userId?: Types.ObjectId; limit?: number } = {}) {
  const query: Record<string, unknown> = {
    status: { $in: ["queued", "processing"] },
    deletedAt: null
  };
  if (options.userId) query.userId = options.userId;
  const runs = await WorkflowRunModel.find(query)
    .sort({ updatedAt: 1 })
    .limit(Math.max(1, Math.min(100, options.limit || 50)))
    .select("_id userId status")
    .lean();

  const results = [];
  for (const run of runs) {
    try {
      results.push(await syncWorkflowRunStatus(run._id as Types.ObjectId, options.userId));
    } catch (error) {
      results.push({
        runId: String(run._id),
        error: error instanceof Error ? error.message : "Workflow run sync failed"
      });
    }
  }
  return {
    checked: runs.length,
    results
  };
}
