import { createHmac } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { PAYMENT_RUNTIME_PROVIDER } from "../config/business.js";
import { isProduction } from "../config/env.js";
import {
  AuthIdentityModel,
  CreditTransactionModel,
  CryptoAcquiringSettingModel,
  CryptoPaymentModel,
  PaymentOrderModel,
  PaymentProviderConfigModel,
  TelegramStarsPaymentModel
} from "../models/index.js";
import { createBridgeOrder, fetchBridgeOrderStatus, findCryptoToken, mapBridgeStatus } from "../providers/crypto-bridge.provider.js";
import { createPlatformPayment } from "../providers/platform-pay.provider.js";
import { answerTelegramPreCheckoutQuery, createTelegramStarsInvoice } from "../providers/telegram-stars.provider.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import { assertAppFeatureEnabled } from "./app-config.service.js";
import { createAgentCommissionsForPaidOrder } from "./agent.service.js";
import { adjustCredits } from "./credit.service.js";
import {
  assertCreditablePoints,
  paymentRateSnapshot,
  pointsFromCnyCents,
  pointsFromTelegramStars,
  usdAmountForPoints
} from "./economy.service.js";
import { applyCryptoPaymentCredit } from "./wallet.service.js";

const PLATFORM_PAYMENT_PROVIDERS = ["wechat-pay", "alipay", "douyin-pay", "qq-pay"] as const;
type PlatformPaymentProvider = typeof PLATFORM_PAYMENT_PROVIDERS[number];

export function allowedProvidersForRuntime(runtime: string) {
  const allowed = PAYMENT_RUNTIME_PROVIDER[runtime];
  if (!allowed) {
    throw new ApiError(400, "CLIENT_RUNTIME_UNSUPPORTED", "不支持的客户端运行端");
  }
  if (isProduction && (runtime === "dev" || allowed.includes("mock"))) {
    throw new ApiError(403, "PAYMENT_DEV_RUNTIME_FORBIDDEN", "生产环境禁止使用开发支付运行端");
  }
  return allowed;
}

export async function providerForRuntime(runtime: string) {
  const allowed = allowedProvidersForRuntime(runtime);
  const configured = await PaymentProviderConfigModel.findOne({
    provider: { $in: allowed },
    enabled: true,
    deletedAt: null
  }).sort({ sort: 1 }).lean() as { provider?: string } | null;

  if (configured?.provider) {
    if (isProduction && configured.provider === "mock") {
      throw new ApiError(403, "PAYMENT_MOCK_FORBIDDEN", "生产环境禁止使用 mock 支付渠道");
    }
    return configured.provider;
  }
  if (isProduction) {
    throw new ApiError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "当前运行端暂未启用可用支付渠道", { retryable: true });
  }
  return allowed[0];
}

