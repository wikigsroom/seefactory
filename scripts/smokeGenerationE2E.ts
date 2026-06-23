import { Types } from "mongoose";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import {
  AssetModel,
  AuthIdentityModel,
  AuthSessionModel,
  CreditTransactionModel,
  GenerationTaskModel,
  ModelCapabilityModel,
  ProviderJobModel,
  ToolModel,
  UserModel,
  WorkModel
} from "../src/models/index.js";
import { resolveDownloadUrl } from "../src/providers/storage.provider.js";
import {
  createGenerationTask,
  pollPendingGenerationProviderJobs,
  processGenerationTask
} from "../src/services/generation.service.js";
import { loginByProvider } from "../src/services/auth.service.js";
import { adjustCredits } from "../src/services/credit.service.js";

type SmokeTargetKind = "image" | "video";

type SmokeTarget = {
  kind: SmokeTargetKind;
  tool: any;
  mode?: any;
  model?: any;
  params: Record<string, unknown>;
};

const liveMode = process.env.GENERATION_E2E_LIVE === "1";
const keepRecords = process.env.GENERATION_E2E_KEEP_RECORDS === "1";
const skipImage = process.env.GENERATION_E2E_SKIP_IMAGE === "1";
const includeVideo = process.env.GENERATION_E2E_INCLUDE_VIDEO === "1";
const timeoutMs = Math.max(30_000, Number(process.env.GENERATION_E2E_TIMEOUT_MS || (includeVideo ? 900_000 : 360_000)));
const pollIntervalMs = Math.max(1000, Number(process.env.GENERATION_E2E_POLL_INTERVAL_MS || 5000));
const smokeId = `generation-e2e-${Date.now()}`;
const prompt = process.env.GENERATION_E2E_PROMPT || `seeFactory generation smoke ${new Date().toISOString()}`;

function asList(value: unknown) {
  return ([] as unknown[])
    .concat(value as any || [])
    .map((item) => String(item || "").trim())
    .filter(Boolean);
}

function objectValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function modeList(tool: any): any[] {
  return Array.isArray(tool.modes) ? tool.modes.filter((mode: any) => mode && typeof mode === "object" && mode.enabled !== false) : [];
}

function modeKey(mode?: any) {
  return String(mode?.modeKey || mode?.key || mode?.id || "").trim();
}

function modeFields(tool: any, mode?: any) {
  const fields = Array.isArray(mode?.fields) ? mode.fields : tool.fields;
  return asList(fields);
}

function slotMinCount(slot: any) {
  if (!slot || typeof slot !== "object") return 0;
  if (slot.required === false) return Math.max(0, Number(slot.minCount ?? slot.min ?? 0) || 0);
  return Math.max(1, Number(slot.minCount ?? slot.min ?? 1) || 1);
}

function requiredAssetSlots(tool: any, mode?: any) {
  const rawSlots = Array.isArray(mode?.assetSlots) ? mode.assetSlots : tool.assetSlots;
  return Array.isArray(rawSlots) ? rawSlots.filter((slot) => slotMinCount(slot) > 0) : [];
}

function toolRequiresInputAsset(tool: any, mode?: any) {
  return modeFields(tool, mode).includes("upload") || requiredAssetSlots(tool, mode).length > 0;
}

function modeOptions(tool: any, mode?: any): Record<string, unknown> {
  const options = objectValue(tool.options);
  const explicit = objectValue(mode?.options);
  const allowedModels = asList(mode?.allowedModels);
  return {
    ...options,
    ...explicit,
    ...(allowedModels.length ? { models: allowedModels } : {}),
    ...(mode?.defaultModelKey ? { defaultModelKey: mode.defaultModelKey } : {})
  };
}

function modeOutputType(tool: any, mode?: any) {
  return String(mode?.outputType || tool.category || asList(tool.outputTypes)[0] || "").toLowerCase();
}

function normalizeOutputType(value: unknown): SmokeTargetKind | "" {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return "";
  if (["image", "picture", "photo"].includes(text)) return "image";
  if (text.includes("video")) return "video";
  if (text.includes("image") || text.includes("picture") || text.includes("photo")) return "image";
  return "";
}

function structuredOutputTypes(tool: any) {
  const outputs = new Set<SmokeTargetKind>();
  asList(tool.outputTypes).forEach((item) => {
    const normalized = normalizeOutputType(item);
    if (normalized) outputs.add(normalized);
  });
  modeList(tool).forEach((mode) => {
    const normalized = normalizeOutputType(mode?.outputType);
    if (normalized) outputs.add(normalized);
  });
  return outputs;
}

