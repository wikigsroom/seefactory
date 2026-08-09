import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const objectId = Schema.Types.ObjectId;

function withBase(schema: Schema) {
  schema.add({
    deletedAt: { type: Date, default: null },
    deletedBy: { type: objectId, ref: "User", default: null }
  });
  schema.set("timestamps", true);
  schema.set("toJSON", {
    virtuals: true,
    versionKey: false,
    transform: (_doc, ret) => {
      ret.id = ret._id?.toString();
      delete ret._id;
      delete ret.passwordHash;
      return ret;
    }
  });
  return schema;
}

function modelOf<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);
}

const userSchema = withBase(
  new Schema({
    role: { type: String, enum: ["user", "super_admin"], default: "user", index: true },
    account: { type: String, trim: true, index: true },
    email: { type: String, trim: true },
    phone: { type: String, trim: true },
    nickname: { type: String, default: "seeFactory 用户" },
    avatarUrl: { type: String, default: "" },
    status: { type: String, enum: ["active", "disabled", "deleted"], default: "active", index: true },
    passwordHash: { type: String },
    creditBalance: { type: Number, default: 0 },
    creditFrozenBalance: { type: Number, default: 0 },
    agreementVersion: { type: String },
    primaryIdentityId: { type: objectId, ref: "AuthIdentity" },
    lastLoginAt: { type: Date },
    remark: { type: String }
  })
);
userSchema.index({ email: 1 }, { unique: true, sparse: true });
userSchema.index({ phone: 1 }, { unique: true, sparse: true });

const authIdentitySchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    provider: { type: String, required: true, index: true },
    providerUserId: { type: String, required: true },
    appId: { type: String, default: "default" },
    unionId: { type: String },
    nickname: { type: String },
    avatarUrl: { type: String },
    accessTokenEncrypted: { type: String },
    refreshTokenEncrypted: { type: String },
    sessionKeyEncrypted: { type: String }
  }).index({ provider: 1, providerUserId: 1, appId: 1 }, { unique: true })
);

const authSessionSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    role: { type: String, enum: ["user", "super_admin"], default: "user", index: true },
    refreshTokenId: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, index: true },
    revokedAt: { type: Date },
    lastUsedAt: { type: Date },
    userAgent: { type: String },
    ip: { type: String }
  }).index({ userId: 1, revokedAt: 1, expiresAt: 1 })
);

const authOAuthStateSchema = withBase(
  new Schema({
    provider: { type: String, required: true, index: true },
    stateHash: { type: String, required: true, unique: true },
    redirectUri: { type: String },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null, index: true }
  }).index({ expiresAt: 1 }, { expireAfterSeconds: 86400 })
);

const walletAccountSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, unique: true },
    currency: { type: String, default: "USD" },
    availableBalance: { type: Number, default: 0 },
    frozenBalance: { type: Number, default: 0 },
    totalRecharged: { type: Number, default: 0 }
  })
);

const walletTransactionSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    accountId: { type: objectId, ref: "WalletAccount", required: true, index: true },
    type: {
      type: String,
      enum: ["recharge", "withdrawal_freeze", "withdrawal_paid", "withdrawal_unfreeze", "adjustment"],
      required: true,
      index: true
    },
    amount: { type: Number, required: true },
    currency: { type: String, default: "USD" },
    refType: { type: String },
    refId: { type: String },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    frozenBefore: { type: Number, required: true },
    frozenAfter: { type: Number, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} }
  }).index({ userId: 1, createdAt: -1 }).index(
    { refType: 1, refId: 1, type: 1 },
    { unique: true, sparse: true }
  )
);

const walletWithdrawalAddressSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, unique: true },
    chain: { type: String, required: true },
    token: { type: String, required: true },
    address: { type: String, required: true },
    memo: { type: String }
  })
);

const walletWithdrawalSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "USD" },
    chain: { type: String, required: true },
    token: { type: String, required: true },
    address: { type: String, required: true },
    memo: { type: String },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "paid", "cancelled"],
      default: "pending",
      index: true
    },
    freezeTxId: { type: objectId, ref: "WalletTransaction", unique: true, sparse: true },
    paidTxId: { type: objectId, ref: "WalletTransaction", unique: true, sparse: true },
    unfreezeTxId: { type: objectId, ref: "WalletTransaction", unique: true, sparse: true },
    payoutRef: { type: String },
    adminNote: { type: String },
    reviewedBy: { type: objectId, ref: "User" },
    reviewedAt: { type: Date },
    paidAt: { type: Date }
  }).index({ userId: 1, createdAt: -1 }).index({ status: 1, createdAt: -1 })
);

const toolCategorySchema = withBase(
  new Schema({
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    sort: { type: Number, default: 0 },
    enabled: { type: Boolean, default: true }
  })
);

const toolSchema = withBase(
  new Schema({
    toolKey: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    category: { type: String, index: true },
    description: { type: String, default: "" },
    icon: { type: String, default: "sparkles" },
    cost: { type: Number, default: 0 },
    fields: [{ type: String }],
    modes: { type: Schema.Types.Mixed, default: [] },
    assetSlots: { type: Schema.Types.Mixed, default: [] },
    outputTypes: [{ type: String }],
    homeTabs: [{ type: String }],
    homeRecommended: { type: Boolean, default: false, index: true },
    homeSort: { type: Number, default: 0 },
    searchKeywords: [{ type: String }],
    options: { type: Schema.Types.Mixed, default: {} },
    featured: { type: Boolean, default: false, index: true },
    enabled: { type: Boolean, default: true, index: true },
    sort: { type: Number, default: 0 }
  })
);

