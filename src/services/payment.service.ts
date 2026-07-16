import { createHmac, createVerify } from "node:crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import { PAYMENT_RUNTIME_PROVIDER } from "../config/business.js";
import { env, isProduction } from "../config/env.js";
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
import { answerTelegramPreCheckoutQuery, createTelegramStarsInvoice, sendTelegramBotMessage } from "../providers/telegram-stars.provider.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import { assertAppFeatureEnabled } from "./app-config.service.js";
import { createAgentCommissionsForPaidOrder } from "./agent.service.js";
import { adjustCredits } from "./credit.service.js";
import {
  assertCreditablePoints,
  paymentRateSnapshot,
  pointsFromCnyCents,
  pointsFromTelegramStars,
  TELEGRAM_STARS_PER_POINT,
  usdAmountForPoints
} from "./economy.service.js";
import { applyCryptoPaymentCredit } from "./wallet.service.js";

const PLATFORM_PAYMENT_PROVIDERS = ["wechat-pay", "alipay", "douyin-pay", "qq-pay"] as const;
type PlatformPaymentProvider = typeof PLATFORM_PAYMENT_PROVIDERS[number];
const TELEGRAM_WEB_APP_URL = "https://tma.seefactory.xyz/";
const TELEGRAM_SUPPORT_URL = "https://seefactory.xyz/help";
const TELEGRAM_TERMS_URL = "https://seefactory.xyz/help";
const TELEGRAM_PRIVACY_URL = "https://seefactory.xyz/help";

function telegramReplyMarkup() {
  return {
    inline_keyboard: [
      [{ text: "打开 seeFactory", web_app: { url: TELEGRAM_WEB_APP_URL } }],
      [
        { text: "支付与客服支持", url: TELEGRAM_SUPPORT_URL },
        { text: "服务协议", url: TELEGRAM_TERMS_URL }
      ]
    ]
  };
}

function telegramCommandName(text?: string) {
  const match = String(text || "").trim().match(/^\/([a-z_]+)(?:@\w+)?(?:\s|$)/i);
  return match?.[1]?.toLowerCase() || "";
}

function telegramCommandText(command: string) {
  if (["start", "app"].includes(command)) {
    return [
      "欢迎使用 seeFactory。",
      "",
      "点下方按钮打开 Telegram Mini App。TMA 内支持点数充值和本次生成直接支付，Telegram Stars 固定按 2 Stars = 1 点入账。"
    ].join("\n");
  }
  if (["paysupport", "support", "help"].includes(command)) {
    return [
      "seeFactory 支付支持",
      "",
      "1. Telegram Stars 可用于点数充值，也可用于本次生成直接支付。",
      "2. 固定换算：2 Stars = 1 点。",
      "3. 支付完成后，Telegram 会回调平台，系统自动入账；若页面未及时刷新，请回到 Mini App 手动刷新订单状态。",
      "4. 暂不提供自助退款入口；支付异常、未到账或订单过期请通过客服入口联系人工处理。",
      "",
      `支持页面：${TELEGRAM_SUPPORT_URL}`
    ].join("\n");
  }
  if (command === "terms") {
    return [
      "seeFactory 服务协议",
      "",
      "请在支持页面查看当前已发布的用户协议、创作条款和支付相关说明。",
      TELEGRAM_TERMS_URL
    ].join("\n");
  }
  if (command === "privacy") {
    return [
      "seeFactory 隐私政策",
      "",
      "请在支持页面查看当前已发布的隐私政策与数据处理说明。",
      TELEGRAM_PRIVACY_URL
    ].join("\n");
  }
  return "";
}

async function handleTelegramBotCommand(update: any) {
  const message = update?.message;
  const command = telegramCommandName(message?.text);
  if (!command) return null;
  const text = telegramCommandText(command);
  if (!text || !message?.chat?.id) return { accepted: true, type: "bot_command_ignored", command };
  const sent = await sendTelegramBotMessage({
    chatId: message.chat.id,
    text,
    replyMarkup: telegramReplyMarkup()
  });
  return { accepted: true, type: "bot_command", command, sent };
}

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
  generationQuoteId?: Types.ObjectId;
  channelOfferId?: Types.ObjectId;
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
    generationQuoteId: input.generationQuoteId,
    channelOfferId: input.channelOfferId,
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

