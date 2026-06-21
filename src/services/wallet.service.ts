import mongoose, { Types } from "mongoose";
import { env } from "../config/env.js";
import {
  CryptoPaymentModel,
  WalletAccountModel,
  WalletTransactionModel,
  WalletWithdrawalAddressModel
} from "../models/index.js";
import {
  CRYPTO_RECHARGE_OPTIONS,
  fetchBridgeOrderStatus,
  mapBridgeStatus
} from "../providers/crypto-bridge.provider.js";
import { ApiError, assertFound } from "../utils/apiError.js";

export function throwWalletRechargeClosed(): never {
  throw new ApiError(403, "WALLET_RECHARGE_DISABLED", "钱包充值已关闭，请使用点数充值入口购买点数");
}

export function throwWalletWithdrawalClosed(): never {
  throw new ApiError(410, "WALLET_WITHDRAWAL_CLOSED", "提现通道已关闭，仅保留历史提现记录查看");
}

export function walletPaymentMessages() {
  const zh = {
    rechargeTitle: "历史钱包记录",
    rechargeUnavailable: "充值暂不可用，请联系管理员配置收单地址",
    createOrder: "购买点数请使用点数充值入口",
    payChain: "支付链",
    payToken: "支付代币",
    depositAddress: "打币地址",
    copyAddress: "复制地址",
    orderPending: "等待支付",
    orderProcessing: "确认中",
    orderPaid: "已到账",
    orderExpired: "订单已过期",
    withdrawalTitle: "提现已关闭",
    withdrawalAddress: "提现地址",
    saveWithdrawalAddress: "保存提现地址",
    submitWithdrawal: "提现通道已关闭",
    insufficientBalance: "余额不足",
    payoutRefRequired: "标记已打款必须填写付款凭证"
  };
  const en = {
    rechargeTitle: "Wallet Recharge",
    rechargeUnavailable: "Recharge is unavailable. Please contact an administrator to configure acquiring.",
    createOrder: "Create Recharge Order",
    payChain: "Payment Chain",
    payToken: "Payment Token",
    depositAddress: "Deposit Address",
    copyAddress: "Copy Address",
    orderPending: "Waiting for Payment",
    orderProcessing: "Confirming",
    orderPaid: "Credited",
    orderExpired: "Order Expired",
    withdrawalTitle: "Withdrawal Management",
    withdrawalAddress: "Withdrawal Address",
    saveWithdrawalAddress: "Save Withdrawal Address",
    submitWithdrawal: "Submit Withdrawal",
    insufficientBalance: "Insufficient balance",
    payoutRefRequired: "A payout reference is required before marking as paid"
  };
  const ru = {
    rechargeTitle: "Пополнение кошелька",
    rechargeUnavailable: "Пополнение недоступно. Обратитесь к администратору для настройки приема.",
    createOrder: "Создать заявку на пополнение",
    payChain: "Сеть оплаты",
    payToken: "Токен оплаты",
    depositAddress: "Адрес для депозита",
    copyAddress: "Скопировать адрес",
    orderPending: "Ожидает оплаты",
    orderProcessing: "Подтверждается",
    orderPaid: "Зачислено",
    orderExpired: "Заявка истекла",
    withdrawalTitle: "Управление выводом",
    withdrawalAddress: "Адрес вывода",
    saveWithdrawalAddress: "Сохранить адрес вывода",
    submitWithdrawal: "Отправить заявку на вывод",
    insufficientBalance: "Недостаточно средств",
    payoutRefRequired: "Для отметки выплаты нужен платежный идентификатор"
  };
  return { zh, en, ru };
}

export async function getOrCreateWalletAccount(userId: Types.ObjectId) {
  const existing = await WalletAccountModel.findOne({ userId, deletedAt: null });
  if (existing) return existing;
  try {
    return await WalletAccountModel.create({
      userId,
      currency: env.WALLET_CURRENCY,
      availableBalance: 0,
      frozenBalance: 0,
      totalRecharged: 0
    });
  } catch {
    return assertFound(await WalletAccountModel.findOne({ userId, deletedAt: null }), "钱包账户不存在");
  }
}

export async function getWalletOverview(userId: Types.ObjectId) {
  const account = await WalletAccountModel.findOne({ userId, deletedAt: null }).lean();
  return {
    account: account || {
      userId,
      currency: env.WALLET_CURRENCY,
      availableBalance: 0,
      frozenBalance: 0,
      totalRecharged: 0,
      historicalOnly: true
    },
    options: {
      currency: env.WALLET_CURRENCY,
      minRechargeAmount: env.WALLET_MIN_RECHARGE_AMOUNT,
      minWithdrawalAmount: env.MIN_WITHDRAWAL_AMOUNT,
      walletRechargeEnabled: false,
      withdrawalEnabled: false
    }
  };
}

export async function getRechargeOptions() {
  return {
    currency: env.WALLET_CURRENCY,
    minRechargeAmount: env.WALLET_MIN_RECHARGE_AMOUNT,
    chains: CRYPTO_RECHARGE_OPTIONS,
    acquiringConfigured: false,
    walletRechargeEnabled: false,
    withdrawalEnabled: false,
    unavailableReason: "钱包充值和提现已关闭，请使用点数充值入口购买点数",
    activeReceiving: null
  };
}

