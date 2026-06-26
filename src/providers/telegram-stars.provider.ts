import { nanoid } from "nanoid";
import { env, isProduction } from "../config/env.js";
import { pointsFromCnyCents, telegramStarsForPoints } from "../services/economy.service.js";
import { ApiError } from "../utils/apiError.js";

export type TelegramStarsInvoiceInput = {
  orderNo: string;
  amountCents: number;
  points?: number;
};

export type TelegramStarsInvoice = {
  configured: boolean;
  currency: "XTR";
  starsAmount: number;
  payload: string;
  invoiceLink: string;
  expiresAt: Date;
};

function requireTelegramBotToken() {
  if (!env.TELEGRAM_BOT_TOKEN) {
    if (isProduction) {
      throw new ApiError(500, "TELEGRAM_STARS_NOT_CONFIGURED", "Telegram Bot Token 尚未配置，无法创建 Stars invoice");
    }
    return "";
  }
  return env.TELEGRAM_BOT_TOKEN;
}

async function callTelegramBot(method: string, body: Record<string, unknown>) {
  const token = requireTelegramBotToken();
  if (!token) return { ok: false, description: "Telegram Bot Token is not configured" };
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const json = await response.json().catch(() => ({})) as {
    ok?: boolean;
    description?: string;
    result?: unknown;
  };
  return {
    ...json,
    ok: Boolean(response.ok && json.ok),
    statusCode: response.status
  };
}

export async function sendTelegramBotMessage(input: {
  chatId: number | string;
  text: string;
  replyMarkup?: Record<string, unknown>;
}) {
  const result = await callTelegramBot("sendMessage", {
    chat_id: input.chatId,
    text: input.text,
    disable_web_page_preview: true,
    ...(input.replyMarkup ? { reply_markup: input.replyMarkup } : {})
  });
  return Boolean(result.ok);
}

export async function createTelegramStarsInvoice(input: TelegramStarsInvoiceInput): Promise<TelegramStarsInvoice> {
  const starsAmount = telegramStarsForPoints(input.points ?? pointsFromCnyCents(input.amountCents));
  const token = requireTelegramBotToken();
  const configured = Boolean(token);
  const payload = `sf_stars_${input.orderNo}_${nanoid(8)}`;
  const expiresAt = new Date(Date.now() + 1800_000);

  if (!configured) {
    return {
      configured,
      currency: "XTR",
      starsAmount,
      payload,
      invoiceLink: "Telegram Bot Token 未配置，开发环境仅返回预览 invoice",
      expiresAt
    };
  }

  const response = await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      title: "seeFactory 创作点数",
      description: `seeFactory order ${input.orderNo}`,
      payload,
      provider_token: "",
      currency: "XTR",
      prices: [{ label: "seeFactory", amount: starsAmount }]
    })
  });
  const json = await response.json().catch(() => ({})) as {
    ok?: boolean;
    result?: string;
    description?: string;
  };
  if (!response.ok || !json.ok || !json.result) {
    throw new ApiError(502, "TELEGRAM_STARS_INVOICE_FAILED", json.description || "Telegram Stars invoice 创建失败", {
      retryable: true,
      action: "retry"
    });
  }

  return {
    configured,
    currency: "XTR",
    starsAmount,
    payload,
    invoiceLink: json.result,
    expiresAt
  };
}

export async function answerTelegramPreCheckoutQuery(preCheckoutQueryId: string, ok: boolean, errorMessage?: string) {
  const token = requireTelegramBotToken();
  if (!token) return false;
  const response = await fetch(`https://api.telegram.org/bot${token}/answerPreCheckoutQuery`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      pre_checkout_query_id: preCheckoutQueryId,
      ok,
      ...(ok ? {} : { error_message: errorMessage || "订单暂不可支付" })
    })
  });
  return response.ok;
}
