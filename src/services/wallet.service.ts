import { Decimal } from "decimal.js";
import mongoose, { Types } from "mongoose";
import { env } from "../config/env.js";
import {
  CryptoAcquiringSettingModel,
  CryptoPaymentModel,
  WalletAccountModel,
  WalletTransactionModel,
  WalletWithdrawalAddressModel,
  WalletWithdrawalModel
} from "../models/index.js";
import {
  CRYPTO_RECHARGE_OPTIONS,
  createBridgeOrder,
  fetchBridgeOrderStatus,
  findCryptoToken,
  mapBridgeStatus
} from "../providers/crypto-bridge.provider.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import { assertAppFeatureEnabled } from "./app-config.service.js";

function money(value: unknown) {
  const decimal = new Decimal(value === undefined || value === null || value === "" ? 0 : String(value));
  if (!decimal.isFinite() || decimal.isNegative()) {
    throw new ApiError(422, "amount_invalid", "请输入有效金额", { action: "fix_form" });
  }
  return decimal.toDecimalPlaces(6);
}

function moneyNumber(value: Decimal | unknown) {
  const decimal = value instanceof Decimal ? value : money(value);
  return Number(decimal.toFixed(6));
}

function moneyString(value: Decimal | unknown) {
  const decimal = value instanceof Decimal ? value : money(value);
  return decimal.toFixed(6).replace(/\.?0+$/, "");
}

function ensureMinimumAmount(amount: Decimal, minimum: number, code: string, message: string) {
  if (amount.lt(minimum)) {
    throw new ApiError(422, code, message, {
      fieldErrors: {
        amount: `金额不能低于 ${minimum} ${env.WALLET_CURRENCY}`
      },
      action: "fix_form"
    });
  }
}

function chainFromSetting(setting: any) {
  return String(setting.chain || setting.chainName || "").toLowerCase();
}

function settingBridgeCurrency(setting: any) {
  return String(setting.bridgeCurrency || setting.payCurrency || "").trim();
}

function settingReceiveAddress(setting: any) {
  return String(setting.receiveAddress || setting.configEncrypted?.receiveAddress || "").trim();
}

async function activeAcquiringSetting() {
  const settings = await CryptoAcquiringSettingModel.find({
    bridgeProvider: "crypto_bridge",
    active: true,
    enabled: true,
    deletedAt: null
  }).sort({ updatedAt: -1 });
  if (!settings.length) {
    throw new ApiError(503, "crypto_acquiring_not_configured", "充值暂不可用，请联系管理员配置收单地址", {
      retryable: true
    });
  }
  if (settings.length > 1) {
    throw new ApiError(409, "crypto_acquiring_active_conflict", "存在多个 active 收单配置，请管理员保留唯一 active 配置");
  }
  const setting = settings[0] as any;
  if (!settingBridgeCurrency(setting)) {
    throw new ApiError(503, "crypto_acquiring_not_configured", "平台收单币种未配置");
  }
  if (!settingReceiveAddress(setting)) {
    throw new ApiError(503, "bridge_receive_address_missing", "平台收款地址未配置");
  }
  return setting;
}