function assertUsablePlatformIdentity(identity: any) {
  if (!identity?.providerUserId || identity.appId === "development") {
    throw new ApiError(401, "PLATFORM_IDENTITY_RELOGIN_REQUIRED", "请重新登录当前小程序后再发起支付", {
      action: "login"
    });
  }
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
  assertUsablePlatformIdentity(identity);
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
      starsPerPoint: existingStars.starsPerPoint ?? TELEGRAM_STARS_PER_POINT,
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
    starsPerPoint: TELEGRAM_STARS_PER_POINT,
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
    starsPerPoint: stars.starsPerPoint ?? TELEGRAM_STARS_PER_POINT,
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
  let creditedTransactionId = options.creditedTransactionId;

  const settlePaidOrder = async (session?: ClientSession) => {
    const orderQuery = PaymentOrderModel.findById(options.paymentOrderId);
    if (session) orderQuery.session(session);
    const order = assertFound(
      await orderQuery,
      "支付订单不存在"
    );

    if (order.status !== "paid") {
      order.status = "paid";
      order.paidAt = new Date();
      order.providerTradeNo = options.providerTradeNo || order.providerTradeNo;
      await order.save(session ? { session } : undefined);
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
  };

  const isTransactionUnsupported = (error: unknown) => {
    const maybe = error as { code?: number; message?: string };
    return maybe?.code === 20 && String(maybe.message || "").includes("Transaction numbers are only allowed");
  };

  const session = await mongoose.startSession();
  try {
    try {
      await session.withTransaction(async () => {
        await settlePaidOrder(session);
      });
    } catch (error) {
      if (!isTransactionUnsupported(error)) throw error;
      await settlePaidOrder();
    }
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

function normalizedPublicKey(publicKey?: string) {
  if (!publicKey) return "";
  return publicKey.includes("BEGIN")
    ? publicKey.replace(/\\n/g, "\n")
    : `-----BEGIN PUBLIC KEY-----\n${publicKey.match(/.{1,64}/g)?.join("\n") || publicKey}\n-----END PUBLIC KEY-----`;
}

function firstCallbackValue(value: unknown) {
  if (Array.isArray(value)) return value[0];
  return value;
}

function alipaySignContent(body: Record<string, unknown>) {
  return Object.keys(body || {})
    .filter((key) => key !== "sign" && key !== "sign_type")
    .filter((key) => firstCallbackValue(body[key]) !== undefined && firstCallbackValue(body[key]) !== "")
    .sort()
    .map((key) => `${key}=${String(firstCallbackValue(body[key]))}`)
    .join("&");
}

function verifyAlipayCallbackSignature(body: Record<string, unknown>, config: Record<string, any>) {
  const publicKey = normalizedPublicKey(config.alipayPublicKey || config.publicKey || env.ALIPAY_PUBLIC_KEY);
  if (!publicKey) {
    if (isProduction) {
      throw new ApiError(503, "ALIPAY_PUBLIC_KEY_REQUIRED", "生产环境支付宝回调必须配置支付宝平台公钥");
    }
    return;
  }

  const signature = String(firstCallbackValue(body.sign) || "");
  if (!signature) {
    throw new ApiError(401, "ALIPAY_CALLBACK_SIGNATURE_MISSING", "支付宝回调缺少 sign");
  }

  const signType = String(firstCallbackValue(body.sign_type) || "RSA2").toUpperCase();
  if (!["RSA", "RSA2"].includes(signType)) {
    throw new ApiError(401, "ALIPAY_CALLBACK_SIGN_TYPE_UNSUPPORTED", "支付宝回调签名类型不支持");
  }

  const algorithm = signType === "RSA" ? "RSA-SHA1" : "RSA-SHA256";
  const ok = createVerify(algorithm)
    .update(alipaySignContent(body), "utf8")
    .verify(publicKey, signature, "base64");
  if (!ok) {
    throw new ApiError(401, "ALIPAY_CALLBACK_SIGNATURE_INVALID", "支付宝回调签名无效");
  }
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

function assertAlipayCallbackMatchesOrder(body: any, order: any, config: Record<string, any>) {
  const configuredAppId = String(config.appId || env.ALIPAY_APP_ID || "");
  const callbackAppId = String(body?.app_id || body?.appId || "");
  if (configuredAppId && callbackAppId && callbackAppId !== configuredAppId) {
    throw new ApiError(401, "ALIPAY_CALLBACK_APP_ID_MISMATCH", "支付宝回调 AppID 与当前应用不一致");
  }

  const amountValue = body?.total_amount || body?.totalAmount;
  if (amountValue !== undefined && amountValue !== "") {
    const amountCents = Math.round(Number(amountValue) * 100);
    if (!Number.isFinite(amountCents) || amountCents !== Number(order.amount || 0)) {
      throw new ApiError(422, "ALIPAY_CALLBACK_AMOUNT_MISMATCH", "支付宝回调金额与订单金额不一致");
    }
  }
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
  const providerConfigPayload = (providerConfig?.configEncrypted as any) || {};
  const secret = providerConfigPayload.callbackSecret;
  const signature = Array.isArray(input.signature) ? input.signature[0] : input.signature;
  if (provider === "alipay") {
    verifyAlipayCallbackSignature(input.body as Record<string, unknown>, providerConfigPayload);
  } else if (secret) {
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
  if (provider === "alipay") {
    assertAlipayCallbackMatchesOrder(body, order, providerConfigPayload);
  }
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
  const commandResult = await handleTelegramBotCommand(update);
  if (commandResult) return commandResult;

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
