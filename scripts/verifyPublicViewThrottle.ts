import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const userRoutesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");

assert.ok(
  userRoutesSource.includes("const publicWorkViewWindowMs = 10 * 60 * 1000"),
  "public work views must use a 10-minute anti-refresh window"
);
assert.ok(
  userRoutesSource.includes("function shouldIncrementPublicWorkView"),
  "public gallery/share detail routes must use throttled view counting"
);
assert.ok(
  userRoutesSource.includes("publicWorkViewIdentity"),
  "public view throttling must identify visitors by auth user or IP"
);
assert.ok(
  userRoutesSource.includes('shouldIncrementPublicWorkView(req, work._id.toString(), "share")'),
  "share detail route must throttle viewCount increments"
);
assert.ok(
  userRoutesSource.includes('shouldIncrementPublicWorkView(req, work._id.toString(), "gallery")'),
  "gallery detail route must throttle viewCount increments"
);
assert.ok(
  !userRoutesSource.includes('findOneAndUpdate(\n      { shareTicket: ticket, status: "success", deletedAt: null },\n      { $inc: { viewCount: 1 } }'),
  "share detail route must not increment viewCount unconditionally"
);
assert.ok(
  !userRoutesSource.includes('findOneAndUpdate(\n      { _id: req.params.id, galleryVisible: true, galleryStatus: "published", deletedAt: null },\n      { $inc: { viewCount: 1 } }'),
  "gallery detail route must not increment viewCount unconditionally"
);

console.log(JSON.stringify({
  checked: [
    "public work view 10-minute throttle window",
    "visitor identity by auth user or IP",
    "share detail throttled viewCount increment",
    "gallery detail throttled viewCount increment",
    "no unconditional public viewCount increment"
  ]
}, null, 2));