const promptCaseSchema = withBase(
  new Schema({
    title: { type: String, required: true },
    coverUrl: { type: String, default: "" },
    outputUrl: { type: String, default: "" },
    contentType: { type: String, enum: ["image", "video", "audio"], default: "image" },
    toolKey: { type: String, index: true },
    prompt: { type: String, required: true },
    params: { type: Schema.Types.Mixed, default: {} },
    tags: [{ type: String }],
    category: { type: String, index: true },
    public: { type: Boolean, default: true, index: true },
    sort: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    useCount: { type: Number, default: 0 }
  })
);
promptCaseSchema.index({ category: 1, public: 1, sort: -1, createdAt: -1 });
promptCaseSchema.index({ title: "text", tags: "text", prompt: "text" });

const assetSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", index: true },
    sourceAssetId: { type: objectId, ref: "Asset", index: true },
    sourceWorkId: { type: objectId, ref: "Work", index: true },
    type: { type: String, enum: ["image", "video", "audio", "file"], default: "image" },
    url: { type: String, required: true },
    ossKey: { type: String },
    mimeType: { type: String },
    size: { type: Number },
    width: { type: Number },
    height: { type: Number },
    duration: { type: Number }
  })
);
assetSchema.index(
  { userId: 1, sourceAssetId: 1 },
  { unique: true, partialFilterExpression: { sourceAssetId: { $type: "objectId" } } }
);

const providerSchema = withBase(
  new Schema({
    providerKey: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    type: { type: String, enum: ["newapi", "local", "custom"], default: "newapi", index: true },
    endpointBaseUrl: { type: String, required: true },
    logoUrl: { type: String, default: "" },
    apiKeyEncrypted: { type: String },
    status: {
      type: String,
      enum: ["testing", "enabled", "disabled", "failed"],
      default: "testing",
      index: true
    },
    weight: { type: Number, default: 1 },
    priority: { type: Number, default: 100, index: true },
    modelsRaw: { type: Schema.Types.Mixed, default: null },
    modelMapping: { type: Schema.Types.Mixed, default: {} },
    settings: { type: Schema.Types.Mixed, default: {} },
    lastTestAt: { type: Date },
    lastResponseMs: { type: Number },
    failureReason: { type: String }
  }).index({ status: 1, priority: 1, updatedAt: -1 })
);

const providerModelRawSchema = withBase(
  new Schema({
    providerKey: { type: String, required: true, index: true },
    upstreamModelName: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["available", "mapped", "disabled"],
      default: "available",
      index: true
    },
    raw: { type: Schema.Types.Mixed, default: {} },
    syncedAt: { type: Date, default: Date.now, index: true }
  }).index({ providerKey: 1, upstreamModelName: 1 }, { unique: true })
);

const modelCapabilitySchema = withBase(
  new Schema({
    modelKey: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    modality: { type: String, enum: ["image", "video", "audio", "text", "utility"], required: true, index: true },
    providerKey: { type: String, required: true, index: true },
    provider: { type: String, index: true },
    upstreamModelName: { type: String },
    logoUrl: { type: String, default: "" },
    publicName: { type: String, default: "" },
    publicVisible: { type: Boolean, default: true, index: true },
    publicEnabled: { type: Boolean, default: true, index: true },
    qualityLabel: { type: String, default: "" },
    pricingVersion: { type: Number, default: 1 },
    publicSort: { type: Number, default: 0 },
    capabilityKey: { type: String, default: "image.generate", index: true },
    nodeType: { type: String, default: "text_to_image", index: true },
    inputModalities: [{ type: String }],
    outputModalities: [{ type: String }],
    pricePoints: { type: Number, default: 0 },
    priceCents: { type: Number, default: 0 },
    latencyMs: { type: Number, default: 1000 },
    status: {
      type: String,
      enum: ["online", "testing", "offline"],
      default: "testing",
      index: true
    },
    schema: { type: Schema.Types.Mixed, default: {} }
  }).index({ status: 1, modality: 1, updatedAt: -1 })
    .index({ publicEnabled: 1, publicSort: -1, pricePoints: 1 })
);

const generationQuoteSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    channelOfferId: { type: objectId, ref: "ModelCapability", required: true, index: true },
    toolKey: { type: String, required: true, index: true },
    modeKey: { type: String, index: true },
    requestHash: { type: String, required: true, index: true },
    pricePoints: { type: Number, required: true },
    pricingVersion: { type: Number, required: true, default: 1 },
    modelKey: { type: String, required: true },
    capabilityKey: { type: String },
    providerKey: { type: String },
    upstreamModelName: { type: String },
    expiresAt: { type: Date, required: true },
    purgeAt: { type: Date },
    consumedAt: { type: Date },
    taskId: { type: objectId, ref: "GenerationTask" },
    paymentOrderId: { type: objectId, ref: "PaymentOrder" }
  }).index({ userId: 1, requestHash: 1, createdAt: -1 })
    .index({ purgeAt: 1 }, { expireAfterSeconds: 0, name: "generation_quotes_unconsumed_ttl" })
);