export async function createPaymentOrder(input: {
  userId: Types.ObjectId;
  amountCents: number;
  clientRuntime: string;
  payScene: "recharge" | "generation";
  generationTaskId?: Types.ObjectId;
}) {
  await assertAppFeatureEnabled(input.payScene === "recharge" ? "recharge" : "generation");

  const sourceAmount = input.amountCents / 100;
  const points = pointsFromCnyCents(input.amountCents);
  assertCreditablePoints(points, "amountCents");
  const rateSnapshot = paymentRateSnapshot({
    sourceCurrency: "CNY",
    sourceAmount,
    creditedPoints: points
  });
  return PaymentOrderModel.create({
    userId: input.userId,
    orderNo: `SF${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    provider: await providerForRuntime(input.clientRuntime),
    clientRuntime: input.clientRuntime,
    amount: input.amountCents,
    points,
    ...rateSnapshot,
    payScene: input.payScene,
    generationTaskId: input.generationTaskId,
    status: "pending"
  });
}

async function identityForRuntime(userId: Types.ObjectId, runtime: string) {
  return AuthIdentityModel.findOne({
    userId,
    provider: runtime,
    deletedAt: null
  }).sort({ createdAt: -1 }).lean();
}

function normalizeCryptoChain(value: string) {
  const normalized = String(value || "").trim().toLowerCase();
  const aliases: Record<string, string> = {
    trc20: "tron",
    tron: "tron",
    eth: "ethereum",
    erc20: "ethereum",
    ethereum: "ethereum",
    bnb: "bsc",
    bsc: "bsc",
    bep20: "bsc",
    matic: "polygon",
    polygon: "polygon",
    arbitrum: "arbitrum",
    arb: "arbitrum",
    base: "base",
    sol: "solana",
    solana: "solana",
    ton: "ton"
  };
  return aliases[normalized] || normalized;
}

function cnyCentsToUsdString(amountCents: number) {
  return usdAmountForPoints(pointsFromCnyCents(amountCents)).toFixed(6).replace(/\.?0+$/, "");
}

function cryptoBridgeStatusToOrderStatus(status: string): "paid" | "closed" | "failed" | "pending" {
  if (status === "paid") return "paid";
  if (status === "expired") return "closed";
  if (status === "failed") return "failed";
  return "pending";
}

function cryptoPaymentPayload(crypto: any, order?: any) {
  return {
    id: crypto._id,
    paymentOrderId: crypto.paymentOrderId || order?._id,
    bridgeProvider: crypto.bridgeProvider || "crypto_bridge",
    configured: true,
    amount: crypto.amount ?? 0,
    amountCents: crypto.amountCents ?? order?.amount ?? 0,
    currency: crypto.currency || "USD",
    points: crypto.points ?? order?.points ?? 0,
    sourceCurrency: crypto.sourceCurrency || order?.sourceCurrency,
    sourceAmount: crypto.sourceAmount ?? order?.sourceAmount,
    pointRate: crypto.pointRate ?? order?.pointRate,
    roundingMode: crypto.roundingMode || order?.roundingMode,
    creditedPoints: crypto.creditedPoints ?? order?.creditedPoints,
    rateVersion: crypto.rateVersion || order?.rateVersion,
    chainName: crypto.chainName,
    token: crypto.token,
    payChain: crypto.payChain,
    payToken: crypto.payToken || crypto.token,
    payBridgeCurrency: crypto.payBridgeCurrency || crypto.payCurrency,
    payCurrency: crypto.payCurrency,
    payAmount: crypto.payAmount,
    depositAddress: crypto.bridgeDepositAddress,
    bridgeDepositAddress: crypto.bridgeDepositAddress,
    expiresAt: crypto.expiresAt,
    status: crypto.status,
    bridgeStatus: crypto.bridgeStatus,
    paidAt: crypto.paidAt,
    createdAt: crypto.createdAt,
    updatedAt: crypto.updatedAt
  };
}

async function activeCryptoBridgeSetting() {
  const settings = await CryptoAcquiringSettingModel.find({
    bridgeProvider: "crypto_bridge",
    active: true,
    enabled: true,
    deletedAt: null
  }).sort({ updatedAt: -1 });
  if (!settings.length) {
    throw new ApiError(503, "crypto_acquiring_not_configured", "充值暂不可用，请联系管理员配置收单地址", { retryable: true });
  }
  if (settings.length > 1) {
    throw new ApiError(409, "crypto_acquiring_active_conflict", "存在多个 active 收单配置，请管理员保留唯一 active 配置");
  }
  const setting = settings[0] as any;
  const bridgeCurrency = String(setting.bridgeCurrency || setting.payCurrency || "").trim();
  const receiveAddress = String(setting.receiveAddress || setting.configEncrypted?.receiveAddress || "").trim();
  if (!bridgeCurrency) {
    throw new ApiError(503, "crypto_acquiring_not_configured", "平台收单币种未配置");
  }
  if (!receiveAddress) {
    throw new ApiError(503, "bridge_receive_address_missing", "平台收款地址未配置");
  }
  return {
    setting,
    bridgeCurrency,
    receiveAddress,
    chain: String(setting.chain || setting.chainName || "").toLowerCase(),
    token: String(setting.token || "")
  };
}

export async function createCryptoOrder(input: {
  userId: Types.ObjectId;
  paymentOrderId: string;
  chainName: string;
  token: string;
}) {
  const order = assertFound(
    await PaymentOrderModel.findOne({ _id: input.paymentOrderId, userId: input.userId, deletedAt: null }),
    "支付订单不存在"
  );
  if (order.status !== "pending") {
    throw new ApiError(400, "PAYMENT_ORDER_NOT_PENDING", "该订单当前不可创建支付");
  }
  if (order.provider !== "crypto_bridge") {
    throw new ApiError(400, "PAYMENT_PROVIDER_MISMATCH", "该订单不支持 Crypto 支付");
  }

  const existingCrypto = await CryptoPaymentModel.findOne({
    userId: input.userId,
    paymentOrderId: order._id,
    deletedAt: null
  });
  if (existingCrypto) {
    return cryptoPaymentPayload(existingCrypto, order);
  }

  const chainCode = normalizeCryptoChain(input.chainName);
  const pay = findCryptoToken(chainCode, input.token as any);
  const receive = await activeCryptoBridgeSetting();
  const amountUsd = cnyCentsToUsdString(order.amount);
  const cryptoRateSnapshot = paymentRateSnapshot({
    sourceCurrency: "USD",
    sourceAmount: amountUsd,
    creditedPoints: order.points
  });
  const bridgeOrder = await createBridgeOrder({
    fromCurrency: pay.bridgeCurrency,
    toCurrency: receive.bridgeCurrency,
    amount: amountUsd,
    receiveAddress: receive.receiveAddress
  });
  const localStatus = mapBridgeStatus(bridgeOrder.status);

  const crypto = await CryptoPaymentModel.create({
    userId: input.userId,
    paymentOrderId: order._id,
    bridgeProvider: "crypto_bridge",
    amount: Number(amountUsd),
    amountCents: order.amount,
    payAmount: bridgeOrder.payAmount || amountUsd,
    payCurrency: pay.bridgeCurrency,
    currency: "USD",
    points: order.points,
    ...cryptoRateSnapshot,
    status: localStatus,
    chainName: pay.label,
    token: pay.token,
    payChain: pay.chain,
    payToken: pay.token,
    payBridgeCurrency: pay.bridgeCurrency,
    receiveChain: receive.chain,
    receiveToken: receive.token,
    receiveBridgeCurrency: receive.bridgeCurrency,
    receiveAddress: receive.receiveAddress,
    cnyUsdRate: cryptoRateSnapshot.pointRate,
    bridgeOrderId: bridgeOrder.orderId,
    bridgeToken: bridgeOrder.token,
    bridgeDepositAddress: bridgeOrder.depositAddress,
    bridgeReceiveAddress: receive.receiveAddress,
    bridgeFromCurrency: bridgeOrder.fromCcy || pay.bridgeCurrency,
    bridgeToCurrency: bridgeOrder.toCcy || receive.bridgeCurrency,
    bridgeReceiveAmount: bridgeOrder.receiveAmount,
    bridgeStatus: bridgeOrder.status,
    rawCreateResponse: bridgeOrder.raw,
    expiresAt: bridgeOrder.expiresAt
  });

  order.cryptoPaymentId = crypto._id;
  await order.save();

  return cryptoPaymentPayload(crypto, order);
}

export async function createPlatformPaymentOrder(input: {
  userId: Types.ObjectId;
  paymentOrderId: string;
}) {
  const order = assertFound(
    await PaymentOrderModel.findOne({ _id: input.paymentOrderId, userId: input.userId, deletedAt: null }),
    "支付订单不存在"
  );
  if (order.status !== "pending") {
    throw new ApiError(400, "PAYMENT_ORDER_NOT_PENDING", "该订单当前不可创建支付");
  }
  if (!PLATFORM_PAYMENT_PROVIDERS.includes(order.provider as any)) {
    throw new ApiError(400, "PAYMENT_PROVIDER_MISMATCH", "该订单不支持平台小程序支付");
  }

  const providerConfig = assertFound(
    await PaymentProviderConfigModel.findOne({
      provider: order.provider,
      enabled: true,
      deletedAt: null
    }).sort({ sort: 1 }).lean(),
    "支付渠道配置不存在或未启用"
  ) as any;
  const identity = await identityForRuntime(input.userId, order.clientRuntime) as any;
  const payment = await createPlatformPayment({
    provider: order.provider as any,
    orderNo: order.orderNo,
    amountCents: order.amount,
    subject: order.payScene === "generation" ? "seeFactory 生成付费" : "seeFactory 点数充值",
    openId: identity?.providerUserId,
    config: (providerConfig.configEncrypted || {}) as any
  });

  order.providerTradeNo = payment.providerTradeNo || order.providerTradeNo;
  order.providerPayload = {
    configured: payment.configured,
    invokeType: payment.invokeType,
    providerTradeNo: payment.providerTradeNo,
    expiresAt: payment.expiresAt,
    raw: payment.raw
  };
  await order.save();

  return {
    paymentOrderId: order._id,
    orderNo: order.orderNo,
    provider: order.provider,
    clientRuntime: order.clientRuntime,
    configured: payment.configured,
    invokeType: payment.invokeType,
    providerTradeNo: payment.providerTradeNo,
    payParams: payment.payParams,
    expiresAt: payment.expiresAt
  };
}

export async function createTelegramStarsOrder(input: {
  userId: Types.ObjectId;
  paymentOrderId: string;
}) {
  const order = assertFound(
    await PaymentOrderModel.findOne({ _id: input.paymentOrderId, userId: input.userId, deletedAt: null }),
    "支付订单不存在"
  );
  if (order.status !== "pending") {
    throw new ApiError(400, "PAYMENT_ORDER_NOT_PENDING", "该订单当前不可创建支付");
  }
  if (order.provider !== "telegram-stars") {
    throw new ApiError(400, "PAYMENT_PROVIDER_MISMATCH", "该订单不支持 Telegram Stars 支付");
  }

  const existingStars = await TelegramStarsPaymentModel.findOne({
    userId: input.userId,
    paymentOrderId: order._id,
    deletedAt: null
  });
  if (existingStars) {
    return {
      id: existingStars._id,
      paymentOrderId: order._id,
      configured: Boolean(existingStars.invoiceLink),
      currency: "XTR",
      starsAmount: existingStars.starsAmount,
      points: existingStars.points,
      sourceCurrency: existingStars.sourceCurrency,
      sourceAmount: existingStars.sourceAmount,
      pointRate: existingStars.pointRate,
      roundingMode: existingStars.roundingMode,
      creditedPoints: existingStars.creditedPoints,
      rateVersion: existingStars.rateVersion,
      invoiceLink: existingStars.invoiceLink,
      payload: existingStars.payload,
      expiresAt: existingStars.expiresAt,
      status: existingStars.status
    };
  }

  const invoice = await createTelegramStarsInvoice({
    orderNo: order.orderNo,
    amountCents: order.amount,
    points: order.points
  });
  const starsPoints = pointsFromTelegramStars(invoice.starsAmount);
  if (starsPoints < Number(order.points || 0)) {
    throw new ApiError(422, "TELEGRAM_STARS_POINTS_INSUFFICIENT", "Telegram Stars 金额不足以覆盖订单点数");
  }
  const starsRateSnapshot = paymentRateSnapshot({
    sourceCurrency: "TELEGRAM_STARS",
    sourceAmount: invoice.starsAmount,
    creditedPoints: starsPoints
  });
  const stars = await TelegramStarsPaymentModel.create({
    userId: input.userId,
    paymentOrderId: order._id,
    amountCents: order.amount,
    starsAmount: invoice.starsAmount,
    points: starsPoints,
    ...starsRateSnapshot,
    invoiceLink: invoice.invoiceLink,
    payload: invoice.payload,
    status: "PENDING",
    expiresAt: invoice.expiresAt
  });
  order.telegramStarsPaymentId = stars._id;
  await order.save();
  return {
    id: stars._id,
    paymentOrderId: order._id,
    configured: invoice.configured,
    currency: "XTR",
    starsAmount: invoice.starsAmount,
    points: stars.points,
    sourceCurrency: stars.sourceCurrency,
    sourceAmount: stars.sourceAmount,
    pointRate: stars.pointRate,
    roundingMode: stars.roundingMode,
    creditedPoints: stars.creditedPoints,
    rateVersion: stars.rateVersion,
    invoiceLink: invoice.invoiceLink,
    payload: invoice.payload,
    expiresAt: invoice.expiresAt,
    status: stars.status
  };
}

async function markPaymentOrderPaid(options: {
  paymentOrderId: Types.ObjectId;
  providerTradeNo?: string;
  creditedTransactionId?: Types.ObjectId;
  operatorId?: Types.ObjectId;
  creditReason?: string;
}) {
  const session = await mongoose.startSession();
  let creditedTransactionId = options.creditedTransactionId;
  try {
    await session.withTransaction(async () => {
      const order = assertFound(
        await PaymentOrderModel.findById(options.paymentOrderId).session(session),
        "支付订单不存在"
      );

      if (order.status !== "paid") {
        order.status = "paid";
        order.paidAt = new Date();
        order.providerTradeNo = options.providerTradeNo || order.providerTradeNo;
        await order.save({ session });
      }

      if (!creditedTransactionId && Number(order.points || 0) > 0) {
        const creditType = order.payScene === "generation" ? "direct_pay_grant" : "recharge";
        const transaction = await adjustCredits({
          userId: order.userId,
          type: creditType,
          amount: order.points,
          reason: options.creditReason || `${order.provider}_paid`,
          relatedId: order._id,
          operatorId: options.operatorId,
          idempotencyKey: `${creditType}:${order._id.toString()}`,
          session
        });
        creditedTransactionId = transaction._id;
      }
    });
  } finally {
    await session.endSession();
  }

  const order = assertFound(await PaymentOrderModel.findById(options.paymentOrderId), "支付订单不存在");
  await createAgentCommissionsForPaidOrder(order as any);
  return {
    order,
    creditedTransactionId
  };
}

export async function adminMarkPaymentOrderPaid(input: {
  paymentOrderId: string;
  providerTradeNo?: string;
  operatorId?: Types.ObjectId;
}) {
  const order = assertFound(
    await PaymentOrderModel.findOne({ _id: input.paymentOrderId, deletedAt: null }),
    "支付订单不存在"
  );
  const previousStatus = order.status;
  const paidResult = await markPaymentOrderPaid({
    paymentOrderId: order._id,
    providerTradeNo: input.providerTradeNo,
    operatorId: input.operatorId,
    creditReason: "admin_mark_paid"
  });
  const paidOrder = paidResult.order;
  paidOrder.providerPayload = {
    ...(paidOrder.providerPayload as any || {}),
    adminMarkedPaidAt: new Date(),
    adminMarkedPaidBy: input.operatorId,
    previousStatus
  };
  await paidOrder.save();
  return {
    order: paidOrder,
    changed: previousStatus !== "paid"
  };
}

export async function adminUpdatePaymentOrderStatus(input: {
  paymentOrderId: string;
  status: "closed" | "failed";
  operatorId?: Types.ObjectId;
}) {
  const order = assertFound(
    await PaymentOrderModel.findOne({ _id: input.paymentOrderId, deletedAt: null }),
    "支付订单不存在"
  );
  if (order.status === "paid") {
    throw new ApiError(400, "PAYMENT_ORDER_PAID_IMMUTABLE", "已支付订单不能人工关闭或标记失败");
  }
  const previousStatus = order.status;
  if (previousStatus !== input.status) {
    order.status = input.status;
    order.providerPayload = {
      ...(order.providerPayload as any || {}),
      adminMarkedStatusAt: new Date(),
      adminMarkedStatusBy: input.operatorId,
      previousStatus,
      adminStatus: input.status
    };
    await order.save();
  }
  return {
    order,
    changed: previousStatus !== input.status
  };
}

function bodySignature(body: unknown, secret: string) {
  return createHmac("sha256", secret).update(JSON.stringify(body || {})).digest("hex");
}

function callbackOrderNo(body: any) {
  return String(
    body?.out_trade_no ||
    body?.outTradeNo ||
    body?.out_order_no ||
    body?.order_no ||
    body?.orderNo ||
    body?.merchant_order_no ||
    body?.merchantOrderNo ||
    body?.data?.out_trade_no ||
    body?.data?.order_no ||
    ""
  );
}

function callbackTradeNo(body: any) {
  return String(
    body?.trade_no ||
    body?.transaction_id ||
    body?.transactionId ||
    body?.payment_id ||
    body?.providerTradeNo ||
    body?.data?.trade_no ||
    body?.data?.transaction_id ||
    ""
  );
}

function callbackPaid(provider: PlatformPaymentProvider, body: any) {
  const status = String(
    body?.trade_status ||
    body?.tradeState ||
    body?.trade_state ||
    body?.status ||
    body?.pay_status ||
    body?.data?.trade_status ||
    body?.data?.status ||
    ""
  ).toUpperCase();
  if (provider === "alipay") return ["TRADE_SUCCESS", "TRADE_FINISHED", "SUCCESS", "PAID"].includes(status);
  return ["SUCCESS", "PAID", "COMPLETED", "TRADE_SUCCESS", "TRADE_FINISHED"].includes(status);
}

export async function applyPlatformPaymentCallback(input: {
  provider: string;
  body: unknown;
  signature?: string | string[];
}) {
  if (!PLATFORM_PAYMENT_PROVIDERS.includes(input.provider as any)) {
    throw new ApiError(400, "PAYMENT_PROVIDER_UNSUPPORTED", "暂不支持该平台支付回调");
  }
  const provider = input.provider as PlatformPaymentProvider;
  const providerConfig = await PaymentProviderConfigModel.findOne({
    provider,
    enabled: true,
    deletedAt: null
  }).sort({ sort: 1 }).lean() as any;
  const secret = (providerConfig?.configEncrypted as any)?.callbackSecret;
  const signature = Array.isArray(input.signature) ? input.signature[0] : input.signature;
  if (secret) {
    const expected = bodySignature(input.body, secret);
    if (!signature || signature !== expected) {
      throw new ApiError(401, "PAYMENT_CALLBACK_SIGNATURE_INVALID", "支付回调签名无效");
    }
  } else if (isProduction) {
    throw new ApiError(503, "PAYMENT_CALLBACK_SIGNATURE_REQUIRED", "生产环境平台支付回调必须配置 callbackSecret");
  }

  const body = input.body as any;
  const orderNo = callbackOrderNo(body);
  if (!orderNo) {
    throw new ApiError(422, "PAYMENT_CALLBACK_ORDER_MISSING", "支付回调缺少商户订单号");
  }
  const order = assertFound(
    await PaymentOrderModel.findOne({ orderNo, provider, deletedAt: null }),
    "支付订单不存在"
  );
  order.providerPayload = {
    ...(order.providerPayload as any || {}),
    lastCallbackAt: new Date(),
    lastCallbackStatus: body?.trade_status || body?.trade_state || body?.status || body?.data?.status,
    callbackProvider: provider
  };
  if (callbackPaid(provider, body)) {
    await order.save();
    await markPaymentOrderPaid({
      paymentOrderId: order._id,
      providerTradeNo: callbackTradeNo(body) || order.providerTradeNo
    });
  } else {
    await order.save();
  }
  return {
    accepted: true,
    provider,
    orderNo,
    paid: callbackPaid(provider, body)
  };
}

export async function syncCryptoPaymentStatus(cryptoPaymentId: string) {
  const crypto = assertFound(
    await CryptoPaymentModel.findOne({ _id: cryptoPaymentId, deletedAt: null }),
    "Crypto 订单不存在"
  );
  if (crypto.bridgeProvider !== "crypto_bridge") {
    throw new ApiError(400, "CRYPTO_BRIDGE_PROVIDER_UNSUPPORTED", "当前 Crypto bridge 暂不支持手动同步");
  }
  if (!crypto.bridgeOrderId || !crypto.bridgeToken) {
    throw new ApiError(422, "CRYPTO_BRIDGE_ORDER_MISSING", "Crypto 订单缺少 bridgeOrderId 或 token，无法同步");
  }

  const rawStatus = await fetchBridgeOrderStatus({
    orderId: crypto.bridgeOrderId,
    token: crypto.bridgeToken
  });
  const root = (rawStatus as any).data && typeof (rawStatus as any).data === "object" ? (rawStatus as any).data : rawStatus as any;
  const bridgeStatus = String(root.status || "");
  const localStatus = mapBridgeStatus(bridgeStatus);
  crypto.bridgeStatus = bridgeStatus || crypto.bridgeStatus;
  crypto.status = localStatus;
  crypto.payAmount = String(root.amount || root.fromAmount || crypto.payAmount);
  crypto.payCurrency = String(root.fromCcy || crypto.payCurrency);
  crypto.rawStatusResponse = rawStatus;

  if (localStatus === "paid" && crypto.paymentOrderId) {
    const paidResult = await markPaymentOrderPaid({
      paymentOrderId: crypto.paymentOrderId,
      providerTradeNo: crypto.bridgeOrderId,
      creditedTransactionId: crypto.creditedTransactionId,
      creditReason: "crypto_bridge_paid"
    });
    if (!crypto.creditedTransactionId && paidResult.creditedTransactionId) {
      crypto.creditedTransactionId = paidResult.creditedTransactionId;
    }
    crypto.paidAt = new Date();
  } else if (localStatus === "paid") {
    await crypto.save();
    const credited = await applyCryptoPaymentCredit(crypto._id.toString(), bridgeStatus || "DONE", rawStatus);
    return {
      crypto: credited || await CryptoPaymentModel.findById(crypto._id),
      providerStatus: rawStatus
    };
  } else if ((localStatus === "expired" || localStatus === "failed") && crypto.paymentOrderId) {
    await PaymentOrderModel.updateOne(
      { _id: crypto.paymentOrderId, status: "pending" },
      {
        status: cryptoBridgeStatusToOrderStatus(localStatus),
        providerTradeNo: crypto.bridgeOrderId,
        providerPayload: {
          providerStatus: bridgeStatus,
          syncedAt: new Date()
        }
      }
    );
  }

  await crypto.save();
  return {
    crypto,
    providerStatus: rawStatus
  };
}

export async function syncPendingCryptoPaymentOrders(limit = 50) {
  const payments = await CryptoPaymentModel.find({
    bridgeProvider: "crypto_bridge",
    paymentOrderId: { $exists: true, $ne: null },
    bridgeOrderId: { $exists: true, $ne: "" },
    bridgeToken: { $exists: true, $ne: "" },
    deletedAt: null,
    $or: [
      { status: { $in: ["pending", "processing"] } },
      { status: "paid", creditedTransactionId: null }
    ]
  }).sort({ createdAt: 1 }).limit(limit).select("_id").lean();

  const results = [];
  for (const payment of payments as any[]) {
    try {
      results.push(await syncCryptoPaymentStatus(payment._id.toString()));
    } catch (error) {
      results.push({
        id: payment._id.toString(),
        error: error instanceof Error ? error.message : "sync failed"
      });
    }
  }
  return results;
}

export async function handleTelegramStarsUpdate(update: any) {
  const preCheckout = update?.pre_checkout_query;
  if (preCheckout?.id) {
    const stars = await TelegramStarsPaymentModel.findOne({ payload: preCheckout.invoice_payload, deletedAt: null });
    const ok = Boolean(stars && stars.status === "PENDING" && stars.expiresAt > new Date());
    await answerTelegramPreCheckoutQuery(preCheckout.id, ok, ok ? undefined : "订单不存在或已过期");
    return { accepted: true, type: "pre_checkout_query", ok };
  }

  const successfulPayment = update?.message?.successful_payment;
  if (!successfulPayment?.invoice_payload) {
    return { accepted: true, type: "ignored" };
  }

  const stars = assertFound(
    await TelegramStarsPaymentModel.findOne({ payload: successfulPayment.invoice_payload, deletedAt: null }),
    "Telegram Stars 订单不存在"
  );
  const paidStarsAmount = Number(successfulPayment.total_amount || stars.starsAmount || 0);
  const paidStarsPoints = pointsFromTelegramStars(paidStarsAmount);
  if (paidStarsAmount !== Number(stars.starsAmount || 0) || paidStarsPoints < Number(stars.points || stars.creditedPoints || 0)) {
    stars.status = "FAILED";
    await stars.save();
    throw new ApiError(422, "TELEGRAM_STARS_CALLBACK_AMOUNT_INVALID", "Telegram Stars 回调金额异常，已拒绝入账");
  }
  stars.status = "PAID";
  stars.telegramPaymentChargeId = successfulPayment.telegram_payment_charge_id || stars.telegramPaymentChargeId;
  stars.providerPaymentChargeId = successfulPayment.provider_payment_charge_id || stars.providerPaymentChargeId;

  const paidResult = await markPaymentOrderPaid({
    paymentOrderId: stars.paymentOrderId,
    providerTradeNo: stars.telegramPaymentChargeId,
    creditedTransactionId: stars.creditedTransactionId,
    creditReason: "telegram_stars_paid"
  });
  if (!stars.creditedTransactionId && paidResult.creditedTransactionId) {
    stars.creditedTransactionId = paidResult.creditedTransactionId;
  }
  await stars.save();
  return { accepted: true, type: "successful_payment", status: stars.status };
}
