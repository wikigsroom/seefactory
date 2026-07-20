import { Decimal } from "decimal.js";

export type ProviderUpstreamPricingRecord = {
  modelName: string;
  quotaType: 0 | 1;
  modelRatio: number;
  modelPriceUsd: number;
  completionRatio: number;
  enabledGroups: string[];
  supportedEndpointTypes: string[];
};

export type ProviderUpstreamPricingSnapshot = {
  pricingVersion: string;
  defaultGroupRatio: number;
  records: ProviderUpstreamPricingRecord[];
};

export type ProviderResolvedPricing = ProviderUpstreamPricingRecord & {
  pricePoints: number | null;
};

function finiteNonNegative(value: unknown, field: string, modelName: string) {
  const normalized = Number(value ?? 0);
  if (!Number.isFinite(normalized) || normalized < 0) {
    throw new Error(`Invalid upstream pricing field ${field} for ${modelName}.`);
  }
  return normalized;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item || "").trim()).filter(Boolean) : [];
}

export function parseProviderUpstreamPricing(payload: unknown): ProviderUpstreamPricingSnapshot {
  if (!payload || typeof payload !== "object") throw new Error("Upstream pricing response must be an object.");
  const source = payload as Record<string, unknown>;
  if (!Array.isArray(source.data)) throw new Error("Upstream pricing response must contain a data array.");

  const groupRatioSource = source.group_ratio && typeof source.group_ratio === "object"
    ? source.group_ratio as Record<string, unknown>
    : {};
  const defaultGroupRatio = finiteNonNegative(groupRatioSource.default ?? 1, "group_ratio.default", "default");
  if (defaultGroupRatio <= 0) throw new Error("Upstream default group ratio must be greater than zero.");

  const records = source.data.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new Error(`Invalid upstream pricing row at index ${index}.`);
    const row = entry as Record<string, unknown>;
    const modelName = String(row.model_name || "").trim();
    if (!modelName) throw new Error(`Upstream pricing row ${index} is missing model_name.`);
    const quotaType = Number(row.quota_type);
    if (quotaType !== 0 && quotaType !== 1) throw new Error(`Invalid quota_type for ${modelName}.`);
    return {
      modelName,
      quotaType,
      modelRatio: finiteNonNegative(row.model_ratio, "model_ratio", modelName),
      modelPriceUsd: finiteNonNegative(row.model_price, "model_price", modelName),
      completionRatio: finiteNonNegative(row.completion_ratio, "completion_ratio", modelName),
      enabledGroups: stringList(row.enable_groups),
      supportedEndpointTypes: stringList(row.supported_endpoint_types)
    } as ProviderUpstreamPricingRecord;
  });

  return {
    pricingVersion: String(source.pricing_version || "").trim(),
    defaultGroupRatio,
    records
  };
}

export function fixedUsdPriceToPoints(modelPriceUsd: number, defaultGroupRatio: number, usdPointRate: number) {
  if (modelPriceUsd <= 0 || defaultGroupRatio <= 0 || usdPointRate <= 0) {
    throw new Error("Fixed-price conversion inputs must be greater than zero.");
  }
  return new Decimal(modelPriceUsd)
    .mul(defaultGroupRatio)
    .mul(usdPointRate)
    .toDecimalPlaces(0, Decimal.ROUND_CEIL)
    .toNumber();
}

export function resolveProviderCatalogPricing(
  snapshot: ProviderUpstreamPricingSnapshot,
  catalogModelNames: string[],
  usdPointRate: number
) {
  const rowsByName = new Map<string, ProviderUpstreamPricingRecord[]>();
  for (const row of snapshot.records) {
    const rows = rowsByName.get(row.modelName) || [];
    rows.push(row);
    rowsByName.set(row.modelName, rows);
  }

  const missing = catalogModelNames.filter((modelName) => !rowsByName.has(modelName));
  const duplicates = catalogModelNames.filter((modelName) => (rowsByName.get(modelName)?.length || 0) !== 1 && rowsByName.has(modelName));
  if (missing.length || duplicates.length) {
    throw new Error(`Upstream pricing mismatch: missing=${JSON.stringify(missing)} duplicates=${JSON.stringify(duplicates)}`);
  }

  return catalogModelNames.map((modelName): ProviderResolvedPricing => {
    const row = rowsByName.get(modelName)![0];
    if (row.quotaType === 1 && row.modelPriceUsd <= 0) {
      throw new Error(`Fixed-price model ${modelName} must have model_price greater than zero.`);
    }
    if (row.enabledGroups.length > 0 && !row.enabledGroups.includes("default")) {
      throw new Error(`Catalog model ${modelName} is not enabled for the upstream default group.`);
    }
    return {
      ...row,
      pricePoints: row.quotaType === 1
        ? fixedUsdPriceToPoints(row.modelPriceUsd, snapshot.defaultGroupRatio, usdPointRate)
        : null
    };
  });
}
