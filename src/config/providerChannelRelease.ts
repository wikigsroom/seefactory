export type ProviderCapabilityStatus = "online" | "testing" | "offline";

type ExistingReleaseState = {
  status?: string;
  publicEnabled?: boolean;
  schema?: Record<string, unknown>;
};

export type ProviderReleaseState = {
  status: ProviderCapabilityStatus;
  publicEnabled: boolean;
  capabilityVerified: boolean;
  callableConfigured: boolean;
  disabledReason: string;
};

function recordOf(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function normalizedStatus(value: unknown): ProviderCapabilityStatus {
  const status = String(value || "testing");
  if (status === "online" || status === "offline") return status;
  return "testing";
}

function forcedDisabledReason(channelPrefix: string, pricingPending: boolean) {
  if (pricingPending) return "按量计费暂未开放";
  if (channelPrefix === "sidcloud") return "优惠渠道暂未开放";
  return "";
}

function endpointDisabledReason(endpointRoutable: boolean | undefined) {
  return endpointRoutable === false ? "上游接口协议暂不支持" : "";
}

export function releaseStateDuringCatalogSync(options: {
  channelPrefix: string;
  pricingPending: boolean;
  endpointRoutable?: boolean;
  existing?: ExistingReleaseState;
}): ProviderReleaseState {
  const existingSchema = recordOf(options.existing?.schema);
  const disabledReason = forcedDisabledReason(options.channelPrefix, options.pricingPending)
    || endpointDisabledReason(options.endpointRoutable);
  if (disabledReason) {
    return {
      status: "testing",
      publicEnabled: false,
      capabilityVerified: false,
      callableConfigured: false,
      disabledReason
    };
  }

  const status = normalizedStatus(options.existing?.status);
  const publicEnabled = status === "online" && options.existing?.publicEnabled === true;
  return {
    status,
    publicEnabled,
    capabilityVerified: existingSchema.capabilityVerified === true,
    callableConfigured: existingSchema.callableConfigured === true,
    disabledReason: publicEnabled ? "" : String(existingSchema.disabledReason || "").trim()
  };
}

export function callablePublicationState(options: {
  channelPrefix: string;
  pricingPending: boolean;
  endpointRoutable?: boolean;
}): ProviderReleaseState {
  const disabledReason = forcedDisabledReason(options.channelPrefix, options.pricingPending)
    || endpointDisabledReason(options.endpointRoutable);
  if (disabledReason) {
    return {
      status: "testing",
      publicEnabled: false,
      capabilityVerified: false,
      callableConfigured: false,
      disabledReason
    };
  }
  return {
    status: "online",
    publicEnabled: true,
    capabilityVerified: false,
    callableConfigured: true,
    disabledReason: ""
  };
}
