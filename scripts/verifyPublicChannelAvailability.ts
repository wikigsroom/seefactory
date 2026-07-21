import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { publicChannelAvailability } from "../src/utils/publicChannelAvailability.js";

assert.deepEqual(publicChannelAvailability({ status: "online", publicEnabled: true, schema: {} }), {
  selectable: true,
  availabilityStatus: "available",
  disabledReason: ""
});
assert.deepEqual(
  publicChannelAvailability({ status: "online", publicEnabled: true, schema: { endpointRoutable: false } }),
  { selectable: false, availabilityStatus: "disabled", disabledReason: "上游接口协议暂不支持" }
);
assert.equal(
  publicChannelAvailability({ providerKey: "newapi", status: "online", publicEnabled: true, schema: {} }).selectable,
  false
);
assert.equal(publicChannelAvailability({ status: "testing", publicEnabled: true, schema: {} }).disabledReason, "渠道测试中");
assert.equal(publicChannelAvailability({ status: "offline", publicEnabled: true, schema: {} }).disabledReason, "渠道维护中");
assert.equal(publicChannelAvailability({ status: "online", publicEnabled: false, schema: {} }).disabledReason, "暂未开放");
assert.equal(publicChannelAvailability({ status: "testing", publicEnabled: false, schema: { pricingPending: true } }).disabledReason, "价格配置中");
assert.equal(publicChannelAvailability({ status: "offline", publicEnabled: false, schema: { disabledReason: "区域维护" } }).disabledReason, "区域维护");

const routes = readFileSync(resolve("src/routes/user.routes.ts"), "utf8");
const generation = readFileSync(resolve("src/services/generation.service.ts"), "utf8");
const openapi = readFileSync(resolve("../docs/api/openapi.yaml"), "utf8");
for (const token of ["publicVisible", "...availability", "channelOffers.find((offer) => offer.selectable)"]) {
  assert.ok(routes.includes(token), `public channel response must include ${token}`);
}
assert.ok(
  routes.includes("if (modelList.length) return Array.from(keys);"),
  "mode-level explicit model lists must not be expanded by tool-level labels"
);
for (const token of ["publicVisible: true", '"schema.pricingPending": { $ne: true }', '"schema.endpointRoutable": true']) {
  assert.ok(generation.includes(token), `generation submission must enforce ${token}`);
}
for (const token of ["ChannelOfferPublic:", "selectable:", "availabilityStatus:", "disabledReason:"]) {
  assert.ok(openapi.includes(token), `OpenAPI channel contract must include ${token}`);
}

console.log(JSON.stringify({ checked: ["available", "pricing_pending", "testing", "maintenance", "disabled"] }, null, 2));