const componentDefinitionSchema = withBase(
  new Schema({
    componentKey: { type: String, required: true, unique: true, index: true },
    label: { type: String, required: true },
    displayName: { type: String },
    category: { type: String, required: true, index: true },
    description: { type: String, default: "" },
    modelKey: { type: String, index: true },
    inputSchema: { type: Schema.Types.Mixed, default: {} },
    outputSchema: { type: Schema.Types.Mixed, default: {} },
    uiSchema: { type: Schema.Types.Mixed, default: {} },
    supportedPlatforms: [{ type: String }],
    allowedInLinear: { type: Boolean, default: true, index: true },
    allowedPublishModes: [{ type: String, enum: ["open_free", "closed_paid"] }],
    ratioResolutionMap: { type: Schema.Types.Mixed, default: {} },
    videoQualityOptions: [{ type: String }],
    timeoutSeconds: { type: Number, default: 0 },
    retryPolicy: { type: Schema.Types.Mixed, default: {} },
    enabled: { type: Boolean, default: true, index: true }
  }).index({ enabled: 1, category: 1, updatedAt: -1 })
);

const providerJobSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", index: true },
    providerKey: { type: String, required: true, index: true },
    modelKey: { type: String, required: true, index: true },
    upstreamModelName: { type: String },
    upstreamJobId: { type: String, index: true },
    localRefType: { type: String, default: "generation_task", index: true },
    localRefId: { type: objectId, index: true },
    assetId: { type: objectId, ref: "Asset" },
    mode: { type: String, enum: ["polling", "callback", "sync"], default: "polling", index: true },
    status: {
      type: String,
      enum: ["queued", "processing", "succeeded", "failed", "cancelled"],
      default: "queued",
      index: true
    },
    pollingUrl: { type: String },
    requestPayload: { type: Schema.Types.Mixed, default: {} },
    responsePayload: { type: Schema.Types.Mixed, default: {} },
    providerRequestId: { type: String, index: true },
    upstreamHttpStatus: { type: Number },
    upstreamStatus: { type: String },
    resultUrl: { type: String },
    resultDownloadAttempts: { type: Number, default: 0 },
    nextResultDownloadAt: { type: Date },
    errorMessage: { type: String },
    lastPolledAt: { type: Date },
    finishedAt: { type: Date }
  }).index({ status: 1, updatedAt: 1 })
    .index({ status: 1, nextResultDownloadAt: 1, lastPolledAt: 1 })
    .index({ localRefType: 1, localRefId: 1 })
);

const generationTaskSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    toolKey: { type: String, required: true, index: true },
    prompt: { type: String, required: true },
    params: { type: Schema.Types.Mixed, default: {} },
    modeKey: { type: String, index: true },
    inputAssetIds: [{ type: objectId, ref: "Asset" }],
    inputAssets: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ["queued", "processing", "success", "failed", "canceled"],
      default: "queued",
      index: true
    },
    resultAssetIds: [{ type: objectId, ref: "Asset" }],
    resultUrls: [{ type: String }],
    coverUrl: { type: String },
    costPoints: { type: Number, default: 0 },
    quoteId: { type: objectId, ref: "GenerationQuote", index: true },
    channelOfferId: { type: objectId, ref: "ModelCapability", index: true },
    pricingVersion: { type: Number },
    consumedTransactionId: { type: objectId, ref: "CreditTransaction" },
    rollbackTransactionId: { type: objectId, ref: "CreditTransaction" },
    retryFromTaskId: { type: objectId, ref: "GenerationTask", index: true },
    modelKey: { type: String, index: true },
    capabilityKey: { type: String, index: true },
    providerKey: { type: String },
    upstreamModelName: { type: String },
    providerJobId: { type: objectId, ref: "ProviderJob" },
    providerMode: { type: String, enum: ["sync", "async"], default: "sync" },
    newApiModel: { type: String },
    providerRequestId: { type: String },
    providerAttempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    processingStartedAt: { type: Date },
    lastAttemptAt: { type: Date },
    failureReason: { type: String },
    finishedAt: { type: Date }
  }).index({ userId: 1, status: 1 })
);

const workSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    generationTaskId: { type: objectId, ref: "GenerationTask", index: true },
    toolKey: { type: String, index: true },
    title: { type: String, default: "" },
    prompt: { type: String, default: "" },
    params: { type: Schema.Types.Mixed, default: {} },
    modeKey: { type: String, index: true },
    inputAssetIds: [{ type: objectId, ref: "Asset" }],
    inputAssets: { type: Schema.Types.Mixed, default: {} },
    quoteId: { type: objectId, ref: "GenerationQuote", index: true },
    channelOfferId: { type: objectId, ref: "ModelCapability", index: true },
    modelKey: { type: String, index: true },
    capabilityKey: { type: String, index: true },
    providerKey: { type: String },
    type: { type: String, enum: ["image", "video", "audio"], default: "image" },
    resultAssetIds: [{ type: objectId, ref: "Asset" }],
    resultUrls: [{ type: String }],
    coverUrl: { type: String },
    status: { type: String, enum: ["queued", "processing", "success", "failed", "canceled"], default: "queued" },
    failureReason: { type: String },
    downloadEnabled: { type: Boolean, default: true },
    shareTicket: { type: String },
    galleryVisible: { type: Boolean, default: false, index: true },
    galleryStatus: { type: String, enum: ["private", "published", "hidden"], default: "private", index: true },
    galleryTitle: { type: String },
    gallerySummary: { type: String },
    galleryPublishedAt: { type: Date },
    galleryFeatured: { type: Boolean, default: false, index: true },
    gallerySort: { type: Number, default: 0 },
    sourceWorkflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    sourceCaseContentId: { type: objectId, ref: "CaseContent", index: true },
    templateCreatorUserId: { type: objectId, ref: "User", index: true },
    generatedByWorkflowRunId: { type: objectId, ref: "WorkflowRun", index: true },
    isTrialOutput: { type: Boolean, default: false, index: true },
    lockedUntilPurchase: { type: Boolean, default: false, index: true },
    isIntermediateOutput: { type: Boolean, default: false, index: true },
    viewCount: { type: Number, default: 0 },
    likeCount: { type: Number, default: 0 }
  }).index({ userId: 1, deletedAt: 1, createdAt: -1 })
    .index({ userId: 1, toolKey: 1, createdAt: -1 })
    .index({ shareTicket: 1 }, { unique: true, sparse: true })
    .index({ galleryVisible: 1, galleryStatus: 1, galleryFeatured: -1, gallerySort: -1, galleryPublishedAt: -1 })
);

const workShareSnapshotSchema = withBase(
  new Schema({
    ticket: { type: String, required: true, trim: true },
    workId: { type: String, required: true, trim: true, index: true },
    payload: { type: Schema.Types.Mixed, required: true },
    source: { type: String, enum: ["current_work", "recovered_history"], default: "current_work", index: true },
    lastResolvedAt: { type: Date }
  }).index({ ticket: 1 }, { unique: true })
    .index({ source: 1, workId: 1 })
);

const workFavoriteSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    workId: { type: objectId, ref: "Work", required: true, index: true },
    workOwnerUserId: { type: objectId, ref: "User", required: true, index: true },
    source: { type: String, enum: ["library", "gallery", "share"], default: "library", index: true }
  }).index({ userId: 1, workId: 1 }, { unique: true })
    .index({ userId: 1, deletedAt: 1, createdAt: -1 })
);

const workflowSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    coverUrl: { type: String, default: "" },
    graph: { type: Schema.Types.Mixed, default: { schemaVersion: "seeFactory.workflow.v1", nodes: [], edges: [] } },
    editorMode: { type: String, enum: ["graph", "linear"], default: "graph", index: true },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft", index: true },
    latestVersionId: { type: objectId, ref: "WorkflowVersion" },
    lineageSourceWorkflowVersionId: { type: objectId, ref: "WorkflowVersion" },
    isImportedFromSeeflow: { type: Boolean, default: false, index: true }
  }).index({ userId: 1, status: 1, updatedAt: -1 })
);

const workflowVersionSchema = withBase(
  new Schema({
    workflowId: { type: objectId, ref: "Workflow", required: true, index: true },
    userId: { type: objectId, ref: "User", required: true, index: true },
    version: { type: Number, default: 1 },
    title: { type: String, required: true },
    summary: { type: String, default: "" },
    coverUrl: { type: String, default: "" },
    tags: [{ type: String }],
    category: { type: String, default: "", index: true },
    graph: { type: Schema.Types.Mixed, default: {} },
    runForm: { type: Schema.Types.Mixed, default: {} },
    licenseMode: { type: String, enum: ["open_free", "closed_paid"], default: "open_free", index: true },
    pricePoints: { type: Number, default: 0 },
    allowClone: { type: Boolean, default: true, index: true },
    allowExport: { type: Boolean, default: true },
    purchaseRequired: { type: Boolean, default: false, index: true },
    commissionRate: { type: Number, default: 0.15 },
    editorMode: { type: String, enum: ["graph", "linear"], default: "graph", index: true },
    versionStatus: { type: String, enum: ["active", "hidden", "disabled"], default: "active", index: true },
    visibility: { type: String, enum: ["listed", "hidden", "disabled"], default: "listed", index: true },
    deletedByAuthorAt: { type: Date },
    disabledReason: { type: String, default: "" },
    replacementPolicy: { type: Schema.Types.Mixed, default: {} },
    replacementAvailable: { type: Boolean, default: false },
    lineageSourceWorkflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    isImportedFromSeeflow: { type: Boolean, default: false, index: true },
    trialEnabled: { type: Boolean, default: false, index: true },
    trialLimitPerUser: { type: Number, default: 0 },
    publishLimitPolicyRef: { type: String, default: "" },
    priceLockedAt: { type: Date },
    publishAgreementAcceptedAt: { type: Date }
  }).index({ workflowId: 1, version: 1 }, { unique: true })
    .index({ visibility: 1, licenseMode: 1, createdAt: -1 })
);

