import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { DEFAULT_AUTHOR_NAME } from "../src/config/business.js";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { WorkModel } from "../src/models/index.js";
import { upsertWorkShareSnapshot } from "../src/services/work-share.service.js";

const recoveredEntrySchema = z.object({
  ticket: z.string().trim().min(8).max(128),
  workId: z.string().trim().min(1).optional(),
  payload: z.record(z.unknown())
});

function stringifyObjectIds(ids: unknown[] | undefined) {
  return (ids || []).map((id: any) => String(id?._id || id));
}

function currentWorkPayload(work: any) {
  const contentType = work.contentType || work.type || "image";
  return {
    id: String(work._id || work.id),
    generationTaskId: work.generationTaskId ? String(work.generationTaskId) : undefined,
    toolKey: work.toolKey || "",
    title: work.title || "",
    prompt: work.prompt || "",
    params: work.params || {},
    modeKey: work.modeKey || work.params?.modeKey,
    inputAssetIds: stringifyObjectIds(work.inputAssetIds),
    inputAssets: work.inputAssets || {},
    quoteId: work.quoteId ? String(work.quoteId) : undefined,
    channelOfferId: work.channelOfferId ? String(work.channelOfferId) : undefined,
    type: contentType,
    contentType,
    resultUrls: work.resultUrls || [],
    coverUrl: work.coverUrl || "",
    status: work.status || "queued",
    failureReason: work.failureReason || "",
    downloadEnabled: work.downloadEnabled !== false,
    shareTicket: work.shareTicket,
    galleryVisible: Boolean(work.galleryVisible),
    galleryStatus: work.galleryStatus || "private",
    galleryTitle: work.galleryTitle || work.title || "",
    gallerySummary: work.gallerySummary || "",
    galleryPublishedAt: work.galleryPublishedAt,
    galleryFeatured: Boolean(work.galleryFeatured),
    gallerySort: work.gallerySort ?? 0,
    isTrialOutput: Boolean(work.isTrialOutput),
    lockedUntilPurchase: Boolean(work.lockedUntilPurchase),
    isIntermediateOutput: Boolean(work.isIntermediateOutput),
    viewCount: work.viewCount ?? 0,
    likeCount: work.likeCount ?? 0,
    favorited: false,
    createdAt: work.createdAt,
    updatedAt: work.updatedAt,
    author: {
      nickname: work.userId?.nickname || DEFAULT_AUTHOR_NAME,
      avatarUrl: work.userId?.avatarUrl || ""
    }
  };
}

async function backfillCurrentWorks() {
  const works = await WorkModel.find({
    shareTicket: { $type: "string", $ne: "" },
    status: "success"
  }).populate("userId", "nickname avatarUrl").lean();
  for (const work of works) {
    await upsertWorkShareSnapshot({
      ticket: String(work.shareTicket),
      workId: String(work._id),
      payload: currentWorkPayload(work),
      source: "current_work"
    });
  }
  return works.length;
}

async function importRecoveredHistory(filePath: string) {
  const raw = (await readFile(resolve(filePath), "utf8")).replace(/^\uFEFF/, "");
  const input = z.array(recoveredEntrySchema).parse(JSON.parse(raw));
  for (const entry of input) {
    await upsertWorkShareSnapshot({
      ticket: entry.ticket,
      workId: entry.workId || String(entry.payload.id || ""),
      payload: entry.payload,
      source: "recovered_history"
    });
  }
  return input.length;
}

const args = process.argv.slice(2);
const inputFile = args.find((arg) => !arg.startsWith("--"));

await connectMongo();
try {
  const current = args.includes("--backfill-current") ? await backfillCurrentWorks() : 0;
  const recovered = inputFile ? await importRecoveredHistory(inputFile) : 0;
  if (!current && !recovered) {
    throw new Error("Use --backfill-current and/or provide a recovered share snapshot JSON file.");
  }
  console.log(JSON.stringify({ current, recovered }, null, 2));
} finally {
  await disconnectMongo();
}
