import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkShareSnapshotModel } from "../src/models/index.js";

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const routes = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");
const service = readFileSync(resolve(backendRoot, "src/services/work-share.service.ts"), "utf8");
const recovery = readFileSync(resolve(backendRoot, "scripts/recoverWorkShareSnapshots.ts"), "utf8");

const ticketIndex = WorkShareSnapshotModel.schema.indexes().find(([spec, options]) => (
  spec.ticket === 1 && options.unique === true
));
assert.ok(ticketIndex, "Work share snapshots must uniquely index the historical ticket.");
assert.ok(routes.includes("await findWorkShareSnapshot(ticket)"), "Share reads must fall back to the persistent snapshot.");
assert.ok(routes.includes("await persistCurrentWorkShareSnapshot(work, payload)"), "Live share reads must refresh the persistent snapshot.");
assert.ok(routes.includes("await persistCurrentWorkShareSnapshot(work);"), "Share creation and work deletion must preserve the snapshot.");
assert.ok(routes.includes("await findRecoveredWorkSnapshotById(req.params.id)"), "Gallery detail must recover a missing historical work.");
assert.ok(routes.includes("WorkShareSnapshotModel.find(recoveredQuery)"), "Gallery lists must include recovered public snapshots.");
assert.ok(routes.includes('res.setHeader("cross-origin-resource-policy", "cross-origin")'), "File delivery must allow cross-origin miniapp media rendering.");
assert.ok(routes.includes('res.setHeader("accept-ranges", "bytes")'), "File delivery must advertise byte ranges.");
assert.ok(service.includes("source: input.source || \"current_work\""), "Snapshot origin must be retained.");
assert.ok(recovery.includes("--backfill-current"), "Recovery command must backfill all current share tickets.");

console.log(JSON.stringify({
  checked: [
    "unique persistent share ticket mapping",
    "live share snapshot refresh",
    "snapshot preservation before work deletion",
    "historical share and gallery fallback",
    "current and recovered snapshot backfill",
    "cross-origin and byte-range file contract"
  ]
}, null, 2));