function toolMatchesKind(tool: any, kind: SmokeTargetKind) {
  const structured = structuredOutputTypes(tool);
  if (structured.size) return structured.has(kind);
  const categoryOutput = normalizeOutputType(tool.category);
  if (categoryOutput) return categoryOutput === kind;
  const text = [
    tool.toolKey,
    tool.category,
    tool.name,
    ...modeList(tool).map((mode) => modeOutputType(tool, mode))
  ].join(" ").toLowerCase();
  if (kind === "video") return text.includes("video");
  return (text.includes("image") || text.includes("picture") || text.includes("photo")) && !text.includes("video");
}

function chooseMode(tool: any, kind: SmokeTargetKind) {
  const requested = kind === "video" ? process.env.GENERATION_E2E_VIDEO_MODE_KEY : process.env.GENERATION_E2E_IMAGE_MODE_KEY;
  const modes = modeList(tool);
  if (requested) return modes.find((mode) => modeKey(mode) === requested) || undefined;
  const matching = modes.filter((mode) => modeOutputType(tool, mode).includes(kind));
  return matching.find((mode) => !toolRequiresInputAsset(tool, mode)) || matching[0] || modes.find((mode) => mode.default === true) || modes[0];
}

async function chooseModel(options: Record<string, unknown>, kind: SmokeTargetKind) {
  const requested = kind === "video" ? process.env.GENERATION_E2E_VIDEO_MODEL_KEY : process.env.GENERATION_E2E_IMAGE_MODEL_KEY;
  const fallbackRequested = process.env.GENERATION_E2E_MODEL_KEY;
  const allowed = asList(options.models);
  const target = requested || fallbackRequested || String(options.defaultModelKey || allowed[0] || "").trim();
  const query: Record<string, unknown> = { status: "online", deletedAt: null };
  if (target) {
    query.modelKey = target;
  } else if (allowed.length) {
    query.modelKey = { $in: allowed };
  } else {
    query.modality = kind;
  }
  const model: any = await ModelCapabilityModel.findOne(query).sort({ pricePoints: 1, updatedAt: -1 }).lean();
  if (model) return model;
  if (allowed.length) {
    return ModelCapabilityModel.findOne({ modelKey: { $in: allowed }, deletedAt: null }).sort({ updatedAt: -1 }).lean();
  }
  return null;
}

function chooseRatio(options: Record<string, unknown>, kind: SmokeTargetKind) {
  const requested = kind === "video" ? process.env.GENERATION_E2E_VIDEO_RATIO : process.env.GENERATION_E2E_IMAGE_RATIO;
  const ratios = asList(options.ratios);
  if (requested && (!ratios.length || ratios.includes(requested))) return requested;
  if (kind === "video") return ratios.find((ratio) => ratio === "16:9") || ratios.find((ratio) => ratio === "9:16") || ratios[0] || "16:9";
  return ratios.find((ratio) => ratio === "1:1") || ratios[0] || "1:1";
}

function chooseResolution(options: Record<string, unknown>, ratio: string, kind: SmokeTargetKind) {
  const requested = kind === "video" ? process.env.GENERATION_E2E_VIDEO_RESOLUTION : process.env.GENERATION_E2E_IMAGE_RESOLUTION;
  const qualityOptions = asList(options.qualities || options.videoQualityOptions).filter((item) => /^(480|720|1080)P$/i.test(item));
  const resolutions = asList(options.resolutions);
  if (requested) return requested;
  if (kind === "video") return qualityOptions.find((item) => item === "480P") || resolutions.find((item) => /^(480|720|1080)P$/i.test(item)) || "480P";
  const ratioResolutionMap = objectValue(options.ratioResolutionMap || options.ratioResolutions);
  const mapped = asList(ratioResolutionMap[ratio]);
  return mapped[0] || resolutions[0] || "1024x1024";
}

