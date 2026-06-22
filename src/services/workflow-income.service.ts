import { Types } from "mongoose";
import { WorkflowCreatorIncomeModel } from "../models/index.js";
import { adjustCredits } from "./credit.service.js";

export async function settleExpiredWorkflowCreatorIncomes(options: {
  creatorUserId?: Types.ObjectId;
  limit?: number;
} = {}) {
  const now = new Date();
  const query: Record<string, unknown> = {
    status: "frozen",
    frozenUntil: { $lte: now },
    deletedAt: null
  };
  if (options.creatorUserId) query.creatorUserId = options.creatorUserId;

  const rows = await WorkflowCreatorIncomeModel.find(query)
    .sort({ frozenUntil: 1, createdAt: 1 })
    .limit(Math.max(1, Math.min(200, options.limit || 50)));

  let settled = 0;
  for (const income of rows as any[]) {
    const incomePoints = Math.max(0, Number(income.incomePoints || 0));
    if (incomePoints > 0) {
      await adjustCredits({
        userId: income.creatorUserId,
        type: "workflow_income",
        amount: incomePoints,
        reason: "workflow_creator_income",
        relatedId: income._id,
        idempotencyKey: `workflow_creator_income:${income._id.toString()}`
      });
    }
    income.status = "available";
    income.availablePoints = incomePoints;
    income.settledAt = income.settledAt || now;
    await income.save();
    settled += 1;
  }

  return {
    checked: rows.length,
    settled
  };
}
