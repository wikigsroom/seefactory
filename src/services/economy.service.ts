import { Decimal } from "decimal.js";
import { ApiError } from "../utils/apiError.js";

export const ECONOMY_RATE_VERSION = "20260625-fixed-v2";
export const ECONOMY_ROUNDING_MODE = "floor";

export const ECONOMY_POINT_RATES = {
  CNY: 1,
  USD: 7,
  USDT: 7,
  USDC: 7,
  TELEGRAM_STARS: 0.5
} as const;

export const TELEGRAM_STARS_PER_POINT = 2;

export type EconomyCurrency = keyof typeof ECONOMY_POINT_RATES;

function decimal(value: unknown) {
  return new Decimal(value === undefined || value === null || value === "" ? 0 : String(value));
}

export function pointsFromCnyCents(amountCents: number) {
  return Math.floor(decimal(amountCents).div(100).mul(ECONOMY_POINT_RATES.CNY).toNumber());
}

export function pointsFromStableAmount(amount: number | string, currency: "USD" | "USDT" | "USDC" = "USD") {
  return Math.floor(decimal(amount).mul(ECONOMY_POINT_RATES[currency]).toNumber());
}

export function pointsFromTelegramStars(starsAmount: number) {
  if (!Number.isInteger(starsAmount) || starsAmount <= 0 || starsAmount % TELEGRAM_STARS_PER_POINT !== 0) {
    throw new ApiError(422, "TELEGRAM_STARS_AMOUNT_INVALID", "Telegram Stars 数量必须是 2 的整数倍", {
      fieldErrors: { starsAmount: "Stars 数量必须是 2 的整数倍" },
      action: "fix_form"
    });
  }
  return starsAmount / TELEGRAM_STARS_PER_POINT;
}

export function telegramStarsForPoints(points: number) {
  const normalized = Math.ceil(Number(points || 0));
  if (normalized < 1) {
    throw new ApiError(422, "POINTS_AMOUNT_INVALID", "点数金额必须至少为 1 点", {
      fieldErrors: { points: "点数金额必须至少为 1 点" },
      action: "fix_form"
    });
  }
  return normalized * TELEGRAM_STARS_PER_POINT;
}

export function cnyCentsForPoints(points: number) {
  return Math.ceil(decimal(points).div(ECONOMY_POINT_RATES.CNY).mul(100).toNumber());
}

export function usdAmountForPoints(points: number) {
  return decimal(points).div(ECONOMY_POINT_RATES.USD).toDecimalPlaces(6, Decimal.ROUND_UP);
}

export function assertCreditablePoints(points: number, field = "amount") {
  if (!Number.isFinite(points) || points < 1) {
    throw new ApiError(422, "CREDITED_POINTS_TOO_LOW", "支付金额过低，无法兑换至少 1 点", {
      fieldErrors: { [field]: "支付金额过低，无法兑换至少 1 点" },
      action: "fix_form"
    });
  }
}

export function paymentRateSnapshot(input: {
  sourceCurrency: EconomyCurrency;
  sourceAmount: number | string;
  creditedPoints: number;
}) {
  return {
    sourceCurrency: input.sourceCurrency,
    sourceAmount: Number(input.sourceAmount),
    pointRate: ECONOMY_POINT_RATES[input.sourceCurrency],
    roundingMode: ECONOMY_ROUNDING_MODE,
    creditedPoints: input.creditedPoints,
    rateVersion: ECONOMY_RATE_VERSION
  };
}
