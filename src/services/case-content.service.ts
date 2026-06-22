import { Types } from "mongoose";
import { CaseContentModel, PromptCaseModel, WorkModel } from "../models/index.js";

type UnifiedCaseType = "prompt" | "work";
type CaseVisibility = "listed" | "hidden" | "disabled";

function toObjectId(value: unknown): Types.ObjectId | undefined {
  if (!value) return undefined;
  if (value instanceof Types.ObjectId) return value;
  if (typeof value === "object" && "_id" in value) {
    return toObjectId((value as { _id?: unknown })._id);
  }
  const raw = String(value);
  return Types.ObjectId.isValid(raw) ? new Types.ObjectId(raw) : undefined;
}

function sourceIdOf(source: any) {
  return toObjectId(source?._id || source?.id || source);
}

function cleanTags(values: unknown) {
  return Array.isArray(values)
    ? values.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 8)
    : [];
}

function compactSummary(value: unknown, fallback = "") {
  const text = String(value || fallback || "").replace(/\s+/g, " ").trim();
  return text.length > 140 ? `${text.slice(0, 140)}...` : text;
}

function publicState(publiclyListed: boolean): { public: boolean; visibility: CaseVisibility; listingStatus: CaseVisibility } {
  return publiclyListed
    ? { public: true, visibility: "listed", listingStatus: "listed" }
    : { public: false, visibility: "hidden", listingStatus: "hidden" };
}

function isSourceDeleted(source: any) {
  return Boolean(source?.deletedAt);
}

export function promptCaseToCaseContentPayload(promptCase: any) {
  const sourceId = sourceIdOf(promptCase);
  const publiclyListed = promptCase?.public !== false && !isSourceDeleted(promptCase);
  return {
    caseType: "prompt" as const,
    title: promptCase?.title || "提示词案例",
    coverUrl: promptCase?.coverUrl || promptCase?.outputUrl || "",
    summary: compactSummary(promptCase?.summary, promptCase?.prompt || promptCase?.title),
    tags: cleanTags(promptCase?.tags),
    category: promptCase?.category || promptCase?.contentType || "",
    sourceId,
    toolKey: promptCase?.toolKey || "",
    licenseMode: "open_free" as const,
    pricePoints: 0,
    purchaseRequired: false,
    allowClone: true,
    allowExport: false,
    trialEnabled: false,
    trialLimitPerUser: 0,
    ...publicState(publiclyListed),
    prompt: promptCase?.prompt || "",
    params: promptCase?.params || {},
    costPoints: 0,
    featured: false,
    sort: promptCase?.sort ?? 0,
    runCount: promptCase?.useCount ?? 0,
    favoriteCount: 0
  };
}

export function workToCaseContentPayload(work: any) {
  const sourceId = sourceIdOf(work);
  const creatorUserId = toObjectId(work?.userId);
  const contentType = work?.contentType || work?.type || "image";
  const publiclyListed = Boolean(work?.galleryVisible)
    && work?.galleryStatus === "published"
    && work?.status === "success"
    && !work?.lockedUntilPurchase
    && !isSourceDeleted(work);

  return {
    caseType: "work" as const,
    title: work?.galleryTitle || work?.title || "公开作品",
    coverUrl: work?.coverUrl || work?.resultUrls?.[0] || "",
    summary: compactSummary(work?.gallerySummary, work?.prompt || work?.title),
    tags: cleanTags([contentType, work?.toolKey, work?.modeKey || work?.params?.modeKey]),
    category: contentType,
    sourceId,
    sourceVersionId: toObjectId(work?.sourceWorkflowVersionId),
    toolKey: work?.toolKey || "",
    creatorUserId,
    licenseMode: "open_free" as const,
    pricePoints: 0,
    purchaseRequired: false,
    allowClone: false,
    allowExport: false,
    trialEnabled: false,
    trialLimitPerUser: 0,
    ...publicState(publiclyListed),
    prompt: work?.prompt || "",
    params: work?.params || {},
    costPoints: 0,
    featured: Boolean(work?.galleryFeatured),
    sort: work?.gallerySort ?? 0,
    runCount: work?.viewCount ?? 0,
    favoriteCount: work?.likeCount ?? 0
  };
}