export async function createCryptoWalletOrder(input: {
  userId: Types.ObjectId;
  amount: number | string;
  payChain: string;
  payToken: string;
}) {
  throwWalletRechargeClosed();
}

export async function applyCryptoPaymentCredit(paymentId: string, bridgeStatus: string, raw: unknown) {
  if (String(bridgeStatus || "").toUpperCase() !== "DONE") return;
  const session = await mongoose.startSession();
  try {
    let paymentResult: any = null;
    await session.withTransaction(async () => {
      const payment: any = await CryptoPaymentModel.findById(paymentId).session(session);
      if (!payment) return;
      if (payment.status === "paid") {
        paymentResult = payment;
        return;
      }
      if (payment.paymentOrderId) {
        payment.status = "paid";
        payment.bridgeStatus = bridgeStatus;
        payment.rawStatusResponse = raw;
        payment.paidAt ||= new Date();
        await payment.save({ session });
        paymentResult = payment;
        return;
      }

      const paymentObjectId = String(payment._id);
      const existingTx: any = await WalletTransactionModel.findOne({
        refType: "crypto_payment",
        refId: paymentObjectId,
        type: "recharge"
      }).session(session);
      if (existingTx) {
        payment.status = "paid";
        payment.bridgeStatus = bridgeStatus;
        payment.rawStatusResponse = raw;
        payment.walletTransactionId = existingTx._id;
        payment.paidAt ||= new Date();
        await payment.save({ session });
        paymentResult = payment;
        return;
      }

      payment.status = "paid";
      payment.bridgeStatus = bridgeStatus;
      payment.rawStatusResponse = {
        providerStatus: raw,
        walletCreditDisabled: true,
        walletCreditDisabledReason: "fixed_point_economy_20260622"
      };
      payment.paidAt = new Date();
      await payment.save({ session });
      paymentResult = payment;
    });
    return paymentResult;
  } finally {
    await session.endSession();
  }
}

export async function pollCryptoPaymentOnce(paymentId: string) {
  const payment: any = assertFound(
    await CryptoPaymentModel.findOne({ _id: paymentId, deletedAt: null }),
    "Crypto 订单不存在"
  );
  if (!payment.bridgeOrderId || !payment.bridgeToken) {
    throw new ApiError(422, "bridge_order_token_missing", "Crypto 订单缺少 bridge order id 或 token");
  }
  if (payment.status === "paid") return payment;

  const raw = await fetchBridgeOrderStatus({
    orderId: payment.bridgeOrderId,
    token: payment.bridgeToken
  });
  const root = (raw as any).data && typeof (raw as any).data === "object" ? (raw as any).data : raw as any;
  const bridgeStatus = String(root.status || "");
  const localStatus = mapBridgeStatus(bridgeStatus);

  if (localStatus === "paid") {
    await applyCryptoPaymentCredit(payment._id.toString(), bridgeStatus || "DONE", raw);
    return CryptoPaymentModel.findById(payment._id);
  }

  payment.status = localStatus;
  payment.bridgeStatus = bridgeStatus || payment.bridgeStatus;
  payment.rawStatusResponse = raw;
  if (localStatus === "expired" || localStatus === "failed") {
    payment.expiresAt ||= new Date();
  }
  await payment.save();
  return payment;
}

export async function pollPendingCryptoPayments(limit = 50) {
  const payments = await CryptoPaymentModel.find({
    bridgeProvider: "crypto_bridge",
    $or: [{ paymentOrderId: { $exists: false } }, { paymentOrderId: null }],
    status: { $in: ["pending", "processing"] },
    bridgeOrderId: { $exists: true, $ne: "" },
    bridgeToken: { $exists: true, $ne: "" },
    deletedAt: null
  }).sort({ createdAt: 1 }).limit(limit).select("_id").lean();

  const results = [];
  for (const payment of payments as any[]) {
    try {
      results.push(await pollCryptoPaymentOnce(payment._id.toString()));
    } catch (error) {
      results.push({
        id: payment._id.toString(),
        error: error instanceof Error ? error.message : "sync failed"
      });
    }
  }
  return results;
}

export async function getWithdrawalAddress(userId: Types.ObjectId) {
  return WalletWithdrawalAddressModel.findOne({ userId, deletedAt: null }).lean();
}

export async function saveWithdrawalAddress(input: {
  userId: Types.ObjectId;
  chain: string;
  token: string;
  address: string;
  memo?: string;
}) {
  throwWalletWithdrawalClosed();
}

export async function createWalletWithdrawal(input: {
  userId: Types.ObjectId;
  amount: number | string;
  chain?: string;
  token?: string;
  address?: string;
  memo?: string;
}) {
  throwWalletWithdrawalClosed();
}

export async function cancelWalletWithdrawal(input: {
  userId: Types.ObjectId;
  withdrawalId: string;
}) {
  throwWalletWithdrawalClosed();
}

export async function adminUpdateWalletWithdrawal(input: {
  withdrawalId: string;
  status: "approved" | "rejected" | "paid";
  adminId: Types.ObjectId;
  payoutRef?: string;
  adminNote?: string;
}) {
  throwWalletWithdrawalClosed();
}
