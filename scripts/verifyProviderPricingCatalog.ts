import assert from "node:assert/strict";
import {
  fixedUsdPriceToPoints,
  parseProviderUpstreamPricing,
  resolveProviderCatalogPricing
} from "../src/config/providerPricing.js";

const snapshot = parseProviderUpstreamPricing({
  data: [
    {
      model_name: "camel.fixed",
      quota_type: 1,
      model_ratio: 0,
      model_price: 0.5,
      completion_ratio: 0,
      enable_groups: ["default"],
      supported_endpoint_types: ["openai"]
    },
    {
      model_name: "sub2api.metered",
      quota_type: 0,
      model_ratio: 0.25,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: ["default"],
      supported_endpoint_types: ["openai"]
    }
  ],
  group_ratio: { default: 1 },
  pricing_version: "test-version"
});

assert.equal(snapshot.pricingVersion, "test-version");
assert.equal(fixedUsdPriceToPoints(0.1, 1, 7), 1);
assert.equal(fixedUsdPriceToPoints(0.15, 1, 7), 2);
assert.equal(fixedUsdPriceToPoints(0.5, 1, 7), 4);
assert.equal(fixedUsdPriceToPoints(1, 1, 7), 7);

const resolved = resolveProviderCatalogPricing(snapshot, ["camel.fixed", "sub2api.metered"], 7);
assert.deepEqual(resolved.map((item) => item.pricePoints), [4, null]);
assert.equal(resolved[1].modelRatio, 0.25);
assert.throws(
  () => resolveProviderCatalogPricing(snapshot, ["missing.model"], 7),
  /missing\.model/
);
assert.throws(
  () => resolveProviderCatalogPricing({ ...snapshot, records: [...snapshot.records, snapshot.records[0]] }, ["camel.fixed"], 7),
  /duplicates/
);
assert.throws(
  () => resolveProviderCatalogPricing({
    ...snapshot,
    records: [{ ...snapshot.records[0], modelPriceUsd: 0 }]
  }, ["camel.fixed"], 7),
  /model_price greater than zero/
);

console.log(JSON.stringify({
  fixedPriceConversion: "$0.50 -> 4 points",
  meteredModelBehavior: "kept pending",
  validation: ["missing model rejection", "duplicate model rejection", "invalid price rejection"]
}, null, 2));
