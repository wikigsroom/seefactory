# 2026061921 Telegram Stars 前端拉起说明

本文记录 seeFactory 用户端 Telegram Stars 支付拉起的当前实现契约。

## 1. 背景

TMA 端默认优先使用 Telegram Stars。后端已经通过 Bot API 创建 invoice link，前端需要在 Telegram Mini App 内拉起支付，而不是只展示或复制链接。

## 2. 当前流程

1. 用户在 TMA 内创建充值订单或生成时付费订单。
2. 前端调用：

```text
POST /api/v1/payments/telegram-stars-orders
```

3. 后端返回 `invoiceLink`、`starsAmount`、`status`。
4. `PaymentSheet` 展示 Stars 数量和“Stars 支付链接”。
5. 用户点击 `打开 Stars 支付`。
6. 前端调用：

```js
Telegram.WebApp.openInvoice(invoiceLink, callback)
```

7. 回调状态为 `paid` 或 `pending` 时，前端触发订单状态刷新。

## 3. 回调处理

| openInvoice 状态 | 前端处理 |
| --- | --- |
| `paid` | Toast 提示支付完成，并调用 `onRefresh` 刷新订单 |
| `pending` | Toast 提示处理中，并调用 `onRefresh` 刷新订单 |
| `failed` | Toast 提示支付失败 |
| 其他状态 | Toast 提示支付未完成 |

## 4. 降级策略

如果当前环境不存在 `Telegram.WebApp.openInvoice`：

- 前端复制 `invoiceLink`。
- Toast 提示用户需要在 Telegram 内完成支付。

面向用户的弹窗文案统一使用“Stars 支付链接”，不直接展示 `Invoice 链接` 英文术语。

## 5. 文件

- `app/src/components/PaymentSheet.jsx`：Stars 支付按钮与 `openInvoice` 调用。
- `app/src/app.jsx`：Telegram WebApp 初始化。
- `backend/src/providers/telegram-stars.provider.ts`：创建 invoice link。
- `backend/src/services/payment.service.ts`：Telegram Stars 支付订单和 webhook 处理。

补充：当前 `PaymentSheet` 已为 Stars 支付按钮增加“拉起中...”状态，`paid` 与 `pending` 回调均会自动刷新订单。实现记录见 `docs/2026062029用户端支付拉起反馈闭环说明.md`。
