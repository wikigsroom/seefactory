import { Types } from "mongoose";
import {
  CaseContentModel,
  WorkflowCreatorIncomeModel,
  WorkflowPurchaseModel,
  WorkflowRunModel
} from "../models/index.js";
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

function firstAggregateRow(rows: any[]) {
  return rows[0] || {};
}

function numberOrZero(value: unknown) {
  return Number(value || 0);
}

export async function getWorkflowCreatorIncomeSummary(creatorUserId: Types.ObjectId) {
  const [incomeRows, purchaseRows, runRows, caseRows, uniqueBuyerIds, uniqueRunnerIds] = await Promise.all([
    WorkflowCreatorIncomeModel.aggregate([
      { $match: { creatorUserId, deletedAt: null } },
      {
        $group: {
          _id: null,
          recordCount: { $sum: 1 },
          totalGrossPoints: { $sum: { $ifNull: ["$grossPoints", 0] } },
          totalPlatformFeePoints: { $sum: { $ifNull: ["$platformFeePoints", 0] } },
          totalIncomePoints: { $sum: { $ifNull: ["$incomePoints", 0] } },
          availablePoints: {
            $sum: {
              $cond: [
                { $eq: ["$status", "available"] },
                { $ifNull: ["$availablePoints", 0] },
                0
              ]
            }
          },
          frozenPoints: {
            $sum: {
              $cond: [
                { $eq: ["$status", "available"] },
                0,
                { $ifNull: ["$incomePoints", 0] }
              ]
            }
          },
          availableCount: { $sum: { $cond: [{ $eq: ["$status", "available"] }, 1, 0] } },
          frozenCount: { $sum: { $cond: [{ $eq: ["$status", "available"] }, 0, 1] } }
        }
      }
    ]),
    WorkflowPurchaseModel.aggregate([
      { $match: { creatorUserId, deletedAt: null } },
      {
        $group: {
          _id: null,
          totalCount: { $sum: 1 },
          activeCount: { $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] } },
          disabledCount: { $sum: { $cond: [{ $eq: ["$status", "disabled"] }, 1, 0] } },
          totalPricePoints: { $sum: { $ifNull: ["$pricePoints", 0] } },
          totalPlatformFeePoints: { $sum: { $ifNull: ["$platformFeePoints", 0] } },
          totalCreatorIncomePoints: { $sum: { $ifNull: ["$creatorIncomePoints", 0] } }
        }
      }
    ]),
    WorkflowRunModel.aggregate([
      { $match: { templateCreatorUserId: creatorUserId, deletedAt: null } },
      {
        $group: {
          _id: null,
          totalCount: { $sum: 1 },
          formalCount: { $sum: { $cond: ["$isTrial", 0, 1] } },
          trialCount: { $sum: { $cond: ["$isTrial", 1, 0] } },
          successCount: { $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] } },
          failedCount: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
          activeCount: {
            $sum: {
              $cond: [
                { $in: ["$status", ["queued", "processing"]] },
                1,
                0
              ]
            }
          },
          actualPoints: { $sum: { $ifNull: ["$actualPoints", 0] } }
        }
      }
    ]),
    CaseContentModel.aggregate([
      { $match: { caseType: "workflow", creatorUserId, deletedAt: null } },
      {
        $group: {
          _id: null,
          totalCount: { $sum: 1 },
          listedCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: [{ $ifNull: ["$visibility", "$listingStatus"] }, "listed"] },
                    { $ne: ["$public", false] }
                  ]
                },
                1,
                0
              ]
            }
          },
          hiddenCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: [{ $ifNull: ["$visibility", "$listingStatus"] }, "disabled"] },
                    {
                      $or: [
                        { $eq: [{ $ifNull: ["$visibility", "$listingStatus"] }, "hidden"] },
                        { $eq: ["$public", false] },
                        { $ne: [{ $type: "$deletedByAuthorAt" }, "missing"] }
                      ]
                    }
                  ]
                },
                1,
                0
              ]
            }
          },
          disabledCount: {
            $sum: {
              $cond: [
                { $eq: [{ $ifNull: ["$visibility", "$listingStatus"] }, "disabled"] },
                1,
                0
              ]
            }
          },
          openFreeCount: { $sum: { $cond: [{ $eq: ["$licenseMode", "open_free"] }, 1, 0] } },
          closedPaidCount: { $sum: { $cond: [{ $eq: ["$licenseMode", "closed_paid"] }, 1, 0] } },
          totalPurchaseCount: { $sum: { $ifNull: ["$purchaseCount", 0] } },
          totalRunCount: { $sum: { $ifNull: ["$runCount", 0] } },
          totalTrialRunCount: { $sum: { $ifNull: ["$trialRunCount", 0] } }
        }
      }
    ]),
    WorkflowPurchaseModel.distinct("buyerUserId", { creatorUserId, deletedAt: null }),
    WorkflowRunModel.distinct("userId", { templateCreatorUserId: creatorUserId, deletedAt: null })
  ]);

  const income = firstAggregateRow(incomeRows);
  const purchases = firstAggregateRow(purchaseRows);
  const runs = firstAggregateRow(runRows);
  const cases = firstAggregateRow(caseRows);

  return {
    income: {
      recordCount: numberOrZero(income.recordCount),
      totalGrossPoints: numberOrZero(income.totalGrossPoints),
      totalPlatformFeePoints: numberOrZero(income.totalPlatformFeePoints),
      totalIncomePoints: numberOrZero(income.totalIncomePoints),
      availablePoints: numberOrZero(income.availablePoints),
      frozenPoints: numberOrZero(income.frozenPoints),
      availableCount: numberOrZero(income.availableCount),
      frozenCount: numberOrZero(income.frozenCount)
    },
    purchases: {
      totalCount: numberOrZero(purchases.totalCount),
      activeCount: numberOrZero(purchases.activeCount),
      disabledCount: numberOrZero(purchases.disabledCount),
      uniqueBuyerCount: uniqueBuyerIds.length,
      totalPricePoints: numberOrZero(purchases.totalPricePoints),
      totalPlatformFeePoints: numberOrZero(purchases.totalPlatformFeePoints),
      totalCreatorIncomePoints: numberOrZero(purchases.totalCreatorIncomePoints)
    },
    runs: {
      totalCount: numberOrZero(runs.totalCount),
      formalCount: numberOrZero(runs.formalCount),
      trialCount: numberOrZero(runs.trialCount),
      successCount: numberOrZero(runs.successCount),
      failedCount: numberOrZero(runs.failedCount),
      activeCount: numberOrZero(runs.activeCount),
      uniqueRunnerCount: uniqueRunnerIds.length,
      actualPoints: numberOrZero(runs.actualPoints)
    },
    cases: {
      totalCount: numberOrZero(cases.totalCount),
      listedCount: numberOrZero(cases.listedCount),
      hiddenCount: numberOrZero(cases.hiddenCount),
      disabledCount: numberOrZero(cases.disabledCount),
      openFreeCount: numberOrZero(cases.openFreeCount),
      closedPaidCount: numberOrZero(cases.closedPaidCount),
      totalPurchaseCount: numberOrZero(cases.totalPurchaseCount),
      totalRunCount: numberOrZero(cases.totalRunCount),
      totalTrialRunCount: numberOrZero(cases.totalTrialRunCount)
    },
    privacy: {
      anonymized: true,
      excludes: ["runnerInput", "uploadedAssets", "nodeOutputs", "privateWorks"]
    }
  };
}
