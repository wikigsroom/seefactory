import { BUSINESS_LIMITS } from "../config/business.js";
import { CreditRuleModel, RechargeSettingModel } from "../models/index.js";

export type CreditPolicy = {
  currency: "CNY";
  pointRate: number;
  newUserGrantPoints: number;
  generationFailureRollback: boolean;
  allowPayPerGeneration: boolean;
};

export type RechargePolicy = {
  currency: "CNY";
  pointRate: number;
  minAmountCents: number;
  maxAmountCents: number;
  allowCustomAmount: boolean;
  allowPayPerGeneration: boolean;
};

export const defaultCreditPolicy: CreditPolicy = {
  currency: "CNY",
  pointRate: BUSINESS_LIMITS.pointRate,
  newUserGrantPoints: 70,
  generationFailureRollback: true,
  allowPayPerGeneration: true
};

export const defaultRechargePolicy: RechargePolicy = {
  currency: "CNY",
  pointRate: BUSINESS_LIMITS.pointRate,
  minAmountCents: 100,
  maxAmountCents: 999900,
  allowCustomAmount: true,
  allowPayPerGeneration: true
};

function numberValue(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolValue(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

export async function getCreditPolicy(): Promise<CreditPolicy> {
  const config = await CreditRuleModel.findOne({ key: "default", enabled: true, deletedAt: null }).lean() as any;
  const value = (config?.value || {}) as Record<string, unknown>;
  return {
    currency: "CNY",
    pointRate: numberValue(value.pointRate, defaultCreditPolicy.pointRate),
    newUserGrantPoints: numberValue(value.newUserGrantPoints, defaultCreditPolicy.newUserGrantPoints),
    generationFailureRollback: boolValue(value.generationFailureRollback, defaultCreditPolicy.generationFailureRollback),
    allowPayPerGeneration: boolValue(value.allowPayPerGeneration, defaultCreditPolicy.allowPayPerGeneration)
  };
}

export async function getRechargePolicy(): Promise<RechargePolicy> {
  const [creditPolicy, config] = await Promise.all([
    getCreditPolicy(),
    RechargeSettingModel.findOne({ key: "default", enabled: true, deletedAt: null }).lean() as any
  ]);
  const value = (config?.value || {}) as Record<string, unknown>;
  return {
    currency: "CNY",
    pointRate: numberValue(value.pointRate, creditPolicy.pointRate),
    minAmountCents: numberValue(value.minAmountCents, defaultRechargePolicy.minAmountCents),
    maxAmountCents: numberValue(value.maxAmountCents, defaultRechargePolicy.maxAmountCents),
    allowCustomAmount: boolValue(value.allowCustomAmount, defaultRechargePolicy.allowCustomAmount),
    allowPayPerGeneration: boolValue(value.allowPayPerGeneration, creditPolicy.allowPayPerGeneration)
  };
}