const caseContentSchema = withBase(
  new Schema({
    caseType: { type: String, enum: ["prompt", "work", "workflow"], required: true, index: true },
    title: { type: String, required: true },
    coverUrl: { type: String, default: "" },
    summary: { type: String, default: "" },
    tags: [{ type: String }],
    category: { type: String, default: "", index: true },
    sourceId: { type: objectId, index: true },
    sourceVersionId: { type: objectId, index: true },
    toolKey: { type: String, default: "", index: true },
    workflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    creatorUserId: { type: objectId, ref: "User", index: true },
    licenseMode: { type: String, enum: ["open_free", "closed_paid"], default: "open_free", index: true },
    pricePoints: { type: Number, default: 0 },
    purchaseRequired: { type: Boolean, default: false, index: true },
    allowClone: { type: Boolean, default: true },
    allowExport: { type: Boolean, default: true },
    commissionRate: { type: Number, default: 0.15 },
    lineageSourceWorkflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    isImportedFromSeeflow: { type: Boolean, default: false, index: true },
    trialEnabled: { type: Boolean, default: false, index: true },
    trialLimitPerUser: { type: Number, default: 0 },
    visibility: { type: String, enum: ["listed", "hidden", "disabled"], default: "listed", index: true },
    listingStatus: { type: String, enum: ["listed", "hidden", "disabled"], default: "listed", index: true },
    deletedByAuthorAt: { type: Date },
    disabledReason: { type: String, default: "" },
    replacementAvailable: { type: Boolean, default: false },
    publishLimitPolicyRef: { type: String, default: "" },
    prompt: { type: String, default: "" },
    params: { type: Schema.Types.Mixed, default: {} },
    costPoints: { type: Number, default: 0 },
    featured: { type: Boolean, default: false, index: true },
    sort: { type: Number, default: 0 },
    public: { type: Boolean, default: true, index: true },
    purchaseCount: { type: Number, default: 0 },
    runCount: { type: Number, default: 0 },
    trialRunCount: { type: Number, default: 0 },
    cloneCount: { type: Number, default: 0 },
    favoriteCount: { type: Number, default: 0 }
  }).index({ caseType: 1, visibility: 1, public: 1, featured: -1, sort: -1, createdAt: -1 })
    .index({ caseType: 1, sourceId: 1 }, { unique: true, sparse: true })
    .index({ title: "text", tags: "text", summary: "text", prompt: "text" })
);

const workflowPurchaseSchema = withBase(
  new Schema({
    workflowVersionId: { type: objectId, ref: "WorkflowVersion", required: true, index: true },
    caseContentId: { type: objectId, ref: "CaseContent", required: true, index: true },
    buyerUserId: { type: objectId, ref: "User", required: true, index: true },
    creatorUserId: { type: objectId, ref: "User", required: true, index: true },
    pricePoints: { type: Number, default: 0 },
    platformFeePoints: { type: Number, default: 0 },
    creatorIncomePoints: { type: Number, default: 0 },
    status: { type: String, enum: ["active", "disabled"], default: "active", index: true },
    purchasedAt: { type: Date, default: Date.now, index: true },
    runnable: { type: Boolean, default: true, index: true },
    disabledReason: { type: String, default: "" },
    replacementAvailable: { type: Boolean, default: false }
  }).index({ workflowVersionId: 1, buyerUserId: 1 }, { unique: true })
);

const workflowCreatorIncomeSchema = withBase(
  new Schema({
    creatorUserId: { type: objectId, ref: "User", required: true, index: true },
    sourceType: { type: String, enum: ["workflow_purchase"], default: "workflow_purchase", index: true },
    sourceId: { type: objectId, required: true, index: true },
    grossPoints: { type: Number, default: 0 },
    platformFeePoints: { type: Number, default: 0 },
    incomePoints: { type: Number, default: 0 },
    availablePoints: { type: Number, default: 0 },
    usedPoints: { type: Number, default: 0 },
    status: { type: String, enum: ["frozen", "available"], default: "frozen", index: true },
    frozenUntil: { type: Date, index: true },
    settledAt: { type: Date }
  }).index({ creatorUserId: 1, status: 1, createdAt: -1 })
);

const caseFavoriteSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    caseContentId: { type: objectId, ref: "CaseContent", required: true, index: true },
    caseType: { type: String, enum: ["prompt", "work", "workflow"], required: true, index: true },
    sourceId: { type: objectId, index: true }
  }).index({ userId: 1, caseContentId: 1 }, { unique: true })
    .index({ userId: 1, caseType: 1, deletedAt: 1, createdAt: -1 })
);

const workflowRunSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    workflowId: { type: objectId, ref: "Workflow", index: true },
    workflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    caseContentId: { type: objectId, ref: "CaseContent", index: true },
    templateCreatorUserId: { type: objectId, ref: "User", index: true },
    status: { type: String, enum: ["queued", "processing", "success", "failed", "canceled"], default: "queued", index: true },
    isTrial: { type: Boolean, default: false, index: true },
    input: { type: Schema.Types.Mixed, default: {} },
    params: { type: Schema.Types.Mixed, default: {} },
    estimatedPoints: { type: Number, default: 0 },
    actualPoints: { type: Number, default: 0 },
    frozenPoints: { type: Number, default: 0 },
    settledPoints: { type: Number, default: 0 },
    releasedPoints: { type: Number, default: 0 },
    freezeTransactionId: { type: objectId, ref: "CreditTransaction" },
    settleTransactionId: { type: objectId, ref: "CreditTransaction" },
    releaseTransactionId: { type: objectId, ref: "CreditTransaction" },
    outputWorkIds: [{ type: objectId, ref: "Work" }],
    intermediateWorkIds: [{ type: objectId, ref: "Work" }],
    failureReason: { type: String, default: "" },
    startedAt: { type: Date },
    finishedAt: { type: Date }
  }).index({ userId: 1, createdAt: -1 })
    .index({ caseContentId: 1, userId: 1, isTrial: 1 })
);

