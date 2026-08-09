import { WorkShareSnapshotModel } from "../models/index.js";

export type WorkShareSnapshotSource = "current_work" | "recovered_history";

export interface WorkShareSnapshotInput {
  ticket: string;
  workId: string;
  payload: Record<string, unknown>;
  source?: WorkShareSnapshotSource;
}

function normalizedTicket(ticket: string) {
  const value = String(ticket || "").trim();
  if (value.length < 8 || value.length > 128) {
    throw new Error("A work share ticket must contain between 8 and 128 characters.");
  }
  return value;
}

export async function upsertWorkShareSnapshot(input: WorkShareSnapshotInput) {
  const ticket = normalizedTicket(input.ticket);
  const workId = String(input.workId || input.payload.id || "").trim();
  if (!workId) throw new Error("A work share snapshot requires a work id.");

  return WorkShareSnapshotModel.findOneAndUpdate(
    { ticket },
    {
      $set: {
        workId,
        payload: {
          ...input.payload,
          id: workId,
          shareTicket: ticket
        },
        source: input.source || "current_work",
        deletedAt: null,
        lastResolvedAt: new Date()
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

export async function findWorkShareSnapshot(ticket: string) {
  return WorkShareSnapshotModel.findOne({
    ticket: normalizedTicket(ticket),
    deletedAt: null
  }).lean();
}

export async function findRecoveredWorkSnapshotById(workId: string) {
  return WorkShareSnapshotModel.findOne({
    workId: String(workId || "").trim(),
    source: "recovered_history",
    deletedAt: null
  }).lean();
}
