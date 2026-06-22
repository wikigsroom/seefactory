# 20260621 BotFather 开通 TMA 操作清单

## 目标

将 `@seefactory_bot` 开通为 seeFactory Telegram Mini App，并让入口 `https://t.me/seefactory_bot/app` 打开 `https://tma.seefactory.xyz/`。

## 已自动完成

- Bot Token 已配置到服务器后端 `.env`。
- 后端 `seefactory-backend` 已重启并通过健康检查。
- Bot API 已设置：
  - Bot 名称：`seeFactory`
  - 短描述：`深邃质感的 AI 视觉工厂。`
  - 完整描述：`seeFactory 是面向 Telegram Mini App 与移动端的 AI 视觉生成工具，支持头像、写真、商品图、创意作品生成、作品广场、保存下载、点数支付与 Telegram Stars。`
  - 菜单按钮：`打开 seeFactory`
  - 菜单按钮 URL：`https://tma.seefactory.xyz/`
  - 命令：`/start`、`/app`

## 需要在 BotFather 手动完成

1. 打开 Telegram，进入 `@BotFather`。
2. 选择或输入 `/mybots`。
3. 选择 `@seefactory_bot`。
4. 进入 `Bot Settings` 或 `Mini Apps` 相关入口。
5. 创建或编辑 Main Mini App。
6. `short_name` 填写：`app`。
7. Web App URL 填写：`https://tma.seefactory.xyz/`。
8. Mini App 名称填写：`seeFactory`。
9. 上传图标：`docs/tma-assets/seefactory-bot-icon-512.png`。
10. 如要求上传更高清图标，使用：`docs/tma-assets/seefactory-bot-icon-1024.png`。
11. 保存后，在 Telegram 中打开：`https://t.me/seefactory_bot/app`。

## 可上传预览图

以下预览图均按 390x844 移动端比例导出，可用于 BotFather 或后续运营资料：

| 页面 | 文件 |
| --- | --- |
| 首页 | `docs/tma-assets/preview/01-home.png` |
| 创作中心 | `docs/tma-assets/preview/02-create-center.png` |
| 作品广场 | `docs/tma-assets/preview/03-gallery.png` |
| 我的 | `docs/tma-assets/preview/04-mine.png` |

## 推荐展示文案

### 一句话描述

深邃质感的 AI 视觉工厂。

### 完整描述

seeFactory 是面向 Telegram Mini App 与移动端的 AI 视觉生成工具，支持头像、写真、商品图、创意作品生成、作品广场、保存下载、点数支付与 Telegram Stars。

## 验收标准

- BotFather 保存后，Telegram Bot API `getMe` 中 `has_main_web_app` 应变为 `true`。
- `https://t.me/seefactory_bot/app` 可在 Telegram 内打开。
- TMA 页面内登录时能拿到 `window.Telegram.WebApp.initData`。
- 后端能使用 `TELEGRAM_BOT_TOKEN` 完成 initData 验签登录。
- 充值或生成付费时，TMA 能拉起 Telegram Stars invoice。

## 注意事项

- BotFather Web App URL 填 `https://tma.seefactory.xyz/`，不是 `https://t.me/seefactory_bot/app`。
- `https://t.me/seefactory_bot/app` 是用户访问入口，不是实际承载页面。
- Bot Token 只允许放在服务器后端环境变量，不要放入前端构建产物。
