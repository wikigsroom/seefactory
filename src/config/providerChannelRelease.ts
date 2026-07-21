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

export function releaseStateDuringCatalogSync(options: {
  channelPrefix: string;
  pricingPending: boolean;
  existing?: ExistingReleaseState;
}): ProviderReleaseState {
  const existingSchema = recordOf(options.existing?.schema);
  const disabledReason = forcedDisabledReason(options.channelPrefix, options.pricingPending);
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
}): ProviderReleaseState {
  const disabledReason = forcedDisabledReason(options.channelPrefix, options.pricingPending);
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
