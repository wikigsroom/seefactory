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
  WorkflowModel,
  WorkflowPurchaseModel,
  WorkflowRunModel,
  WorkflowRunNodeModel,
  WorkflowVersionModel
} from "../src/models/index.js";
import { loginByProvider } from "../src/services/auth.service.js";
import { adjustCredits, releaseFrozenCredits } from "../src/services/credit.service.js";
import { importSeed } from "../src/services/seed.service.js";

const apiBase = (process.env.WORKFLOW_LIFECYCLE_SMOKE_API_BASE || "http://127.0.0.1:31087/api/v1").replace(/\/+$/, "");
const smokeId = `workflow-lifecycle-smoke-${Date.now()}`;
const smokePrompt = `seeFactory workflow lifecycle smoke ${new Date().toISOString()}`;
const cleanupMode = process.env.WORKFLOW_LIFECYCLE_SMOKE_KEEP_RECORDS === "1" ? "keep" : "cleanup";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  message?: string;
  code?: string | number;
};

type SmokeContext = {
  userIds: string[];
  workflowIds: string[];
  workflowVersionIds: string[];
  caseContentIds: string[];
  runIds: string[];
  taskIds: string[];
  workIds: string[];
  purchaseIds: string[];
};

async function api<T>(
  path: string,
  options: { token?: string; method?: string; body?: unknown; allowFailure?: boolean } = {}
) {
  const response = await fetch(`${apiBase}${path}`, {
    method: options.method || "GET",
    headers: {
      "content-type": "application/json",
      "x-client-runtime": "h5-google",
      "x-client-version": "workflow-lifecycle-smoke",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const payload = await response.json().catch(() => ({})) as ApiEnvelope<T>;
  if (!options.allowFailure && (!response.ok || payload.success === false)) {
    throw new Error(`${options.method || "GET"} ${path} failed: ${response.status} ${payload.message || payload.code || ""}`);
  }
  return { status: response.status, payload };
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
      reason: "workflow_lifecycle_smoke_cleanup",
      relatedId: run._id,
      idempotencyKey: `workflow_lifecycle_smoke_release:${run._id.toString()}`
    });
    run.releasedPoints = Number(run.releasedPoints || 0) + releasePoints;
    run.releaseTransactionId = release?._id || run.releaseTransactionId;
  }
  run.status = "canceled";
  run.failureReason = "Workflow lifecycle smoke cleanup.";
  run.finishedAt = now;
  run.deletedAt = now;
  await run.save();
  await WorkflowRunNodeModel.updateMany(
    { workflowRunId: run._id },
    { status: "failed", errorMessage: "Workflow lifecycle smoke cleanup.", finishedAt: now, deletedAt: now }
  );
}

async function cleanupSmokeData(context: SmokeContext) {
  if (cleanupMode === "keep") return;
  const now = new Date();
  for (const runId of context.runIds) await cancelSmokeRun(runId);
  const taskObjectIds = context.taskIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const workObjectIds = context.workIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const caseObjectIds = context.caseContentIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const versionObjectIds = context.workflowVersionIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const workflowObjectIds = context.workflowIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const purchaseObjectIds = context.purchaseIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  const userObjectIds = context.userIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));

  if (taskObjectIds.length) {
    await GenerationTaskModel.updateMany(
      { _id: { $in: taskObjectIds } },
      {
        status: "canceled",
        failureReason: "Workflow lifecycle smoke cleanup.",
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
        failureReason: "Workflow lifecycle smoke cleanup.",
        galleryVisible: false,
        galleryStatus: "private",
        deletedAt: now
      }
    );
  }
  if (caseObjectIds.length) await CaseContentModel.updateMany({ _id: { $in: caseObjectIds } }, { public: false, visibility: "hidden", listingStatus: "hidden", deletedAt: now });
  if (versionObjectIds.length) await WorkflowVersionModel.updateMany({ _id: { $in: versionObjectIds } }, { visibility: "hidden", versionStatus: "hidden", deletedAt: now });
  if (workflowObjectIds.length) await WorkflowModel.updateMany({ _id: { $in: workflowObjectIds } }, { status: "archived", deletedAt: now });
  if (purchaseObjectIds.length) {
    await WorkflowPurchaseModel.updateMany({ _id: { $in: purchaseObjectIds } }, { status: "disabled", runnable: false, deletedAt: now });
    await WorkflowCreatorIncomeModel.updateMany({ sourceId: { $in: purchaseObjectIds } }, { deletedAt: now });
  }
  if (userObjectIds.length) {
    await AuthSessionModel.updateMany({ userId: { $in: userObjectIds } }, { revokedAt: now, deletedAt: now });
    await AuthIdentityModel.updateMany({ userId: { $in: userObjectIds } }, { deletedAt: now });
    await CreditTransactionModel.updateMany({ userId: { $in: userObjectIds }, reason: /^workflow_lifecycle_smoke/ }, { deletedAt: now });
    await UserModel.updateMany({ _id: { $in: userObjectIds } }, { status: "deleted", deletedAt: now });
  }
}

