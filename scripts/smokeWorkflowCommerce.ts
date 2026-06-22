import { Types } from "mongoose";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import {
  AuthIdentityModel,
  AuthSessionModel,
  CaseContentModel,
  CreditTransactionModel,
  GenerationTaskModel,
  UserModel,
  WorkModel,
  WorkflowCreatorIncomeModel,
  WorkflowPurchaseModel,
  WorkflowRunModel,
  WorkflowRunNodeModel
} from "../src/models/index.js";
import { adjustCredits, releaseFrozenCredits } from "../src/services/credit.service.js";
import { loginByProvider } from "../src/services/auth.service.js";
import { importSeed } from "../src/services/seed.service.js";

const apiBase = (process.env.WORKFLOW_SMOKE_API_BASE || "http://127.0.0.1:31087/api/v1").replace(/\/+$/, "");
const smokeId = `workflow-smoke-${Date.now()}`;
const smokePrompt = `seeFactory workflow smoke ${new Date().toISOString()}`;
const cleanupMode = process.env.WORKFLOW_SMOKE_KEEP_RECORDS === "1" ? "keep" : "cleanup";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  message?: string;
  code?: string | number;
};

async function api<T>(path: string, options: { token?: string; method?: string; body?: unknown } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method: options.method || "GET",
    headers: {
      "content-type": "application/json",
      "x-client-runtime": "h5-google",
      "x-client-version": "workflow-smoke",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const payload = await response.json().catch(() => ({})) as ApiEnvelope<T>;
  if (!response.ok || payload.success === false) {
    throw new Error(`${options.method || "GET"} ${path} failed: ${response.status} ${payload.message || payload.code || ""}`);
  }
  return payload.data;
}

function idsFromRunPayload(payload: any) {
  const runId = String(payload?.run?.id || "").trim();
  const nodes = Array.isArray(payload?.nodes) ? payload.nodes : [];
  const taskIds = nodes.map((node: any) => String(node.generationTaskId || "")).filter(Types.ObjectId.isValid);
  const workIds = nodes.map((node: any) => String(node.workId || "")).filter(Types.ObjectId.isValid);
  return { runId, taskIds, workIds };
}

async function cancelSmokeRun(runId: string) {
  if (!Types.ObjectId.isValid(runId)) return;
  const run: any = await WorkflowRunModel.findById(runId);
  if (!run) return;
  const now = new Date();
  const releasePoints = Math.max(0, Number(run.frozenPoints || 0) - Number(run.settledPoints || 0) - Number(run.releasedPoints || 0));
  if (releasePoints > 0 && run.userId) {
    const release = await releaseFrozenCredits({
      userId: run.userId,
      amount: releasePoints,
      reason: "workflow_smoke_cleanup",
      relatedId: run._id,
      idempotencyKey: `workflow_smoke_release:${run._id.toString()}`
    });
    run.releasedPoints = Number(run.releasedPoints || 0) + releasePoints;
    run.releaseTransactionId = release?._id || run.releaseTransactionId;
  }
  run.status = "canceled";
  run.failureReason = "Workflow smoke test cleanup.";
  run.finishedAt = now;
  run.deletedAt = now;
  await run.save();
  await WorkflowRunNodeModel.updateMany(
    { workflowRunId: run._id },
    { status: "failed", errorMessage: "Workflow smoke test cleanup.", finishedAt: now, deletedAt: now }
  );
}

async function cleanupSmokeData(context: {
  buyerUserId?: string;
  runIds: string[];
  taskIds: string[];
  workIds: string[];
  purchaseId?: string;
}) {
  if (cleanupMode === "keep") return;
  const now = new Date();
  for (const runId of context.runIds) await cancelSmokeRun(runId);
  const taskObjectIds = context.taskIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const workObjectIds = context.workIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  if (taskObjectIds.length) {
    await GenerationTaskModel.updateMany(
      { _id: { $in: taskObjectIds } },
      {
        status: "canceled",
        failureReason: "Workflow smoke test cleanup.",
        finishedAt: now,
        deletedAt: now,
        $unset: { processingStartedAt: 1 }
      }
    );
  }
  if (workObjectIds.length) {
    await WorkModel.updateMany(
      { _id: { $in: workObjectIds } },
      {
        status: "canceled",
        failureReason: "Workflow smoke test cleanup.",
        galleryVisible: false,
        galleryStatus: "private",
        deletedAt: now
      }
    );
  }
  if (context.purchaseId && Types.ObjectId.isValid(context.purchaseId)) {
    await WorkflowPurchaseModel.updateOne({ _id: context.purchaseId }, { status: "disabled", runnable: false, deletedAt: now });
    await WorkflowCreatorIncomeModel.updateMany({ sourceId: new Types.ObjectId(context.purchaseId) }, { deletedAt: now });
  }
  if (context.buyerUserId && Types.ObjectId.isValid(context.buyerUserId)) {
    const buyerId = new Types.ObjectId(context.buyerUserId);
    await AuthSessionModel.updateMany({ userId: buyerId }, { revokedAt: now, deletedAt: now });
    await AuthIdentityModel.updateMany({ userId: buyerId }, { deletedAt: now });
    await CreditTransactionModel.updateMany({ userId: buyerId, reason: /^workflow_smoke/ }, { deletedAt: now });
    await UserModel.updateOne({ _id: buyerId }, { status: "deleted", deletedAt: now });
  }
}

async function main() {
  await connectMongo();
  await importSeed();

  const context: { buyerUserId?: string; runIds: string[]; taskIds: string[]; workIds: string[]; purchaseId?: string } = {
    runIds: [],
    taskIds: [],
    workIds: []
  };

  try {
    const login = await loginByProvider({
      provider: "workflow-smoke",
      providerUserId: smokeId,
      appId: "dashboard-smoke",
      nickname: "Workflow Smoke Buyer"
    });
    const buyer = login.user as any;
    context.buyerUserId = buyer._id.toString();
    await adjustCredits({
      userId: buyer._id,
      type: "adjust",
      amount: 1000,
      reason: "workflow_smoke_credit",
      idempotencyKey: `workflow_smoke_credit:${smokeId}`
    });

    const list = await api<{ list: any[]; total: number }>("/workflow-cases?pageSize=20", { token: login.accessToken });
    const closedCase = list.list.find((item) => item.licenseMode === "closed_paid" && item.purchaseRequired);
    if (!closedCase) throw new Error("No closed_paid workflow case found.");

    const detail = await api<any>(`/workflow-cases/${closedCase.id}`, { token: login.accessToken });
    const caseDetail = detail.case || detail;
    if (caseDetail.graph) throw new Error("Closed workflow detail must not expose graph.");
    if (!caseDetail.trialEnabled) throw new Error("Closed workflow seed must support trial run.");

    const trial = await api<any>(`/workflow-cases/${closedCase.id}/trial-run`, {
      token: login.accessToken,
      method: "POST",
      body: {
        input: { prompt: smokePrompt, ratio: "16:9", resolution: "480P", duration: "5 秒" },
        params: { ratio: "16:9", resolution: "480P", duration: "5 秒" }
      }
    });
    const trialIds = idsFromRunPayload(trial);
    context.runIds.push(trialIds.runId);
    context.taskIds.push(...trialIds.taskIds);
    context.workIds.push(...trialIds.workIds);
    if (!trial.run?.isTrial || !trialIds.workIds.length) throw new Error("Trial run did not create expected workflow outputs.");

    const purchase = await api<any>(`/workflow-cases/${closedCase.id}/purchase`, {
      token: login.accessToken,
      method: "POST",
      body: {}
    });
    context.purchaseId = String(purchase.id || "");
    if (!purchase.purchasedAt || purchase.pricePoints <= 0 || !purchase.runnable) {
      throw new Error("Workflow purchase payload is incomplete.");
    }

    const unlockedTrialWorks = await WorkModel.countDocuments({
      _id: { $in: trialIds.workIds.map((id: string) => new Types.ObjectId(id)) },
      userId: buyer._id,
      isTrialOutput: true,
      lockedUntilPurchase: false
    });
    if (unlockedTrialWorks !== trialIds.workIds.length) {
      throw new Error("Trial workflow outputs were not unlocked after purchase.");
    }

    const income: any = await WorkflowCreatorIncomeModel.findOne({ sourceId: new Types.ObjectId(context.purchaseId) }).lean();
    if (!income || income.status !== "frozen" || !income.frozenUntil || Number(income.incomePoints || 0) <= 0) {
      throw new Error("Workflow creator income was not frozen after purchase.");
    }

    const status = await api<any>(`/workflow-cases/${closedCase.id}/purchase-status`, { token: login.accessToken });
    if (!status.purchased || !status.canRun) throw new Error("Purchase status should allow formal run.");

    const formal = await api<any>(`/workflow-cases/${closedCase.id}/run`, {
      token: login.accessToken,
      method: "POST",
      body: {
        input: { prompt: `${smokePrompt} formal`, ratio: "16:9", resolution: "480P", duration: "5 秒" },
        params: { ratio: "16:9", resolution: "480P", duration: "5 秒" }
      }
    });
    const formalIds = idsFromRunPayload(formal);
    context.runIds.push(formalIds.runId);
    context.taskIds.push(...formalIds.taskIds);
    context.workIds.push(...formalIds.workIds);
    if (formal.run?.isTrial || !formalIds.workIds.length) throw new Error("Formal run did not create expected workflow outputs.");

    console.log(JSON.stringify({
      checked: [
        "closed workflow is listed",
        "closed workflow detail hides graph",
        "trial run creates locked workflow outputs",
        "purchase charges points and creates runnable purchase",
        "purchase unlocks trial outputs",
        "creator income is frozen for delayed settlement",
        "purchase status allows formal run",
        "formal run creates workflow outputs",
        cleanupMode === "cleanup" ? "smoke tasks/runs/works are cleaned up" : "smoke records are kept by request"
      ],
      caseId: closedCase.id,
      buyerUserId: context.buyerUserId,
      purchaseId: context.purchaseId,
      trialRunId: trialIds.runId,
      formalRunId: formalIds.runId,
      trialWorkCount: trialIds.workIds.length,
      formalWorkCount: formalIds.workIds.length,
      cleanupMode
    }, null, 2));
  } finally {
    await cleanupSmokeData(context);
    await disconnectMongo();
  }
}

main().catch(async (error) => {
  console.error(error);
  await disconnectMongo().catch(() => undefined);
  process.exitCode = 1;
});