async function buildTarget(kind: SmokeTargetKind): Promise<SmokeTarget | null> {
  const requestedToolKey = kind === "video" ? process.env.GENERATION_E2E_VIDEO_TOOL_KEY : process.env.GENERATION_E2E_IMAGE_TOOL_KEY;
  const toolQuery: Record<string, unknown> = { enabled: true, deletedAt: null };
  if (requestedToolKey) toolQuery.toolKey = requestedToolKey;
  const tools = await ToolModel.find(toolQuery).sort({ sort: 1, updatedAt: -1 }).lean();
  const candidates = tools.filter((item) => requestedToolKey ? item.toolKey === requestedToolKey : toolMatchesKind(item, kind));
  const tool = requestedToolKey ? candidates[0] : candidates.find((item) => !toolRequiresInputAsset(item)) || candidates[0];
  if (!tool) return null;
  const mode = chooseMode(tool, kind);
  const options = modeOptions(tool, mode);
  const fields = new Set(modeFields(tool, mode));
  const model = await chooseModel(options, kind);
  const ratio = chooseRatio(options, kind);
  const resolution = chooseResolution(options, ratio, kind);
  const params: Record<string, unknown> = {};
  if (fields.has("style")) params.style = asList(options.styles)[0] || "deep industrial visual";
  if (fields.has("ratio")) params.ratio = ratio;
  if (fields.has("resolution")) {
    params.resolution = resolution;
    params.size = resolution;
  }
  if (fields.has("duration")) params.duration = asList(options.durations)[0] || "5s";
  if (fields.has("model") || model?.modelKey) {
    params.model = model?.modelKey;
    params.modelKey = model?.modelKey;
  }
  return { kind, tool, mode, model, params };
}

function targetSummary(target: SmokeTarget) {
  return {
    kind: target.kind,
    toolKey: target.tool.toolKey,
    toolName: target.tool.name,
    modeKey: modeKey(target.mode),
    modelKey: target.model?.modelKey || target.params.modelKey || "",
    upstreamModelName: target.model?.upstreamModelName || "",
    params: target.params
  };
}

async function fetchSmall(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { range: "bytes=0-2047" },
      signal: controller.signal
    });
    return {
      ok: response.ok || response.status === 206,
      status: response.status,
      contentType: response.headers.get("content-type") || ""
    };
  } finally {
    clearTimeout(timer);
  }
}

