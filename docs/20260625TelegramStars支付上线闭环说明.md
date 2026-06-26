# 20260625 Telegram Stars 支付上线闭环说明

本文记录 seeFactory Telegram Mini App 的 Telegram Stars 支付链路当前上线状态。

## 1. 已确认规则

- Telegram Stars 同时支持点数充值和本次生成直接支付。
- 固定换算规则为 `2 Stars = 1 点`。
- TMA 运行端优先使用 `telegram-stars` 支付渠道，`crypto_bridge` 仍可作为补充通道。
- 首版不开放自助退款入口；支付异常、未到账或订单过期由人工客服处理。

## 2. 后端实现

- 后端通过 Telegram Bot API `createInvoiceLink` 创建 `currency=XTR` 的 Stars invoice。
- 用户端在 Telegram Mini App 内通过 `Telegram.WebApp.openInvoice(invoiceLink)` 拉起支付。
- Telegram webhook 指向：

```text
https://api.seefactory.xyz/api/v1/payments/callback/telegram-stars
```

- webhook 启用 `X-Telegram-Bot-Api-Secret-Token` 校验，服务端环境变量为：

```text
TELEGRAM_WEBHOOK_SECRET
```

- webhook 同时处理：
  - `pre_checkout_query`：校验订单存在、状态为 `PENDING` 且未过期后确认支付。
  - `message.successful_payment`：校验 payload、Stars 数量和点数后，复用统一支付订单结算逻辑入账。
  - Bot 命令：`/start`、`/app`、`/paysupport`、`/terms`、`/privacy`。

## 3. 服务器当前状态

- `TELEGRAM_BOT_TOKEN` 已配置且 Bot API `getMe` 可用。
- Telegram webhook 已设置到 seeFactory API 域名。
- `telegram-stars` 支付渠道已在数据库启用：
  - `provider=telegram-stars`
  - `enabled=true`
  - `clientRuntimeScope=["telegram-tma"]`
  - `sort=50`
- 历史已过期的 `PENDING` Stars 订单已标记为 `EXPIRED`。
- PM2 已保存当前进程表。

## 4. 验证结果

```text
GET /api/v1/payments/providers?clientRuntime=telegram-tma
```

返回 `telegram-stars` 渠道。

```text
POST /api/v1/payments/callback/telegram-stars
```

- 不带 `X-Telegram-Bot-Api-Secret-Token` 返回 `401`。
- 带正确 secret 返回 `200`。

Telegram `getWebhookInfo` 当前显示：

- `url=https://api.seefactory.xyz/api/v1/payments/callback/telegram-stars`
- `pending_update_count=0`
- `allowed_updates=["message","pre_checkout_query"]`
- `last_error_message=null`

## 5. 生产模式阻塞项

当前服务器仍为 `NODE_ENV=development`。不能直接切换到 `NODE_ENV=production`，因为后端现有生产硬闸门会要求所有首发端凭据齐全。当前仍缺：

- `WECHAT_MINIAPP_APP_ID`
- `WECHAT_MINIAPP_APP_SECRET`
- `ALIPAY_APP_ID`
- `ALIPAY_APP_PRIVATE_KEY`
- `ALIPAY_PUBLIC_KEY`
- `QQ_MINIAPP_APP_ID`
- `QQ_MINIAPP_APP_SECRET`
- `BRIDGE_API_KEYS`

在这些凭据补齐前，强行切换 production 会导致后端拒绝启动。当前 Telegram Stars 支付链路已经按真实 Bot webhook 和真实 `telegram-stars` 渠道运行，但全局生产模式需要等待上述凭据补齐后再切换。
