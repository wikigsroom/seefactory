import { Types } from "mongoose";
import {
  AgentCommissionModel,
  AgentProfileModel,
  AgentRelationModel
} from "../models/index.js";
import { isAppFeatureEnabled } from "./app-config.service.js";

const COMMISSION_SETTLE_DAYS = 7;
const DEFAULT_SETTLEMENT_BATCH_SIZE = 200;

function normalizeInviteCode(inviteCode?: string | null) {
  return String(inviteCode || "").trim().replace(/\s+/g, "").slice(0, 64);
}

function settleDate(paidAt: Date) {
  const date = new Date(paidAt);
  date.setDate(date.getDate() + COMMISSION_SETTLE_DAYS);
  return date;
}

async function createCommissionRecord(input: {
  userId: Types.ObjectId;
  agentId: Types.ObjectId;
  agentUserId: Types.ObjectId;
  relationId?: Types.ObjectId;
  paymentOrderId: Types.ObjectId;
  level: 1 | 2;
  sourceAmountCents: number;
  commissionRate: number;
  paidAt: Date;
}) {
  const amount = Math.floor(input.sourceAmountCents * input.commissionRate);
  if (amount <= 0) return null;

  const existing = await AgentCommissionModel.findOne({
    paymentOrderId: input.paymentOrderId,
    agentId: input.agentId,
    level: input.level
  });
  if (existing) return existing;

  const commission = await AgentCommissionModel.create({
    userId: input.userId,
    agentId: input.agentId,
    agentUserId: input.agentUserId,
    relationId: input.relationId,
    paymentOrderId: input.paymentOrderId,
    level: input.level,
    sourceAmountCents: input.sourceAmountCents,
    commissionRate: input.commissionRate,
    commissionAmountCents: amount,
    status: "pending",
    paidAt: input.paidAt,
    settleAt: settleDate(input.paidAt),
    reason: "payment_paid"
  });

  await AgentProfileModel.updateOne(
    { _id: input.agentId },
    {
      $inc: {
        totalCommission: amount,
        commissionBalance: amount
      }
    }
  );

  return commission;
}

export async function createAgentCommissionsForPaidOrder(order: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  amount: number;
  status: string;
  provider?: string;
  paidAt?: Date;
}) {
  if (order.status !== "paid" || order.provider === "mock" || !order.amount) {
    return [];
  }

  const relation = await AgentRelationModel.findOne({
    userId: order.userId,
    status: "active",
    deletedAt: null
  }).lean() as any;
  if (!relation) return [];

  const paidAt = order.paidAt || new Date();
  const primaryAgent = await AgentProfileModel.findOne({
    _id: relation.agentId,
    status: "active",
    deletedAt: null
  }).lean() as any;
  if (!primaryAgent) return [];

  const records = [];
  const primary = await createCommissionRecord({
    userId: order.userId,
    agentId: primaryAgent._id,
    agentUserId: primaryAgent.userId,
    relationId: relation._id,
    paymentOrderId: order._id,
    level: 1,
    sourceAmountCents: order.amount,
    commissionRate: Number(primaryAgent.commissionRate || 0),
    paidAt
  });
  if (primary) records.push(primary);

  if (primaryAgent.parentAgentId) {
    const parentAgent = await AgentProfileModel.findOne({
      _id: primaryAgent.parentAgentId,
      status: "active",
      deletedAt: null
    }).lean() as any;
    if (parentAgent) {
      const secondary = await createCommissionRecord({
        userId: order.userId,
        agentId: parentAgent._id,
        agentUserId: parentAgent.userId,
        relationId: relation._id,
        paymentOrderId: order._id,
        level: 2,
        sourceAmountCents: order.amount,
        commissionRate: Number(parentAgent.secondCommissionRate || 0),
        paidAt
      });
      if (secondary) records.push(secondary);
    }
  }

  return records;
}

export async function bindInviteCodeToUser(input: {
  userId: Types.ObjectId;
  inviteCode?: string | null;
}) {
  if (!(await isAppFeatureEnabled("agent"))) return null;

  const inviteCode = normalizeInviteCode(input.inviteCode);
  if (!inviteCode) return null;

  const existing = await AgentRelationModel.findOne({
    userId: input.userId,
    deletedAt: null
  });
  if (existing) return existing;

  const agent = await AgentProfileModel.findOne({
    inviteCode,
    status: "active",
    deletedAt: null
  });
  if (!agent || agent.userId.toString() === input.userId.toString()) {
    return null;
  }

  return AgentRelationModel.create({
    userId: input.userId,
    agentId: agent._id,
    inviteCode,
    status: "active",
    boundAt: new Date()
  });
}

export async function settleDueAgentCommissions(input: {
  now?: Date;
  limit?: number;
} = {}) {
  const now = input.now || new Date();
  const limit = Math.min(Math.max(Number(input.limit || DEFAULT_SETTLEMENT_BATCH_SIZE), 1), 1000);
  const dueCommissions = await AgentCommissionModel.find({
    status: "pending",
    settleAt: { $lte: now },
    deletedAt: null
  })
    .sort({ settleAt: 1, createdAt: 1 })
    .limit(limit)
    .select("_id")
    .lean();

  const ids = dueCommissions.map((item) => item._id);
  if (!ids.length) {
    return {
      matchedCount: 0,
      modifiedCount: 0,
      settledIds: [],
      settledAt: now
    };
  }

  const result = await AgentCommissionModel.updateMany(
    {
      _id: { $in: ids },
      status: "pending",
      deletedAt: null
    },
    {
      $set: {
        status: "settled",
        settledAt: now
      }
    }
  );

  return {
    matchedCount: ids.length,
    modifiedCount: result.modifiedCount,
    settledIds: ids.map((id) => String(id)),
    settledAt: now
  };
}