const workflowRunNodeSchema = withBase(
  new Schema({
    workflowRunId: { type: objectId, ref: "WorkflowRun", required: true, index: true },
    userId: { type: objectId, ref: "User", required: true, index: true },
    workflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    generationTaskId: { type: objectId, ref: "GenerationTask", index: true },
    workId: { type: objectId, ref: "Work", index: true },
    nodeId: { type: String, required: true },
    componentKey: { type: String, default: "" },
    label: { type: String, default: "" },
    status: { type: String, enum: ["queued", "processing", "success", "failed", "skipped"], default: "queued", index: true },
    input: { type: Schema.Types.Mixed, default: {} },
    output: { type: Schema.Types.Mixed, default: {} },
    costPoints: { type: Number, default: 0 },
    isTerminalOutput: { type: Boolean, default: false, index: true },
    isIntermediateOutput: { type: Boolean, default: false, index: true },
    errorMessage: { type: String, default: "" },
    startedAt: { type: Date },
    finishedAt: { type: Date }
  }).index({ workflowRunId: 1, nodeId: 1 })
);

const workflowManifestSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    workflowId: { type: objectId, ref: "Workflow", index: true },
    workflowVersionId: { type: objectId, ref: "WorkflowVersion", index: true },
    direction: { type: String, enum: ["import", "export"], required: true, index: true },
    manifest: { type: Schema.Types.Mixed, default: {} },
    sourceFilename: { type: String, default: "" }
  }).index({ userId: 1, createdAt: -1 })
);

const creditTransactionSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    type: { type: String, enum: ["grant", "consume", "rollback", "recharge", "adjust", "direct_pay_grant", "freeze", "settle_freeze", "release_freeze", "workflow_income"], required: true },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    frozenAfter: { type: Number, default: 0 },
    reason: { type: String },
    relatedId: { type: objectId },
    operatorId: { type: objectId, ref: "User" },
    idempotencyKey: { type: String, unique: true, sparse: true }
  })
);

const simpleConfigSchema = withBase(
  new Schema({
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, default: null },
    enabled: { type: Boolean, default: true }
  })
);

const agreementSchema = withBase(
  new Schema({
    type: { type: String, enum: ["user", "privacy", "creator", "agent"], required: true, index: true },
    title: { type: String, required: true },
    version: { type: String, required: true },
    contentMarkdown: { type: String, required: true },
    externalUrl: { type: String },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft", index: true },
    publishedAt: { type: Date },
    createdBy: { type: objectId, ref: "User" },
    updatedBy: { type: objectId, ref: "User" }
  }).index({ type: 1, version: 1 }, { unique: true })
);

const agentProfileSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    inviteCode: { type: String, unique: true, sparse: true },
    level: { type: Number, default: 1 },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
    parentAgentId: { type: objectId, ref: "AgentProfile" },
    commissionRate: { type: Number, default: 0.2 },
    secondCommissionRate: { type: Number, default: 0.05 },
    totalCommission: { type: Number, default: 0 },
    commissionBalance: { type: Number, default: 0 }
  })
);

const agentRelationSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true },
    agentId: { type: objectId, ref: "AgentProfile", required: true, index: true },
    inviteCode: { type: String },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
    boundAt: { type: Date, default: Date.now },
    unboundAt: { type: Date },
    operatorId: { type: objectId, ref: "User" }
  })
);
agentRelationSchema.index({ userId: 1, status: 1, deletedAt: 1 });
agentRelationSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { status: "active", deletedAt: null } }
);

const agentCommissionSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    agentId: { type: objectId, ref: "AgentProfile", required: true, index: true },
    agentUserId: { type: objectId, ref: "User", required: true, index: true },
    relationId: { type: objectId, ref: "AgentRelation" },
    paymentOrderId: { type: objectId, ref: "PaymentOrder", required: true, index: true },
    level: { type: Number, enum: [1, 2], default: 1, index: true },
    sourceAmountCents: { type: Number, required: true },
    commissionRate: { type: Number, required: true },
    commissionAmountCents: { type: Number, required: true },
    status: { type: String, enum: ["pending", "settled", "void"], default: "pending", index: true },
    paidAt: { type: Date },
    settleAt: { type: Date },
    settledAt: { type: Date },
    reason: { type: String, default: "payment_paid" }
  }).index({ paymentOrderId: 1, agentId: 1, level: 1 }, { unique: true })
    .index({ status: 1, settleAt: 1, deletedAt: 1 })
);

const paymentOrderSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    orderNo: { type: String, required: true, unique: true },
    provider: { type: String, required: true },
    clientRuntime: { type: String, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "CNY" },
    points: { type: Number, required: true },
    sourceCurrency: { type: String },
    sourceAmount: { type: Number },
    pointRate: { type: Number },
    roundingMode: { type: String },
    creditedPoints: { type: Number },
    rateVersion: { type: String },
    payScene: { type: String, enum: ["recharge", "generation"], default: "recharge" },
    generationTaskId: { type: objectId, ref: "GenerationTask" },
    generationQuoteId: { type: objectId, ref: "GenerationQuote", index: true },
    channelOfferId: { type: objectId, ref: "ModelCapability", index: true },
    status: { type: String, enum: ["pending", "paid", "closed", "failed"], default: "pending", index: true },
    providerTradeNo: { type: String },
    providerPayload: { type: Schema.Types.Mixed, default: {} },
    cryptoPaymentId: { type: objectId, ref: "CryptoPayment" },
    telegramStarsPaymentId: { type: objectId, ref: "TelegramStarsPayment" },
    paidAt: { type: Date }
  }).index({ userId: 1, createdAt: -1 })
    .index({ status: 1, createdAt: 1 })
    .index({ provider: 1, providerTradeNo: 1 }, { sparse: true })
);

const cryptoPaymentSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    paymentOrderId: { type: objectId, ref: "PaymentOrder", unique: true, sparse: true },
    bridgeProvider: { type: String, default: "crypto_bridge" },
    amount: { type: Number, default: 0 },
    amountCents: { type: Number, default: 0 },
    payAmount: { type: String, required: true },
    currency: { type: String, default: "USD" },
    payCurrency: { type: String, required: true },
    points: { type: Number, default: 0 },
    sourceCurrency: { type: String },
    sourceAmount: { type: Number },
    pointRate: { type: Number },
    roundingMode: { type: String },
    creditedPoints: { type: Number },
    rateVersion: { type: String },
    status: {
      type: String,
      enum: ["pending", "processing", "paid", "expired", "failed"],
      default: "pending",
      index: true
    },
    chainId: { type: Number },
    chainName: { type: String },
    token: { type: String },
    payChain: { type: String },
    payToken: { type: String },
    payBridgeCurrency: { type: String },
    receiveChain: { type: String },
    receiveToken: { type: String },
    receiveBridgeCurrency: { type: String },
    receiveAddress: { type: String },
    cnyUsdRate: { type: Number, default: 7 },
    bridgeOrderId: { type: String, unique: true, sparse: true },
    bridgeToken: { type: String },
    bridgeDepositAddress: { type: String },
    bridgeReceiveAddress: { type: String },
    bridgeFromCurrency: { type: String },
    bridgeToCurrency: { type: String },
    bridgeReceiveAmount: { type: String },
    bridgeStatus: { type: String },
    creditedTransactionId: { type: objectId, ref: "CreditTransaction" },
    walletTransactionId: { type: objectId, ref: "WalletTransaction", unique: true, sparse: true },
    rawCreateResponse: { type: Schema.Types.Mixed, default: {} },
    rawStatusResponse: { type: Schema.Types.Mixed, default: {} },
    expiresAt: { type: Date },
    paidAt: { type: Date }
  }).index({ userId: 1, createdAt: -1 }).index({ status: 1, createdAt: 1 })
);

const telegramStarsPaymentSchema = withBase(
  new Schema({
    userId: { type: objectId, ref: "User", required: true, index: true },
    paymentOrderId: { type: objectId, ref: "PaymentOrder", required: true, unique: true },
    amountCents: { type: Number, required: true },
    starsAmount: { type: Number, required: true },
    starsPerPoint: { type: Number },
    starCnyRate: { type: Number },
    points: { type: Number, default: 0 },
    sourceCurrency: { type: String },
    sourceAmount: { type: Number },
    pointRate: { type: Number },
    roundingMode: { type: String },
    creditedPoints: { type: Number },
    rateVersion: { type: String },
    invoiceLink: { type: String },
    payload: { type: String, required: true, unique: true },
    status: { type: String, enum: ["PENDING", "PAID", "EXPIRED", "FAILED"], default: "PENDING", index: true },
    telegramPaymentChargeId: { type: String },
    providerPaymentChargeId: { type: String },
    creditedTransactionId: { type: objectId, ref: "CreditTransaction" },
    expiresAt: { type: Date }
  })
);

const providerConfigSchema = withBase(
  new Schema({
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    provider: { type: String, required: true },
    enabled: { type: Boolean, default: false, index: true },
    sort: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    clientRuntimeScope: [{ type: String }],
    configEncrypted: { type: Schema.Types.Mixed, default: {} },
    healthStatus: { type: String, default: "unknown" }
  })
);

const cryptoAcquiringSettingSchema = withBase(
  new Schema({
    key: { type: String, required: true, unique: true },
    bridgeProvider: { type: String, default: "crypto_bridge", index: true },
    chain: { type: String },
    chainName: { type: String, required: true },
    token: { type: String, required: true },
    bridgeCurrency: { type: String },
    receiveAddress: { type: String },
    active: { type: Boolean, default: false, index: true },
    payCurrency: { type: String, required: true },
    minAmountCents: { type: Number, default: 100 },
    maxAmountCents: { type: Number, default: 999900 },
    enabled: { type: Boolean, default: false, index: true },
    sort: { type: Number, default: 0 },
    priority: { type: Number, default: 0 },
    confirmationSource: { type: String, default: "provider_status" },
    healthStatus: { type: String, default: "unknown" },
    configEncrypted: { type: Schema.Types.Mixed, default: {} },
    remark: { type: String }
  }).index({ bridgeProvider: 1, chainName: 1, token: 1 }, { unique: true })
);