export function walletPaymentMessages() {
  const zh = {
    rechargeTitle: "钱包充值",
    rechargeUnavailable: "充值暂不可用，请联系管理员配置收单地址",
    createOrder: "创建充值订单",
    payChain: "支付链",
    payToken: "支付代币",
    depositAddress: "打币地址",
    copyAddress: "复制地址",
    orderPending: "等待支付",
    orderProcessing: "确认中",
    orderPaid: "已到账",
    orderExpired: "订单已过期",
    withdrawalTitle: "提现管理",
    withdrawalAddress: "提现地址",
    saveWithdrawalAddress: "保存提现地址",
    submitWithdrawal: "提交提现申请",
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
  const account = await getOrCreateWalletAccount(userId);
  return {
    account,
    options: {
      currency: env.WALLET_CURRENCY,
      minRechargeAmount: env.WALLET_MIN_RECHARGE_AMOUNT,
      minWithdrawalAmount: env.MIN_WITHDRAWAL_AMOUNT
    }
  };
}

export async function getRechargeOptions() {
  const activeSetting = await CryptoAcquiringSettingModel.findOne({
    bridgeProvider: "crypto_bridge",
    active: true,
    enabled: true,
    deletedAt: null
  }).lean() as any;
  const receivingBridgeCurrency = activeSetting ? settingBridgeCurrency(activeSetting) : "";
  const receivingAddress = activeSetting ? settingReceiveAddress(activeSetting) : "";
  const acquiringConfigured = Boolean(activeSetting && receivingBridgeCurrency && receivingAddress);
  return {
    currency: env.WALLET_CURRENCY,
    minRechargeAmount: env.WALLET_MIN_RECHARGE_AMOUNT,
    chains: CRYPTO_RECHARGE_OPTIONS,
    acquiringConfigured,
    unavailableReason: acquiringConfigured ? undefined : "充值暂不可用，请联系管理员配置收单地址",
    activeReceiving: acquiringConfigured
      ? {
        chain: activeSetting.chain || activeSetting.chainName,
        token: activeSetting.token,
        bridgeCurrency: receivingBridgeCurrency
      }
      : null
  };
}

export async function createCryptoWalletOrder(input: {
  userId: Types.ObjectId;
  amount: number | string;
  payChain: string;
  payToken: string;
}) {
  await assertAppFeatureEnabled("recharge");

  const amount = money(input.amount);
  ensureMinimumAmount(amount, env.WALLET_MIN_RECHARGE_AMOUNT, "amount_too_low", "充值金额低于最低限制");
  const pay = findCryptoToken(input.payChain, input.payToken);
  const receive = await activeAcquiringSetting() as any;
  const bridge = await createBridgeOrder({
    fromCurrency: pay.bridgeCurrency,
    toCurrency: settingBridgeCurrency(receive),
    amount: moneyString(amount),
    receiveAddress: settingReceiveAddress(receive)
  });
  const status = mapBridgeStatus(bridge.status);
  const payment = await CryptoPaymentModel.create({
    userId: input.userId,
    bridgeProvider: "crypto_bridge",
    amount: moneyNumber(amount),
    amountCents: Math.round(amount.mul(100).toNumber()),
    currency: env.WALLET_CURRENCY,
    payAmount: bridge.payAmount || moneyString(amount),
    payCurrency: pay.bridgeCurrency,
    payChain: pay.chain,
    payToken: pay.token,
    payBridgeCurrency: pay.bridgeCurrency,
    chainName: pay.label,
    token: pay.token,
    receiveChain: chainFromSetting(receive),
    receiveToken: receive.token,
    receiveBridgeCurrency: settingBridgeCurrency(receive),
    receiveAddress: settingReceiveAddress(receive),
    bridgeOrderId: bridge.orderId,
    bridgeToken: bridge.token,
    bridgeDepositAddress: bridge.depositAddress,
    bridgeReceiveAddress: settingReceiveAddress(receive),
    bridgeFromCurrency: bridge.fromCcy || pay.bridgeCurrency,
    bridgeToCurrency: bridge.toCcy || settingBridgeCurrency(receive),
    bridgeReceiveAmount: bridge.receiveAmount,
    bridgeStatus: bridge.status,
    status,
    rawCreateResponse: bridge.raw,
    expiresAt: bridge.expiresAt
  });
  return payment;
}

export async function applyCryptoPaymentCredit(paymentId: string, bridgeStatus: string, raw: unknown) {
  if (String(bridgeStatus || "").toUpperCase() !== "DONE") return;
  const session = await mongoose.startSession();
  try {
    let paymentResult: any = null;
    await session.withTransaction(async () => {
      const payment: any = await CryptoPaymentModel.findById(paymentId).session(session);
      if (!payment) return;
      if (payment.status === "paid" && payment.walletTransactionId) {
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

      let account: any = await WalletAccountModel.findOne({ userId: payment.userId }).session(session);
      if (!account) {
        const created = await WalletAccountModel.create([{
          userId: payment.userId,
          currency: payment.currency || env.WALLET_CURRENCY,
          availableBalance: 0,
          frozenBalance: 0,
          totalRecharged: 0
        }], { session });
        account = created[0];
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

      const beforeAvailable = money(account.availableBalance);
      const beforeFrozen = money(account.frozenBalance);
      const afterAvailable = beforeAvailable.plus(money(payment.amount));
      const updated = await WalletAccountModel.findByIdAndUpdate(
        account._id,
        {
          $inc: {
            availableBalance: moneyNumber(payment.amount),
            totalRecharged: moneyNumber(payment.amount)
          }
        },
        { new: true, session }
      );
      const txRows = await WalletTransactionModel.create([{
        userId: payment.userId,
        accountId: account._id,
        type: "recharge",
        amount: moneyNumber(payment.amount),
        currency: payment.currency || env.WALLET_CURRENCY,
        refType: "crypto_payment",
        refId: paymentObjectId,
        balanceBefore: moneyNumber(beforeAvailable),
        balanceAfter: moneyNumber(afterAvailable),
        frozenBefore: moneyNumber(beforeFrozen),
        frozenAfter: moneyNumber(updated?.frozenBalance || beforeFrozen),
        metadata: { bridgeStatus, raw }
      }], { session });

      payment.status = "paid";
      payment.bridgeStatus = bridgeStatus;
      payment.rawStatusResponse = raw;
      payment.walletTransactionId = txRows[0]._id;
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
  findCryptoToken(input.chain, input.token);
  return WalletWithdrawalAddressModel.findOneAndUpdate(
    { userId: input.userId },
    {
      userId: input.userId,
      chain: input.chain,
      token: input.token,
      address: input.address,
      memo: input.memo,
      deletedAt: null,
      deletedBy: null
    },
    { upsert: true, new: true }
  );
}

async function createWalletTransaction(input: {
  session: mongoose.ClientSession;
  userId: Types.ObjectId;
  accountId: Types.ObjectId;
  type: "withdrawal_freeze" | "withdrawal_paid" | "withdrawal_unfreeze";
  amount: Decimal;
  refId: string;
  balanceBefore: Decimal;
  balanceAfter: Decimal;
  frozenBefore: Decimal;
  frozenAfter: Decimal;
  metadata?: Record<string, unknown>;
}) {
  const rows = await WalletTransactionModel.create([{
    userId: input.userId,
    accountId: input.accountId,
    type: input.type,
    amount: moneyNumber(input.amount),
    currency: env.WALLET_CURRENCY,
    refType: "wallet_withdrawal",
    refId: input.refId,
    balanceBefore: moneyNumber(input.balanceBefore),
    balanceAfter: moneyNumber(input.balanceAfter),
    frozenBefore: moneyNumber(input.frozenBefore),
    frozenAfter: moneyNumber(input.frozenAfter),
    metadata: input.metadata || {}
  }], { session: input.session });
  return rows[0];
}

export async function createWalletWithdrawal(input: {
  userId: Types.ObjectId;
  amount: number | string;
  chain?: string;
  token?: string;
  address?: string;
  memo?: string;
}) {
  const amount = money(input.amount);
  ensureMinimumAmount(amount, env.MIN_WITHDRAWAL_AMOUNT, "withdrawal_below_minimum", "提现金额低于最低限制");

  const savedAddress = await WalletWithdrawalAddressModel.findOne({ userId: input.userId, deletedAt: null }).lean() as any;
  const chain = input.chain || savedAddress?.chain;
  const token = input.token || savedAddress?.token;
  const address = input.address || savedAddress?.address;
  const memo = input.memo ?? savedAddress?.memo;
  if (!chain || !token || !address) {
    throw new ApiError(422, "withdrawal_address_required", "请先填写提现地址", { action: "fix_form" });
  }
  findCryptoToken(chain, token);

  const session = await mongoose.startSession();
  try {
    let withdrawalResult: any = null;
    await session.withTransaction(async () => {
      const account: any = await WalletAccountModel.findOne({ userId: input.userId }).session(session);
      if (!account || money(account.availableBalance).lt(amount)) {
        throw new ApiError(422, "insufficient_balance", "余额不足", { action: "fix_form" });
      }
      const beforeAvailable = money(account.availableBalance);
      const beforeFrozen = money(account.frozenBalance);
      const afterAvailable = beforeAvailable.minus(amount);
      const afterFrozen = beforeFrozen.plus(amount);

      await WalletAccountModel.findByIdAndUpdate(account._id, {
        $inc: {
          availableBalance: -moneyNumber(amount),
          frozenBalance: moneyNumber(amount)
        }
      }, { session });

      const withdrawalRows = await WalletWithdrawalModel.create([{
        userId: input.userId,
        amount: moneyNumber(amount),
        currency: env.WALLET_CURRENCY,
        chain,
        token,
        address,
        memo,
        status: "pending"
      }], { session });
      const freezeTx = await createWalletTransaction({
        session,
        userId: input.userId,
        accountId: account._id,
        type: "withdrawal_freeze",
        amount,
        refId: withdrawalRows[0]._id.toString(),
        balanceBefore: beforeAvailable,
        balanceAfter: afterAvailable,
        frozenBefore: beforeFrozen,
        frozenAfter: afterFrozen
      });
      withdrawalRows[0].freezeTxId = freezeTx._id;
      await withdrawalRows[0].save({ session });
      withdrawalResult = withdrawalRows[0];
    });
    return withdrawalResult;
  } finally {
    await session.endSession();
  }
}

async function unfreezeWithdrawal(input: {
  withdrawalId: string;
  status: "rejected" | "cancelled";
  adminId?: Types.ObjectId;
  adminNote?: string;
}) {
  const session = await mongoose.startSession();
  try {
    let result: any = null;
    await session.withTransaction(async () => {
      const withdrawal: any = assertFound(
        await WalletWithdrawalModel.findById(input.withdrawalId).session(session),
        "提现申请不存在"
      );
      if (!["pending", "approved"].includes(withdrawal.status)) {
        throw new ApiError(400, "withdrawal_invalid_transition", "提现状态不可这样流转");
      }
      const account: any = assertFound(
        await WalletAccountModel.findOne({ userId: withdrawal.userId }).session(session),
        "钱包账户不存在"
      );
      if (money(account.frozenBalance).lt(withdrawal.amount)) {
        throw new ApiError(409, "wallet_frozen_balance_inconsistent", "冻结余额异常，请人工检查");
      }
      const beforeAvailable = money(account.availableBalance);
      const beforeFrozen = money(account.frozenBalance);
      const amount = money(withdrawal.amount);
      const afterAvailable = beforeAvailable.plus(amount);
      const afterFrozen = beforeFrozen.minus(amount);
      await WalletAccountModel.findByIdAndUpdate(account._id, {
        $inc: {
          availableBalance: moneyNumber(amount),
          frozenBalance: -moneyNumber(amount)
        }
      }, { session });
      const tx = await createWalletTransaction({
        session,
        userId: withdrawal.userId,
        accountId: account._id,
        type: "withdrawal_unfreeze",
        amount,
        refId: withdrawal._id.toString(),
        balanceBefore: beforeAvailable,
        balanceAfter: afterAvailable,
        frozenBefore: beforeFrozen,
        frozenAfter: afterFrozen,
        metadata: { status: input.status, adminNote: input.adminNote }
      });
      withdrawal.status = input.status;
      withdrawal.unfreezeTxId = tx._id;
      withdrawal.adminNote = input.adminNote || withdrawal.adminNote;
      withdrawal.reviewedBy = input.adminId || withdrawal.reviewedBy;
      withdrawal.reviewedAt = new Date();
      await withdrawal.save({ session });
      result = withdrawal;
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function cancelWalletWithdrawal(input: {
  userId: Types.ObjectId;
  withdrawalId: string;
}) {
  const withdrawal = assertFound(
    await WalletWithdrawalModel.findOne({ _id: input.withdrawalId, userId: input.userId, deletedAt: null }),
    "提现申请不存在"
  );
  if (withdrawal.status !== "pending") {
    throw new ApiError(400, "withdrawal_invalid_transition", "提现状态不可这样流转");
  }
  return unfreezeWithdrawal({
    withdrawalId: withdrawal._id.toString(),
    status: "cancelled"
  });
}

export async function adminUpdateWalletWithdrawal(input: {
  withdrawalId: string;
  status: "approved" | "rejected" | "paid";
  adminId: Types.ObjectId;
  payoutRef?: string;
  adminNote?: string;
}) {
  if (input.status === "approved") {
    const withdrawal = assertFound(await WalletWithdrawalModel.findById(input.withdrawalId), "提现申请不存在");
    if (withdrawal.status !== "pending") {
      throw new ApiError(400, "withdrawal_invalid_transition", "提现状态不可这样流转");
    }
    withdrawal.status = "approved";
    withdrawal.reviewedBy = input.adminId;
    withdrawal.reviewedAt = new Date();
    withdrawal.adminNote = input.adminNote || withdrawal.adminNote;
    await withdrawal.save();
    return withdrawal;
  }

  if (input.status === "rejected") {
    return unfreezeWithdrawal({
      withdrawalId: input.withdrawalId,
      status: "rejected",
      adminId: input.adminId,
      adminNote: input.adminNote
    });
  }

  if (!input.payoutRef?.trim()) {
    throw new ApiError(422, "withdrawal_payout_ref_required", "标记已打款必须填写付款凭证", {
      fieldErrors: { payoutRef: "请填写链上 tx hash 或付款凭证" },
      action: "fix_form"
    });
  }

  const session = await mongoose.startSession();
  try {
    let result: any = null;
    await session.withTransaction(async () => {
      const withdrawal: any = assertFound(
        await WalletWithdrawalModel.findById(input.withdrawalId).session(session),
        "提现申请不存在"
      );
      if (withdrawal.status === "paid") {
        result = withdrawal;
        return;
      }
      if (!["pending", "approved"].includes(withdrawal.status)) {
        throw new ApiError(400, "withdrawal_invalid_transition", "提现状态不可这样流转");
      }
      const account: any = assertFound(
        await WalletAccountModel.findOne({ userId: withdrawal.userId }).session(session),
        "钱包账户不存在"
      );
      const amount = money(withdrawal.amount);
      if (money(account.frozenBalance).lt(amount)) {
        throw new ApiError(409, "wallet_frozen_balance_inconsistent", "冻结余额异常，请人工检查");
      }
      const beforeFrozen = money(account.frozenBalance);
      const afterFrozen = beforeFrozen.minus(amount);
      await WalletAccountModel.findByIdAndUpdate(account._id, {
        $inc: { frozenBalance: -moneyNumber(amount) }
      }, { session });
      const paidTx = await createWalletTransaction({
        session,
        userId: withdrawal.userId,
        accountId: account._id,
        type: "withdrawal_paid",
        amount,
        refId: withdrawal._id.toString(),
        balanceBefore: money(account.availableBalance),
        balanceAfter: money(account.availableBalance),
        frozenBefore: beforeFrozen,
        frozenAfter: afterFrozen,
        metadata: { payoutRef: input.payoutRef, adminNote: input.adminNote }
      });
      withdrawal.status = "paid";
      withdrawal.paidTxId = paidTx._id;
      withdrawal.payoutRef = input.payoutRef;
      withdrawal.adminNote = input.adminNote || withdrawal.adminNote;
      withdrawal.reviewedBy = input.adminId;
      withdrawal.reviewedAt = new Date();
      withdrawal.paidAt = new Date();
      await withdrawal.save({ session });
      result = withdrawal;
    });
    return result;
  } finally {
    await session.endSession();
  }
}