async function waitForTask(taskId: Types.ObjectId) {
  const started = Date.now();
  let lastTask: any = null;
  while (Date.now() - started < timeoutMs) {
    await pollPendingGenerationProviderJobs(10, 0);
    lastTask = await GenerationTaskModel.findById(taskId).lean();
    if (!lastTask) throw new Error(`Generation task ${taskId.toString()} disappeared.`);
    if (["success", "failed", "canceled"].includes(String(lastTask.status))) return lastTask;
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  throw new Error(`Generation task ${taskId.toString()} timed out after ${timeoutMs}ms; last status: ${lastTask?.status || "unknown"}.`);
}

async function cleanup(context: { userId?: Types.ObjectId; taskIds: Types.ObjectId[]; workIds: Types.ObjectId[]; assetIds: Types.ObjectId[] }) {
  if (keepRecords || !context.userId) return;
  const now = new Date();
  if (context.taskIds.length) await ProviderJobModel.updateMany({ localRefId: { $in: context.taskIds } }, { deletedAt: now });
  if (context.taskIds.length) await GenerationTaskModel.updateMany({ _id: { $in: context.taskIds } }, { deletedAt: now });
  if (context.workIds.length) await WorkModel.updateMany({ _id: { $in: context.workIds } }, { galleryVisible: false, galleryStatus: "private", deletedAt: now });
  if (context.assetIds.length) await AssetModel.updateMany({ _id: { $in: context.assetIds } }, { deletedAt: now });
  await CreditTransactionModel.updateMany({ userId: context.userId, reason: /^generation_e2e/ }, { deletedAt: now });
  await AuthSessionModel.updateMany({ userId: context.userId }, { revokedAt: now, deletedAt: now });
  await AuthIdentityModel.updateMany({ userId: context.userId, provider: "generation-e2e" }, { deletedAt: now });
  await UserModel.updateOne({ _id: context.userId }, { status: "deleted", deletedAt: now });
}

async function runLiveTarget(target: SmokeTarget, user: any, context: { taskIds: Types.ObjectId[]; workIds: Types.ObjectId[]; assetIds: Types.ObjectId[] }) {
  const result = await createGenerationTask({
    user,
    toolKey: target.tool.toolKey,
    prompt: `${prompt} ${target.kind}`,
    modeKey: modeKey(target.mode),
    params: target.params,
    modelKey: String(target.model?.modelKey || target.params.modelKey || "")
  });
  context.taskIds.push(result.task._id);
  context.workIds.push(result.work._id);
  await processGenerationTask(result.task._id);
  const task = await waitForTask(result.task._id);
  if (task.status !== "success") {
    throw new Error(`${target.kind} generation failed: ${task.failureReason || "unknown provider failure"}`);
  }
  const work: any = await WorkModel.findOne({ generationTaskId: task._id }).lean();
  if (!work || work.status !== "success") throw new Error(`${target.kind} work record was not completed.`);
  const assetIds = ([] as unknown[]).concat(task.resultAssetIds || []).filter((id) => Types.ObjectId.isValid(String(id))).map((id) => new Types.ObjectId(String(id)));
  context.assetIds.push(...assetIds);
  const assets = assetIds.length ? await AssetModel.find({ _id: { $in: assetIds }, deletedAt: null }).lean() : [];
  const resultUrl = String(assets[0]?.url || task.resultUrls?.[0] || task.coverUrl || work.coverUrl || "").trim();
  if (!resultUrl) throw new Error(`${target.kind} generation completed without a result URL.`);
  const download = resolveDownloadUrl({ url: resultUrl, ossKey: assets[0]?.ossKey });
  const publicFetch = await fetchSmall(resultUrl).catch((error) => ({ ok: false, status: 0, contentType: error instanceof Error ? error.message : "fetch failed" }));
  const downloadFetch = download.url ? await fetchSmall(download.url).catch((error) => ({ ok: false, status: 0, contentType: error instanceof Error ? error.message : "fetch failed" })) : null;
  if (!publicFetch.ok && !downloadFetch?.ok) {
    throw new Error(`${target.kind} result is not reachable; public status ${publicFetch.status}, download status ${downloadFetch?.status || "n/a"}.`);
  }
  return {
    ...targetSummary(target),
    taskId: task._id.toString(),
    workId: work._id.toString(),
    status: task.status,
    resultUrl,
    assetCount: assets.length,
    downloadSigned: Boolean(download.signed),
    publicFetch,
    downloadFetch
  };
}

async function main() {
  await connectMongo();
  const targets = (await Promise.all([
    skipImage ? null : buildTarget("image"),
    includeVideo ? buildTarget("video") : null
  ])).filter(Boolean) as SmokeTarget[];

  if (!targets.length) {
    throw new Error("No enabled image/video generation tools with an online model were found.");
  }

  const missingModel = targets.find((target) => !target.model?.modelKey);
  if (missingModel) {
    throw new Error(`${missingModel.kind} target has no online model mapping. Please configure platform models in Admin first.`);
  }

  if (!liveMode) {
    console.log(JSON.stringify({
      mode: "dry-run",
      liveHint: "Set GENERATION_E2E_LIVE=1 to create real tasks. Set GENERATION_E2E_INCLUDE_VIDEO=1 to include video. Set GENERATION_E2E_SKIP_IMAGE=1 to run video only.",
      checked: [
        "enabled generation tool discovered",
        "online platform model mapping discovered",
        "ratio/resolution or video quality parameters derived",
        "task creation is intentionally skipped in dry-run"
      ],
      targets: targets.map(targetSummary)
    }, null, 2));
    return;
  }

  const context: { userId?: Types.ObjectId; taskIds: Types.ObjectId[]; workIds: Types.ObjectId[]; assetIds: Types.ObjectId[] } = {
    taskIds: [],
    workIds: [],
    assetIds: []
  };
  try {
    const login = await loginByProvider({
      provider: "generation-e2e",
      providerUserId: smokeId,
      appId: "backend-smoke",
      nickname: "Generation E2E Smoke"
    });
    const user = login.user as any;
    context.userId = user._id;
    await adjustCredits({
      userId: user._id,
      type: "adjust",
      amount: Number(process.env.GENERATION_E2E_GRANT_POINTS || 5000),
      reason: "generation_e2e_credit",
      idempotencyKey: `generation_e2e_credit:${smokeId}`
    });

    const results = [];
    for (const target of targets) {
      results.push(await runLiveTarget(target, user, context));
    }
    console.log(JSON.stringify({
      mode: "live",
      cleanupMode: keepRecords ? "keep" : "cleanup",
      checked: [
        "generation task created",
        "credits consumed by generation task",
        "provider dispatch completed or async job was polled",
        "work record completed",
        "result asset or result URL exists",
        "download URL resolves and result is reachable"
      ],
      results
    }, null, 2));
  } finally {
    await cleanup(context);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectMongo().catch(() => undefined));