async function createClosedWorkflowCase(authorUserId: Types.ObjectId, context: SmokeContext) {
  const seedCase: any = await CaseContentModel.findOne({
    caseType: "workflow",
    licenseMode: "closed_paid",
    deletedAt: null
  }).lean();
  if (!seedCase?.workflowVersionId) throw new Error("No seed closed_paid workflow case found.");
  const seedVersion: any = await WorkflowVersionModel.findById(seedCase.workflowVersionId).lean();
  if (!seedVersion?.graph) throw new Error("Seed closed_paid workflow version is missing graph.");

  const workflow: any = await WorkflowModel.create({
    userId: authorUserId,
    title: `Lifecycle Smoke Workflow ${smokeId}`,
    description: "Temporary closed workflow used by lifecycle smoke.",
    coverUrl: seedCase.coverUrl || "",
    graph: seedVersion.graph,
    editorMode: seedVersion.editorMode || "linear",
    status: "published"
  });
  context.workflowIds.push(workflow._id.toString());

  const version: any = await WorkflowVersionModel.create({
    workflowId: workflow._id,
    userId: authorUserId,
    version: 1,
    title: workflow.title,
    summary: seedCase.summary || "Temporary lifecycle smoke workflow.",
    coverUrl: seedCase.coverUrl || "",
    tags: ["smoke", "workflow-lifecycle"],
    category: seedCase.category || "video",
    graph: seedVersion.graph,
    runForm: seedVersion.runForm || {},
    licenseMode: "closed_paid",
    pricePoints: 7,
    allowClone: false,
    allowExport: false,
    purchaseRequired: true,
    commissionRate: 0.15,
    editorMode: seedVersion.editorMode || "linear",
    visibility: "listed",
    versionStatus: "active",
    trialEnabled: false,
    trialLimitPerUser: 0,
    priceLockedAt: new Date(),
    publishAgreementAcceptedAt: new Date()
  });
  context.workflowVersionIds.push(version._id.toString());
  workflow.latestVersionId = version._id;
  await workflow.save();

  const caseContent: any = await CaseContentModel.create({
    caseType: "workflow",
    title: workflow.title,
    coverUrl: seedCase.coverUrl || "",
    summary: seedCase.summary || "Temporary lifecycle smoke workflow.",
    tags: ["smoke", "workflow-lifecycle"],
    category: seedCase.category || "video",
    sourceId: workflow._id,
    sourceVersionId: version._id,
    workflowVersionId: version._id,
    creatorUserId: authorUserId,
    licenseMode: "closed_paid",
    pricePoints: 7,
    purchaseRequired: true,
    allowClone: false,
    allowExport: false,
    commissionRate: 0.15,
    trialEnabled: false,
    trialLimitPerUser: 0,
    visibility: "listed",
    listingStatus: "listed",
    public: true,
    featured: false,
    sort: 0
  });
  context.caseContentIds.push(caseContent._id.toString());
  return { caseContent, version };
}

function runBody(label: string) {
  return {
    input: {
      prompt: `${smokePrompt} ${label}`,
      ratio: "16:9",
      resolution: "480P"
    },
    params: {
      ratio: "16:9",
      resolution: "480P"
    }
  };
}

