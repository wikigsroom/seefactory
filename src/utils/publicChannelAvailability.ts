export type PublicChannelAvailabilityStatus =
  | "available"
  | "pricing_pending"
  | "testing"
  | "maintenance"
  | "disabled";

export type PublicChannelAvailability = {
  selectable: boolean;
  availabilityStatus: PublicChannelAvailabilityStatus;
  disabledReason: string;
};

function recordOf(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function publicChannelAvailability(model: Record<string, unknown>): PublicChannelAvailability {
  const schema = recordOf(model.schema);
  const customReason = typeof schema.disabledReason === "string" ? schema.disabledReason.trim() : "";

  const providerKey = String(model.providerKey || model.provider || "").trim();
  if (schema.endpointRoutable === false || (providerKey === "newapi" && schema.endpointRoutable !== true)) {
    return {
      selectable: false,
      availabilityStatus: "disabled",
      disabledReason: customReason || "上游接口协议暂不支持"
    };
  }
  if (schema.pricingPending === true) {
    return { selectable: false, availabilityStatus: "pricing_pending", disabledReason: customReason || "价格配置中" };
  }
  if (String(model.status || "testing") === "testing") {
    return { selectable: false, availabilityStatus: "testing", disabledReason: customReason || "渠道测试中" };
  }
  if (String(model.status || "testing") !== "online") {
    return { selectable: false, availabilityStatus: "maintenance", disabledReason: customReason || "渠道维护中" };
  }
  if (model.publicEnabled === false) {
    return { selectable: false, availabilityStatus: "disabled", disabledReason: customReason || "暂未开放" };
  }
  return { selectable: true, availabilityStatus: "available", disabledReason: "" };
}
