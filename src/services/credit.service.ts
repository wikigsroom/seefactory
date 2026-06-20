import { Types, type ClientSession } from "mongoose";
import { ApiError } from "../utils/apiError.js";
import { CreditTransactionModel, UserModel } from "../models/index.js";
import { getCreditPolicy } from "./credit-config.service.js";

export async function adjustCredits(options: {
  userId: Types.ObjectId;
  type: "grant" | "consume" | "rollback" | "recharge" | "adjust" | "direct_pay_grant";
  amount: number;
  reason: string;
  relatedId?: Types.ObjectId;
  operatorId?: Types.ObjectId;
  idempotencyKey?: string;
  session?: ClientSession;
}) {
  if (options.idempotencyKey) {
    const existingQuery = CreditTransactionModel.findOne({ idempotencyKey: options.idempotencyKey });
    if (options.session) existingQuery.session(options.session);
    const existing = await existingQuery;
    if (existing) return existing;
  }

  const userQuery = UserModel.findById(options.userId);
  if (options.session) userQuery.session(options.session);
  const user = await userQuery;
  if (!user || user.deletedAt) {
    throw new ApiError(404, "USER_NOT_FOUND", "用户不存在");
  }

  const nextBalance = Number(user.creditBalance || 0) + options.amount;
  if (nextBalance < 0) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", "点数不足，请充值后再试", {
      action: "refresh_payment"
    });
  }

  user.creditBalance = nextBalance;
  await user.save(options.session ? { session: options.session } : undefined);

  const rows = await CreditTransactionModel.create([{
    userId: options.userId,
    type: options.type,
    amount: options.amount,
    balanceAfter: nextBalance,
    reason: options.reason,
    relatedId: options.relatedId,
    operatorId: options.operatorId,
    idempotencyKey: options.idempotencyKey
  }], options.session ? { session: options.session } : undefined);
  return rows[0];
}

export async function grantNewUserCredits(userId: Types.ObjectId) {
  const existing = await CreditTransactionModel.exists({ userId, type: "grant", reason: "new_user_grant" });
  if (existing) {
    return null;
  }
  const policy = await getCreditPolicy();
  if (policy.newUserGrantPoints <= 0) {
    return null;
  }
  return adjustCredits({
    userId,
    type: "grant",
    amount: policy.newUserGrantPoints,
    reason: "new_user_grant",
    idempotencyKey: `new_user_grant:${userId.toString()}`
  });
}
