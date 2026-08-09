import assert from "node:assert/strict";
import type { Model } from "mongoose";
import {
  AgentCommissionModel,
  AgentRelationModel,
  AssetModel,
  AuditLogModel,
  AuthIdentityModel,
  AuthOAuthStateModel,
  AuthSessionModel,
  CryptoAcquiringSettingModel,
  CryptoPaymentModel,
  ExportTaskModel,
  GenerationQuoteModel,
  ModelCapabilityModel,
  PaymentOrderModel,
  PromptCaseModel,
  TelegramStarsPaymentModel,
  UserModel,
  WalletTransactionModel,
  WorkFavoriteModel,
  WorkModel,
  WorkShareSnapshotModel
} from "../src/models/index.js";

type IndexSpec = Record<string, 1 | -1 | "text">;
type IndexOptions = Record<string, unknown>;

function sameSpec(actual: Record<string, unknown>, expected: IndexSpec) {
  const actualEntries = Object.entries(actual);
  const expectedEntries = Object.entries(expected);
  return (
    actualEntries.length === expectedEntries.length &&
    actualEntries.every(([key, value], index) => {
      const [expectedKey, expectedValue] = expectedEntries[index];
      return key === expectedKey && value === expectedValue;
    })
  );
}

function assertIndex(model: Model<unknown>, expectedSpec: IndexSpec, expectedOptions: IndexOptions = {}) {
  const match = model.schema.indexes().find(([spec, options]) => {
    if (!sameSpec(spec as Record<string, unknown>, expectedSpec)) return false;
    const actualOptions = (options || {}) as Record<string, unknown>;
    return Object.entries(expectedOptions).every(([key, value]) => {
      try {
        assert.deepEqual(actualOptions[key], value);
        return true;
      } catch {
        return false;
      }
    });
  });

  assert.ok(
    match,
    `${model.modelName} must define index ${JSON.stringify(expectedSpec)} with options ${JSON.stringify(expectedOptions)}.`
  );
}

assertIndex(UserModel, { email: 1 }, { unique: true, sparse: true });
assertIndex(UserModel, { phone: 1 }, { unique: true, sparse: true });

assertIndex(AuthIdentityModel, { provider: 1, providerUserId: 1, appId: 1 }, { unique: true });
assertIndex(AuthSessionModel, { refreshTokenId: 1 }, { unique: true });
assertIndex(AuthSessionModel, { userId: 1, revokedAt: 1, expiresAt: 1 });
assertIndex(AuthOAuthStateModel, { stateHash: 1 }, { unique: true });
assertIndex(AuthOAuthStateModel, { expiresAt: 1 }, { expireAfterSeconds: 86400 });

assertIndex(PromptCaseModel, { category: 1, public: 1, sort: -1, createdAt: -1 });
assertIndex(PromptCaseModel, { title: "text", tags: "text", prompt: "text" });

assertIndex(AssetModel, { userId: 1, sourceAssetId: 1 }, {
  unique: true,
  partialFilterExpression: { sourceAssetId: { $type: "objectId" } }
});
assertIndex(ModelCapabilityModel, { publicEnabled: 1, publicSort: -1, pricePoints: 1 });
assertIndex(GenerationQuoteModel, { userId: 1, requestHash: 1, createdAt: -1 });
assertIndex(GenerationQuoteModel, { purgeAt: 1 }, {
  expireAfterSeconds: 0,
  name: "generation_quotes_unconsumed_ttl"
});

assertIndex(WorkModel, { userId: 1, deletedAt: 1, createdAt: -1 });
assertIndex(WorkModel, { userId: 1, toolKey: 1, createdAt: -1 });
assertIndex(WorkModel, { shareTicket: 1 }, { unique: true, sparse: true });
assertIndex(WorkModel, { galleryVisible: 1, galleryStatus: 1, galleryFeatured: -1, gallerySort: -1, galleryPublishedAt: -1 });
assertIndex(WorkShareSnapshotModel, { ticket: 1 }, { unique: true });
assertIndex(WorkShareSnapshotModel, { source: 1, workId: 1 });
assertIndex(WorkFavoriteModel, { userId: 1, workId: 1 }, { unique: true });
assertIndex(WorkFavoriteModel, { userId: 1, deletedAt: 1, createdAt: -1 });

assertIndex(WalletTransactionModel, { refType: 1, refId: 1, type: 1 }, { unique: true, sparse: true });

assertIndex(PaymentOrderModel, { orderNo: 1 }, { unique: true });
assertIndex(PaymentOrderModel, { userId: 1, createdAt: -1 });
assertIndex(PaymentOrderModel, { status: 1, createdAt: 1 });
assertIndex(PaymentOrderModel, { provider: 1, providerTradeNo: 1 }, { sparse: true });

assertIndex(CryptoPaymentModel, { paymentOrderId: 1 }, { unique: true, sparse: true });
assertIndex(CryptoPaymentModel, { bridgeOrderId: 1 }, { unique: true, sparse: true });
assertIndex(CryptoPaymentModel, { walletTransactionId: 1 }, { unique: true, sparse: true });
assertIndex(TelegramStarsPaymentModel, { paymentOrderId: 1 }, { unique: true });
assertIndex(TelegramStarsPaymentModel, { payload: 1 }, { unique: true });

assertIndex(AgentCommissionModel, { paymentOrderId: 1, agentId: 1, level: 1 }, { unique: true });
assertIndex(AgentCommissionModel, { status: 1, settleAt: 1, deletedAt: 1 });
assertIndex(AgentRelationModel, { userId: 1, status: 1, deletedAt: 1 });
assertIndex(AgentRelationModel, { userId: 1 }, {
  unique: true,
  partialFilterExpression: { status: "active", deletedAt: null }
});
assertIndex(CryptoAcquiringSettingModel, { bridgeProvider: 1, chainName: 1, token: 1 }, { unique: true });

assertIndex(ExportTaskModel, { status: 1, createdAt: -1 });
assertIndex(ExportTaskModel, { module: 1, createdAt: -1 });
assertIndex(AuditLogModel, { createdAt: -1 });
assertIndex(AuditLogModel, { module: 1, createdAt: -1 });
assertIndex(AuditLogModel, { actorId: 1, createdAt: -1 });

console.log(JSON.stringify({
  checked: [
    "user email and phone sparse unique indexes",
    "auth identity and session uniqueness",
    "OAuth state one-time and TTL indexes",
    "prompt case list and text search indexes",
    "reused asset provenance uniqueness",
    "public generation channel ordering",
    "generation quote lookup and unconsumed-only TTL indexes",
    "work owner list, tool filter, share ticket, gallery and favorite indexes",
    "wallet transaction idempotency index",
    "payment order list and callback lookup indexes",
    "crypto and Telegram payment idempotency indexes",
    "agent commission idempotency index",
    "agent commission due settlement index",
    "agent relation user/status lookup index",
    "agent relation single active binding index",
    "crypto acquiring unique chain/token index",
    "export task list indexes",
    "audit log chronological and scoped list indexes"
  ]
}, null, 2));