async function upsertCaseContent(caseType: UnifiedCaseType, sourceId: Types.ObjectId, payload: Record<string, unknown>) {
  return CaseContentModel.findOneAndUpdate(
    { caseType, sourceId },
    {
      $set: {
        ...payload,
        deletedAt: null,
        deletedBy: null
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

export async function syncPromptCaseContent(promptCase: any) {
  const sourceId = sourceIdOf(promptCase);
  if (!sourceId) return null;
  return upsertCaseContent("prompt", sourceId, promptCaseToCaseContentPayload(promptCase));
}

export async function syncWorkCaseContent(work: any) {
  const sourceId = sourceIdOf(work);
  if (!sourceId) return null;
  return upsertCaseContent("work", sourceId, workToCaseContentPayload(work));
}

export async function syncCaseContentBySource(caseType: UnifiedCaseType, sourceId: unknown) {
  const id = toObjectId(sourceId);
  if (!id) return null;
  if (caseType === "prompt") {
    const promptCase = await PromptCaseModel.findById(id);
    return promptCase ? syncPromptCaseContent(promptCase) : null;
  }
  const work = await WorkModel.findById(id);
  return work ? syncWorkCaseContent(work) : null;
}

export async function hideCaseContentBySource(caseType: UnifiedCaseType, sourceId: unknown, visibility: CaseVisibility = "hidden") {
  const id = toObjectId(sourceId);
  if (!id) return null;
  return CaseContentModel.updateOne(
    { caseType, sourceId: id },
    {
      $set: {
        public: false,
        visibility,
        listingStatus: visibility
      }
    }
  );
}

export async function syncCaseContentSourceState(caseContent: any) {
  const sourceId = toObjectId(caseContent?.sourceId);
  if (!sourceId) return;
  const visibility = String(caseContent?.visibility || caseContent?.listingStatus || "listed");
  const publiclyListed = caseContent?.public !== false
    && visibility === "listed"
    && !caseContent?.deletedAt
    && !caseContent?.deletedByAuthorAt;

  if (caseContent.caseType === "prompt") {
    await PromptCaseModel.updateOne(
      { _id: sourceId },
      {
        $set: {
          title: caseContent.title || "提示词案例",
          coverUrl: caseContent.coverUrl || "",
          outputUrl: caseContent.coverUrl || "",
          toolKey: caseContent.toolKey || "",
          prompt: caseContent.prompt || "",
          params: caseContent.params || {},
          tags: cleanTags(caseContent.tags),
          category: caseContent.category || "",
          public: publiclyListed,
          sort: caseContent.sort ?? 0
        }
      }
    );
  } else if (caseContent.caseType === "work") {
    await WorkModel.updateOne(
      { _id: sourceId },
      {
        $set: {
          galleryVisible: publiclyListed,
          galleryStatus: publiclyListed ? "published" : "hidden",
          galleryTitle: caseContent.title || "公开作品",
          gallerySummary: caseContent.summary || "",
          galleryFeatured: Boolean(caseContent.featured),
          gallerySort: caseContent.sort ?? 0
        }
      }
    );
  }
}

export async function syncUnifiedCaseContents() {
  const promptCases = await PromptCaseModel.find({ deletedAt: null });
  const works = await WorkModel.find({
    galleryStatus: { $in: ["published", "hidden"] },
    status: "success",
    deletedAt: null
  });

  for (const promptCase of promptCases) {
    await syncPromptCaseContent(promptCase);
  }
  for (const work of works) {
    await syncWorkCaseContent(work);
  }

  return {
    promptCases: promptCases.length,
    works: works.length
  };
}
