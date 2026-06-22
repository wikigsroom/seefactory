# 2026062098 AppConfig OpenAPI 结构化契约说明

## 1. 背景

`GET /app/config` 是用户端启动时读取品牌、首页视频、功能开关、客服信息、法务主体和生成限制的基础接口。此前 OpenAPI 对该接口只使用通用 `DataResponse`，虽然后端和前端已经实现了结构化字段，但接口文档本身无法约束字段漂移。

本次将 `/app/config` 响应升级为专用 `AppConfigResponse`，并纳入后端 OpenAPI 校验。

## 2. 契约内容

`GET /app/config` 的 `data` 必须包含以下对象：

- `brand`：品牌名、logo、favicon。
- `home`：首页背景视频、封面、兜底模式、固定背景、静音、循环、遮罩透明度、主卡片透明度。
- `feature`：生成、充值、作品广场、代理中心四类功能开关。
- `customer`：微信、Telegram、邮箱、二维码和客服说明。
- `legal`：协议运营主体、联系邮箱、联系地址、适用法域。
- `generation`：单用户并发生成限制和固定结果张数。

## 3. 防回归要求

- `/app/config` 不得回退到通用 `DataResponse`。
- OpenAPI 必须保留 `AppConfigPayload`、`AppBrandConfig`、`AppHomeConfig`、`AppFeatureConfig`、`AppCustomerConfig`、`AppLegalConfig`、`AppGenerationConfig`。
- `backend/scripts/verifyOpenApiRoutes.ts` 必须检查上述 schema 与路由响应引用。
- 后端实际返回字段、用户端 `useAppConfig` 默认值、Admin AppConfig 面板和 OpenAPI schema 必须同步维护。

## 4. 验证方式

本次验证入口：

```bash
pnpm --dir backend verify:openapi
pnpm verify:workspace-policy
pnpm verify
```

根级 `pnpm verify` 会串联后端、管理后台和用户端验证，确保 OpenAPI 契约不会脱离实际实现。