async function assertPurchasedRun(caseId: string, token: string, label: string, context: SmokeContext) {
  const result = await api<any>(`/workflow-cases/${caseId}/run`, {
    token,
    method: "POST",
    body: runBody(label)
  });
  const ids = idsFromRunPayload(result.payload.data);
  context.runIds.push(ids.runId);
  context.taskIds.push(...ids.taskIds);
  context.workIds.push(...ids.workIds);
  if (result.payload.data.run?.isTrial || !ids.workIds.length) {
    throw new Error(`${label} did not create expected formal workflow outputs.`);
  }
  return ids;
}

async function main() {
  await connectMongo();
  await importSeed();

  const context: SmokeContext = {
    userIds: [],
    workflowIds: [],
    workflowVersionIds: [],
    caseContentIds: [],
    runIds: [],
    taskIds: [],
    workIds: [],
    purchaseIds: []
  };

  try {
    const authorLogin = await loginByProvider({
      provider: "workflow-lifecycle-smoke",
      providerUserId: `${smokeId}-author`,
      appId: "dashboard-smoke",
      nickname: "Workflow Lifecycle Author"
    });
    const buyerLogin = await loginByProvider({
      provider: "workflow-lifecycle-smoke",
      providerUserId: `${smokeId}-buyer`,
      appId: "dashboard-smoke",
      nickname: "Workflow Lifecycle Buyer"
    });
    const lateBuyerLogin = await loginByProvider({
      provider: "workflow-lifecycle-smoke",
      providerUserId: `${smokeId}-late-buyer`,
      appId: "dashboard-smoke",
      nickname: "Workflow Lifecycle Late Buyer"
    });
    const author = authorLogin.user as any;
    const buyer = buyerLogin.user as any;
    const lateBuyer = lateBuyerLogin.user as any;
    context.userIds.push(author._id.toString(), buyer._id.toString(), lateBuyer._id.toString());

    await adjustCredits({
      userId: buyer._id,
      type: "adjust",
      amount: 1000,
      reason: "workflow_lifecycle_smoke_credit",
      idempotencyKey: `workflow_lifecycle_smoke_credit:${smokeId}:buyer`
    });
    await adjustCredits({
      userId: lateBuyer._id,
      type: "adjust",
      amount: 1000,
      reason: "workflow_lifecycle_smoke_credit",
      idempotencyKey: `workflow_lifecycle_smoke_credit:${smokeId}:late-buyer`
    });

    const { caseContent, version } = await createClosedWorkflowCase(author._id, context);
    const caseId = caseContent._id.toString();

    const purchaseResponse = await api<any>(`/workflow-cases/${caseId}/purchase`, {
      token: buyerLogin.accessToken,
      method: "POST",
      body: {}
    });
    const purchase = purchaseResponse.payload.data;
    context.purchaseIds.push(String(purchase.id || ""));
    if (!purchase.purchasedAt || !purchase.canRun || purchase.workflowVersionId !== version._id.toString()) {
      throw new Error("Initial workflow purchase did not create runnable entitlement.");
    }

    await api<any>(`/workflow-cases/${caseId}/hide`, {
      token: authorLogin.accessToken,
      method: "POST",
      body: {}
    });
    const hiddenStatus = await api<any>(`/workflow-cases/${caseId}/purchase-status`, { token: buyerLogin.accessToken });
    if (!hiddenStatus.payload.data.purchased || !hiddenStatus.payload.data.canRun || hiddenStatus.payload.data.visibility !== "hidden") {
      throw new Error("Purchased workflow must remain runnable after author hide.");
    }
    const hiddenPurchaseList = await api<{ list: any[] }>(`/workflow-purchases?pageSize=30`, { token: buyerLogin.accessToken });
    const hiddenPurchase = hiddenPurchaseList.payload.data.list.find((item: any) => item.id === purchase.id);
    if (!hiddenPurchase || !hiddenPurchase.canRun || hiddenPurchase.case?.graph || hiddenPurchase.version?.graph) {
      throw new Error("Purchased template library must retain graphless runnable entitlement after author hide.");
    }
    if (!hiddenPurchase.creator?.nickname || hiddenPurchase.versionLabel !== "v1" || hiddenPurchase.purchasedVersion?.id !== version._id.toString()) {
      throw new Error("Purchased template library must include creator and purchased version display fields.");
    }
    const latePurchaseAfterHide = await api<any>(`/workflow-cases/${caseId}/purchase`, {
      token: lateBuyerLogin.accessToken,
      method: "POST",
      body: {},
      allowFailure: true
    });
    if (latePurchaseAfterHide.status < 400) {
      throw new Error("Hidden workflow must reject new purchases.");
    }
    await assertPurchasedRun(caseId, buyerLogin.accessToken, "after-hide", context);
    const afterRunPurchaseList = await api<{ list: any[] }>(`/workflow-purchases?pageSize=30`, { token: buyerLogin.accessToken });
    const afterRunPurchase = afterRunPurchaseList.payload.data.list.find((item: any) => item.id === purchase.id);
    if (!afterRunPurchase?.lastRunAt || !afterRunPurchase.lastRun?.id || !afterRunPurchase.lastRunStatus) {
      throw new Error("Purchased template library must include latest workflow run display fields.");
    }

    await api<any>(`/workflow-cases/${caseId}/delete`, {
      token: authorLogin.accessToken,
      method: "POST",
      body: {}
    });
    const deletedStatus = await api<any>(`/workflow-cases/${caseId}/purchase-status`, { token: buyerLogin.accessToken });
    if (!deletedStatus.payload.data.purchased || !deletedStatus.payload.data.canRun || !deletedStatus.payload.data.deletedByAuthorAt) {
      throw new Error("Purchased workflow must remain runnable after author delete.");
    }
    const latePurchaseAfterDelete = await api<any>(`/workflow-cases/${caseId}/purchase`, {
      token: lateBuyerLogin.accessToken,
      method: "POST",
      body: {},
      allowFailure: true
    });
    if (latePurchaseAfterDelete.status < 400) {
      throw new Error("Author-deleted workflow must reject new purchases.");
    }
    await assertPurchasedRun(caseId, buyerLogin.accessToken, "after-delete", context);

    await CaseContentModel.updateOne(
      { _id: caseContent._id },
      {
        visibility: "disabled",
        listingStatus: "disabled",
        public: false,
        disabledReason: "Lifecycle smoke disabled by governance"
      }
    );
    await WorkflowVersionModel.updateOne(
      { _id: version._id },
      {
        visibility: "disabled",
        versionStatus: "disabled",
        disabledReason: "Lifecycle smoke disabled by governance"
      }
    );
    const disabledStatus = await api<any>(`/workflow-cases/${caseId}/purchase-status`, { token: buyerLogin.accessToken });
    if (!disabledStatus.payload.data.purchased || disabledStatus.payload.data.canRun || !disabledStatus.payload.data.disabled) {
      throw new Error("Disabled purchased workflow must keep purchase but block running.");
    }
    const disabledRun = await api<any>(`/workflow-cases/${caseId}/run`, {
      token: buyerLogin.accessToken,
      method: "POST",
      body: runBody("after-disable"),
      allowFailure: true
    });
    if (disabledRun.status < 400) {
      throw new Error("Disabled purchased workflow must reject formal run.");
    }
    const purchaseRecord = await WorkflowPurchaseModel.findOne({ _id: purchase.id, deletedAt: null }).lean();
    const incomeRecord = await WorkflowCreatorIncomeModel.findOne({ sourceId: purchase.id, deletedAt: null }).lean();
    if (!purchaseRecord || !incomeRecord) {
      throw new Error("Governance disabled workflow must retain purchase and creator income records.");
    }

    console.log(JSON.stringify({
      checked: [
        "author-owned closed workflow case is created for lifecycle smoke",
        "buyer purchases closed workflow entitlement",
        "author hide stops new purchases but keeps buyer entitlement runnable",
        "purchased template library keeps graphless runnable hidden entitlement",
        "buyer can run hidden purchased workflow",
        "author delete stops new purchases but keeps buyer entitlement runnable",
        "buyer can run author-deleted purchased workflow",
        "governance disabled workflow keeps purchase and income records",
        "governance disabled workflow blocks purchased run",
        cleanupMode === "cleanup" ? "smoke users, workflows, purchases, runs and works are cleaned up" : "smoke records are kept by request"
      ],
      caseId,
      workflowVersionId: version._id.toString(),
      purchaseId: purchase.id,
      runCount: context.runIds.length,
      workCount: context.workIds.length,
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
