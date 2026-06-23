import { Types } from "mongoose";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import {
  AuthIdentityModel,
  AuthSessionModel,
  WorkflowManifestModel,
  WorkflowModel,
  UserModel
} from "../src/models/index.js";
import { loginByProvider } from "../src/services/auth.service.js";
import { importSeed } from "../src/services/seed.service.js";

const apiBase = (process.env.WORKFLOW_ACCESS_SMOKE_API_BASE || "http://127.0.0.1:31087/api/v1").replace(/\/+$/, "");
const smokeId = `workflow-access-smoke-${Date.now()}`;
const cleanupMode = process.env.WORKFLOW_ACCESS_SMOKE_KEEP_RECORDS === "1" ? "keep" : "cleanup";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  message?: string;
  code?: string | number;
};

type SmokeContext = {
  userId?: string;
  workflowIds: string[];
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
      "x-client-version": "workflow-access-smoke",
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

const sensitiveFragments = [
  "apikey",
  "apisecret",
  "accesskey",
  "secret",
  "password",
  "authorization",
  "cookie",
  "providerconfig",
  "providerkey",
  "newapimodel",
  "newapiprovider",
  "upstreamrequesttemplate",
  "requesttemplate",
  "internalcost",
  "baseurl",
  "endpoint",
  "rawcreateresponse",
  "rawstatusresponse",
  "costpoints",
  "pricepoints",
  "data:image/",
  "data:video/"
];

function assertNoSensitiveManifest(manifest: unknown, label: string) {
  const serialized = JSON.stringify(manifest || {}).toLowerCase().replace(/[^a-z0-9/:.]+/g, "");
  const leaked = sensitiveFragments.find((fragment) => serialized.includes(fragment));
  if (leaked) {
    throw new Error(`${label} contains forbidden .seeflow sensitive fragment: ${leaked}`);
  }
}

function assertWorkflowGraphVisible(caseDetail: any, label: string) {
  if (!caseDetail?.graph || !Array.isArray(caseDetail.graph.nodes) || !caseDetail.graph.nodes.length) {
    throw new Error(`${label} must expose a non-empty public graph.`);
  }
}

function assertWorkflowGraphHidden(caseDetail: any, label: string) {
  if (caseDetail?.graph) {
    throw new Error(`${label} must not expose workflow graph.`);
  }
}

function poisonedManifestFrom(manifest: any) {
  return {
    ...manifest,
    graph: {
      ...(manifest?.graph || {}),
      providerConfig: { apiKey: "must-not-survive" },
      nodes: [
        ...((manifest?.graph?.nodes || []) as any[]),
        {
          id: "smoke-sensitive-node",
          type: "ai_tool",
          data: {
            prompt: "合法公开提示词",
            apiKey: "must-not-survive",
            providerKey: "must-not-survive",
            internalCost: 999,
            upstreamRequestTemplate: { baseUrl: "https://secret.example.com", endpoint: "/v1/secret" },
            binaryPreview: "data:image/png;base64,AAAA"
          }
        }
      ]
    },
    assets: [
      { url: "https://sf-oss.sidcloud.cn/public/workflow-smoke.png", apiSecret: "must-not-survive" },
      { dataUrl: "data:image/png;base64,AAAA" }
    ]
  };
}

async function cleanupSmokeData(context: SmokeContext) {
  if (cleanupMode === "keep") return;
  const now = new Date();
  const workflowObjectIds = context.workflowIds.filter(Types.ObjectId.isValid).map((id) => new Types.ObjectId(id));
  if (workflowObjectIds.length) {
    await WorkflowModel.updateMany(
      { _id: { $in: workflowObjectIds } },
      { status: "archived", deletedAt: now }
    );
    await WorkflowManifestModel.updateMany(
      { workflowId: { $in: workflowObjectIds } },
      { deletedAt: now }
    );
  }
  if (context.userId && Types.ObjectId.isValid(context.userId)) {
    const userId = new Types.ObjectId(context.userId);
    await WorkflowManifestModel.updateMany({ userId }, { deletedAt: now });
    await AuthSessionModel.updateMany({ userId }, { revokedAt: now, deletedAt: now });
    await AuthIdentityModel.updateMany({ userId }, { deletedAt: now });
    await UserModel.updateOne({ _id: userId }, { status: "deleted", deletedAt: now });
  }
}

async function main() {
  await connectMongo();
  await importSeed();

  const context: SmokeContext = { workflowIds: [] };
  try {
    const login = await loginByProvider({
      provider: "workflow-access-smoke",
      providerUserId: smokeId,
      appId: "dashboard-smoke",
      nickname: "Workflow Access Smoke"
    });
    context.userId = String((login.user as any)._id);

    const cases = await api<{ list: any[]; total: number }>("/workflow-cases?pageSize=50", { token: login.accessToken });
    const openCase = cases.payload.data.list.find((item) => item.licenseMode === "open_free");
    const closedCase = cases.payload.data.list.find((item) => item.licenseMode === "closed_paid");
    if (!openCase) throw new Error("No open_free workflow case found.");
    if (!closedCase) throw new Error("No closed_paid workflow case found.");

    const openDetailResponse = await api<any>(`/workflow-cases/${openCase.id}`, { token: login.accessToken });
    const openDetail = openDetailResponse.payload.data.case || openDetailResponse.payload.data;
    assertWorkflowGraphVisible(openDetail, "open_free workflow detail");
    if (!openDetail.allowClone || !openDetail.allowExport) {
      throw new Error("open_free workflow detail must allow clone and export.");
    }

    const closedDetailResponse = await api<any>(`/workflow-cases/${closedCase.id}`, { token: login.accessToken });
    const closedDetail = closedDetailResponse.payload.data.case || closedDetailResponse.payload.data;
    assertWorkflowGraphHidden(closedDetail, "closed_paid workflow detail");
    if (closedDetail.allowClone || closedDetail.allowExport) {
      throw new Error("closed_paid workflow detail must not allow clone or export.");
    }

    const exportResponse = await api<any>(`/workflow-cases/${openCase.id}/export`, { token: login.accessToken });
    const openManifest = exportResponse.payload.data;
    assertWorkflowGraphVisible(openManifest, "open_free .seeflow export");
    assertNoSensitiveManifest(openManifest, "open_free .seeflow export");

    const cloneResponse = await api<any>(`/workflow-cases/${openCase.id}/clone`, {
      token: login.accessToken,
      method: "POST",
      body: {}
    });
    const clonedWorkflow = cloneResponse.payload.data;
    context.workflowIds.push(String(clonedWorkflow.id || ""));
    if (!clonedWorkflow.id || clonedWorkflow.isImportedFromSeeflow) {
      throw new Error("Open workflow clone did not create the expected private draft.");
    }

    const ownExportResponse = await api<any>(`/workflows/${clonedWorkflow.id}/export`, { token: login.accessToken });
    assertNoSensitiveManifest(ownExportResponse.payload.data, "own workflow .seeflow export");

    const importResponse = await api<any>("/workflows/import", {
      token: login.accessToken,
      method: "POST",
      body: {
        title: "Workflow Access Smoke Import",
        manifest: poisonedManifestFrom(openManifest)
      }
    });
    const importedWorkflow = importResponse.payload.data;
    context.workflowIds.push(String(importedWorkflow.id || ""));
    if (!importedWorkflow.id || !importedWorkflow.isImportedFromSeeflow) {
      throw new Error(".seeflow import did not create an imported private draft.");
    }
    const importedRecord: any = await WorkflowModel.findOne({ _id: importedWorkflow.id, userId: (login.user as any)._id }).lean();
    if (!importedRecord || importedRecord.status !== "draft") {
      throw new Error(".seeflow import must create a private draft workflow.");
    }
    assertNoSensitiveManifest(importedRecord.graph, "imported workflow graph");

    const closedExport = await api<any>(`/workflow-cases/${closedCase.id}/export`, { token: login.accessToken, allowFailure: true });
    if (closedExport.status < 400) {
      throw new Error("closed workflow case export must be rejected.");
    }
    const closedClone = await api<any>(`/workflow-cases/${closedCase.id}/clone`, {
      token: login.accessToken,
      method: "POST",
      body: {},
      allowFailure: true
    });
    if (closedClone.status < 400) {
      throw new Error("closed workflow case clone must be rejected.");
    }

    console.log(JSON.stringify({
      checked: [
        "open workflow detail exposes public graph",
        "closed workflow detail hides graph and clone/export flags",
        "open workflow case exports sanitized .seeflow",
        "open workflow case clones to private draft",
        "own workflow export remains sanitized",
        ".seeflow import creates sanitized private draft",
        "closed workflow export is rejected",
        "closed workflow clone is rejected",
        cleanupMode === "cleanup" ? "smoke workflows, manifests and user are cleaned up" : "smoke records are kept by request"
      ],
      openCaseId: openCase.id,
      closedCaseId: closedCase.id,
      clonedWorkflowId: clonedWorkflow.id,
      importedWorkflowId: importedWorkflow.id,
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