const exportTaskSchema = withBase(
  new Schema({
    module: { type: String, required: true },
    status: { type: String, enum: ["queued", "processing", "success", "failed"], default: "queued", index: true },
    filters: { type: Schema.Types.Mixed, default: {} },
    provider: { type: String, default: "aliyun-oss" },
    ossKey: { type: String },
    fileUrl: { type: String },
    contentType: { type: String, default: "text/csv; charset=utf-8" },
    fileSize: { type: Number, default: 0 },
    totalRows: { type: Number, default: 0 },
    createdBy: { type: objectId, ref: "User" },
    failureReason: { type: String }
  }).index({ status: 1, createdAt: -1 })
    .index({ module: 1, createdAt: -1 })
);

const auditLogSchema = new Schema(
  {
    actorId: { type: objectId, ref: "User", index: true },
    action: { type: String, required: true, index: true },
    module: { type: String, required: true, index: true },
    targetId: { type: String },
    ip: { type: String },
    userAgent: { type: String },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    requestId: { type: String },
    clientRuntime: { type: String },
    clientVersion: { type: String },
    adminClientVersion: { type: String }
  },
  { timestamps: true }
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ module: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });

auditLogSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret: any) => {
    ret.id = ret._id?.toString();
    delete ret._id;
    return ret;
  }
});

export type User = InferSchemaType<typeof userSchema>;

export const UserModel = modelOf("User", userSchema);
export const AuthIdentityModel = modelOf("AuthIdentity", authIdentitySchema);
export const AuthSessionModel = modelOf("AuthSession", authSessionSchema);
export const AuthOAuthStateModel = modelOf("AuthOAuthState", authOAuthStateSchema);
export const WalletAccountModel = modelOf("WalletAccount", walletAccountSchema);
export const WalletTransactionModel = modelOf("WalletTransaction", walletTransactionSchema);
export const WalletWithdrawalAddressModel = modelOf("WalletWithdrawalAddress", walletWithdrawalAddressSchema);
export const WalletWithdrawalModel = modelOf("WalletWithdrawal", walletWithdrawalSchema);
export const ToolCategoryModel = modelOf("ToolCategory", toolCategorySchema);
export const ToolModel = modelOf("Tool", toolSchema);
export const PromptCaseModel = modelOf("PromptCase", promptCaseSchema);
export const AssetModel = modelOf("Asset", assetSchema);
export const ProviderModel = modelOf("Provider", providerSchema);
export const ProviderModelRawModel = modelOf("ProviderModelRaw", providerModelRawSchema);
export const ModelCapabilityModel = modelOf("ModelCapability", modelCapabilitySchema);
export const GenerationQuoteModel = modelOf("GenerationQuote", generationQuoteSchema);
export const ComponentDefinitionModel = modelOf("ComponentDefinition", componentDefinitionSchema);
export const ProviderJobModel = modelOf("ProviderJob", providerJobSchema);
export const GenerationTaskModel = modelOf("GenerationTask", generationTaskSchema);
export const GenerationProviderConfigModel = modelOf("GenerationProviderConfig", providerConfigSchema);
export const WorkModel = modelOf("Work", workSchema);
export const WorkShareSnapshotModel = modelOf("WorkShareSnapshot", workShareSnapshotSchema);
export const WorkFavoriteModel = modelOf("WorkFavorite", workFavoriteSchema);
export const WorkflowModel = modelOf("Workflow", workflowSchema);
export const WorkflowVersionModel = modelOf("WorkflowVersion", workflowVersionSchema);
export const WorkflowRunModel = modelOf("WorkflowRun", workflowRunSchema);
export const WorkflowRunNodeModel = modelOf("WorkflowRunNode", workflowRunNodeSchema);
export const WorkflowManifestModel = modelOf("WorkflowManifest", workflowManifestSchema);
export const CaseContentModel = modelOf("CaseContent", caseContentSchema);
export const CaseFavoriteModel = modelOf("CaseFavorite", caseFavoriteSchema);
export const WorkflowPurchaseModel = modelOf("WorkflowPurchase", workflowPurchaseSchema);
export const WorkflowCreatorIncomeModel = modelOf("WorkflowCreatorIncome", workflowCreatorIncomeSchema);
export const CreditTransactionModel = modelOf("CreditTransaction", creditTransactionSchema);
export const CreditRuleModel = modelOf("CreditRule", simpleConfigSchema);
export const RechargeSettingModel = modelOf("RechargeSetting", simpleConfigSchema);
export const PaymentOrderModel = modelOf("PaymentOrder", paymentOrderSchema);
export const PaymentProviderConfigModel = modelOf("PaymentProviderConfig", providerConfigSchema);
export const CryptoAcquiringSettingModel = modelOf("CryptoAcquiringSetting", cryptoAcquiringSettingSchema);
export const CryptoPaymentModel = modelOf("CryptoPayment", cryptoPaymentSchema);
export const TelegramStarsPaymentModel = modelOf("TelegramStarsPayment", telegramStarsPaymentSchema);
export const AgentProfileModel = modelOf("AgentProfile", agentProfileSchema);
export const AgentRelationModel = modelOf("AgentRelation", agentRelationSchema);
export const AgentCommissionModel = modelOf("AgentCommission", agentCommissionSchema);
export const AppConfigModel = modelOf("AppConfig", simpleConfigSchema);
export const AgreementModel = modelOf("Agreement", agreementSchema);
export const ExportTaskModel = modelOf("ExportTask", exportTaskSchema);
export const AuditLogModel = modelOf("AuditLog", auditLogSchema);
