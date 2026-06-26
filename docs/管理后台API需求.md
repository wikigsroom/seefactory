# seeFactory 管理后台 API 需求

## 1. 文档目标

本文档定义 seeFactory Admin Dashboard 需要对接的后台 API。管理后台程序位于：

```text
C:\dev\sandbox\seeFactoryMiniApp\admin
```

后端程序位于：

```text
C:\dev\sandbox\seeFactoryMiniApp\backend
```

本 API 文档约束管理端和后端的接口契约，和《管理后台需求文档.md》《后端需求文档.md》保持一致。

## 2. 已确认 API 约束

- 管理后台只支持管理员账号密码登录。
- 只有 `super_admin` 可以登录和访问后台接口。
- 普通 `user` 不允许访问后台。
- 管理员 token 由前端存储在 `localStorage`。
- 后端 CORS 允许任意地址请求。
- 后台所有业务删除均为软删除。
- 所有列表必须支持分页、筛选、排序。
- 所有表格型模块必须支持批量选择、批量导出、全量导出。
- 导出统一 CSV，不支持 XLSX。
- 全量导出不限制行数，必须通过异步导出任务处理。
- 导出文件永久保存到阿里云 OSS，不设置自动过期清理。
- 数据看板图表必须支持 PNG 导出。
- 后台状态刷新采用手动刷新，不做自动轮询。
- 支付渠道支持微信支付、支付宝支付、抖音支付、QQ 支付、Telegram Stars、Crypto bridge。
- 支付渠道按端固定：微信小程序走微信支付，支付宝小程序走支付宝支付，抖音小程序走抖音支付，QQ 小程序走 QQ 支付，Telegram Mini App 优先走 Telegram Stars 并可配置 Crypto bridge，H5 走 Crypto bridge。
- 点数充值与生成直接支付按支付单位执行固定换算：`1 CNY = 1 点`、`1 USD/USDT/USDC = 7 点`、`2 Stars = 1 点`；Crypto 钱包充值按 `WALLET_CURRENCY` 记账，默认 `USD`。
- Crypto bridge 默认使用 `crypto_bridge` provider；订单创建调用 bridge `/api/v2/create`，订单完成以 bridge `/api/v2/order` 返回 `DONE` 为准。
- 不开放支付退款、点数退款、代理提现；用户平台钱包提现必须开放并由 Admin 审核。
- NewAPI 不设主从，按渠道循环轮换；当前渠道失败就尝试下一个，单任务最多 5 次。
- OSS 只允许阿里云 OSS。
- 包管理器统一 pnpm，Node.js 建议 22 LTS。
- 不提供固定充值档位，用户自填金额充值，或生成时直接付费。
- 生成时付费采用本次生成全额支付，不做余额补差和混合支付。
- 单个用户最多允许 5 个排队中或生成中的任务；所有工具单次生成结果数量固定为 1。
- 首版包含作品广场，后台需要支持精选、排序、隐藏、恢复和公开详情管理。
- 案例完整提示词公开可见，不需要登录或付费查看。
- 用户端不提供代理申请；代理身份、邀请码和邀请关系完全由 Admin 人工配置。
- 协议默认正文见 `docs/协议文本.md`，后台接口需要支持完整 Markdown 正文读取和编辑。
- 首个超级管理员通过环境变量和一次性初始化脚本创建，不提供公开初始化 API。
- 管理后台所有接口错误响应必须提供可驱动统一 loading、toast、modal、field error、error state 的结构化字段。
- 用户已确认后续未明确事项全部由项目侧自拟；管理端 API 默认分页、导出格式、Token 时效、结构化错误、审计日志、OSS 路径和支付订单有效期统一按 `docs/2026061902自拟补充决策.md` 执行。
- 当前 Admin 通用反馈、资源页分页导出、应用配置管理和生成任务取消实现见 `docs/2026061925管理后台反馈分页与任务取消实现说明.md`。
- 当前 Admin 列表筛选、列头排序、日期范围筛选和导出排序一致性见 `docs/2026061926管理后台列表筛选排序实现说明.md`。
- 当前 Admin 通用详情查看和审计日志详情资源映射见 `docs/2026062002管理后台通用详情查看实现说明.md`。
- 当前 Admin 用户点数人工调整入口见 `docs/2026062003管理后台用户点数调整实现说明.md`。

## 3. 通用接口规范

### 3.1 Base URL

管理端接口统一前缀：

```text
/api/v1/admin
```

少量用户端共享配置接口仍可复用：

```text
/api/v1
```

### 3.2 请求头

```text
Authorization: Bearer <adminAccessToken>
X-Client-Type: admin-dashboard
X-Client-Version: 2026061901
```

### 3.3 响应结构

```json
{
  "success": true,
  "message": "ok",
  "data": {},
  "requestId": "req_202606190001"
}
```

错误响应结构：

```json
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "message": "字段校验不通过",
  "userMessage": "请检查表单中标红的内容",
  "fieldErrors": {
    "name": "请输入名称"
  },
  "retryable": false,
  "action": "fix_form",
  "requestId": "req_202606190001"
}
```

要求：

- `userMessage` 必须为中文，可直接用于 toast、modal 或 error state。
- `fieldErrors` 用于表单字段级错误定位。
- `retryable=true` 时前端必须显示重试入口。
- `action` 用于指导前端行为：`login`、`retry`、`fix_form`、`contact_support`、`refresh_payment`。
- 导出、导入、支付同步、任务重试、NewAPI 测试等异步操作必须返回可展示的任务状态或错误原因。
- 列表、导出、详情和审计日志的敏感字段边界必须遵守 `docs/2026061911管理后台敏感配置编辑说明.md`；审计日志不得保存密钥、私钥、token、callback secret 明文。

### 3.4 分页结构

```json
{
  "list": [],
  "page": 1,
  "pageSize": 20,
  "total": 100,
  "hasMore": true
}
```

### 3.5 通用查询参数

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `page` | number | 页码，从 1 开始 |
| `pageSize` | number | 每页数量 |
| `keyword` | string | 搜索关键词 |
| `sortBy` | string | 排序字段 |
| `sortOrder` | string | `asc`、`desc` |
| `status` | string | 状态筛选 |
| `dateFrom` | string | 开始时间 |
| `dateTo` | string | 结束时间 |
| `includeDeleted` | boolean | 是否包含软删除数据 |
| `enabled` | boolean string | 启用状态筛选，取值 `true` 或 `false` |
| `provider` | string | 渠道或平台筛选 |
| `toolKey` | string | 工具 Key 筛选 |
| `userId` | string | 用户 ID 筛选 |

### 3.6 软删除约定

- `DELETE` 表示软删除。
- 后端设置 `deletedAt`、`deletedBy`。
- 恢复使用 `POST /:id/restore`。
- 默认列表不返回软删除数据。
- 物理删除接口首版不开放。

## 4. 鉴权接口

### POST `/api/v1/admin/auth/login`

管理员账号密码登录。

请求：

```json
{
  "account": "admin@seefactory.ai",
  "password": "password"
}
```

响应：

```json
{
  "accessToken": "admin_access_token",
  "refreshToken": "admin_refresh_token",
  "admin": {
    "id": "admin_user_id",
    "account": "admin@seefactory.ai",
    "nickname": "超级管理员",
    "role": "super_admin"
  }
}
```

要求：

- 只允许 `super_admin` 登录成功。
- `user` 角色必须返回 403。
- 登录失败写入安全日志。
- 首个 `super_admin` 由后端初始化脚本创建，管理后台 API 不提供公开注册或公开初始化接口。

### POST `/api/v1/admin/auth/refresh`

刷新管理员 token。

请求体：

```json
{
  "refreshToken": "admin_refresh_token"
}
```

要求：

- 后端校验 refresh token 的 `sid`、`jti` 和服务端会话状态。
- 刷新成功后必须轮换 refresh token，旧 refresh token 立即失效。
- 刷新后的用户仍必须是 `super_admin`，否则返回 403。

### POST `/api/v1/admin/auth/logout`

退出登录，使 refresh token 对应的服务端会话失效。

请求体：

```json
{
  "refreshToken": "admin_refresh_token"
}
```

要求：

- 后端写入会话 `revokedAt`。
- 接口应保持幂等，前端无论请求成功或失败都要清理本地登录态。

### GET `/api/v1/admin/auth/me`

获取当前管理员信息。

## 5. Dashboard 接口

### GET `/api/v1/admin/dashboard/summary`

获取总览指标。

查询参数：

| 参数 | 说明 |
| --- | --- |
| `range` | `today`、`yesterday`、`7d`、`30d`、`custom` |
| `dateFrom` | 自定义开始时间 |
| `dateTo` | 自定义结束时间 |

返回模块：

- 用户概览。
- 生成概览。
- 收入概览。
- NewAPI 状态。
- 代理概览。
- 异常列表。

### GET `/api/v1/admin/dashboard/charts`

获取图表数据。

### POST `/api/v1/admin/dashboard/charts/export-png`

导出图表 PNG。

请求：

```json
{
  "chart": "payments",
  "days": 7
}
```

说明：

- `chart` 支持 `registrations`、`generations`、`payments`、`works`。
- `days` 范围为 7 到 30。
- 当前实现由后端根据 Dashboard 聚合数据生成真实 PNG 并创建导出任务；生产环境写入阿里云 OSS，开发环境可通过导出任务下载接口现场生成。
- 前端仍可保留本地 canvas PNG 导出作为即时下载能力，但后台 API 以服务端 PNG 导出任务为准。

## 6. 用户管理接口

### GET `/api/v1/admin/users`

用户列表。支持分页、筛选、排序、搜索、包含软删除。

筛选：

- 平台。
- 状态。
- 角色。
- 注册时间。
- 最近登录时间。

### GET `/api/v1/admin/users/:id`

用户详情。

返回：

- 基础资料。
- 登录身份。
- 点数余额。
- 作品统计。
- 生成任务统计。
- 代理关系。

### PATCH `/api/v1/admin/users/:id`

编辑用户全部资料字段。

允许编辑：

- 昵称。
- 头像。
- 手机号。
- 邮箱。
- 状态。
- 角色。
- 备注。
- 平台资料快照。
- 扩展资料。

### GET `/api/v1/admin/users/:id/identities`

查看某个用户的登录身份。支持 `includeDeleted=true` 返回已解绑身份。

### POST `/api/v1/admin/users/:id/identities`

给指定用户绑定登录身份。

请求字段：

- `provider`：平台，例如 `telegram-tma`、`wechat-miniapp`、`h5-google`。
- `providerUserId`：平台用户 ID。
- `appId`：应用 ID，默认 `default`。
- `unionId`：可选。
- `nickname`：可选平台昵称。
- `avatarUrl`：可选平台头像 URL。
- `setPrimary`：是否设为主身份。

### PATCH `/api/v1/admin/users/:id/identities/:identityId`

编辑指定用户的登录身份。编辑后仍必须满足 `provider + providerUserId + appId` 唯一。

### DELETE `/api/v1/admin/users/:id/identities/:identityId`

解绑指定用户的登录身份。删除为软删除。如果解绑的是主身份，后端自动选择另一个活跃身份作为主身份；没有可用身份时清空主身份。

### POST `/api/v1/admin/users/:id/identities/:identityId/restore`

恢复指定用户的已解绑登录身份。

### POST `/api/v1/admin/users/:id/identities/:identityId/set-primary`

将指定活跃登录身份设为主身份。

### GET `/api/v1/admin/auth-identities`

登录身份资源列表。支持分页、关键词搜索、`includeDeleted=true`、CSV 导出。

### POST `/api/v1/admin/auth-identities`

创建登录身份资源。必须传 `userId`，其余字段与用户维度绑定接口一致。

### GET `/api/v1/admin/auth-identities/:id`

登录身份详情。不得返回加密 token、session key 等敏感字段。

### PATCH `/api/v1/admin/auth-identities/:id`

编辑登录身份资源。

### DELETE `/api/v1/admin/auth-identities/:id`

解绑登录身份资源。

### POST `/api/v1/admin/auth-identities/:id/restore`

恢复登录身份资源。

### POST `/api/v1/admin/auth-identities/:id/set-primary`

将登录身份资源设为其所属用户的主身份。

登录身份 Admin 治理规则详见 `docs/2026061908账号身份Admin管理说明.md`。

### POST `/api/v1/admin/users/:id/credits-adjust`

人工调整点数。

请求：

```json
{
  "amount": 100,
  "type": "adjust"
}
```

要求：

- 不需要备注。
- 不需要二次确认。
- 必须写入点数流水和审计日志。

### DELETE `/api/v1/admin/users/:id`

软删除用户。

### POST `/api/v1/admin/users/:id/restore`

恢复用户。

## 7. 工具配置接口

### GET `/api/v1/admin/tool-categories`

工具分类列表。

### POST `/api/v1/admin/tool-categories`

创建分类。

### PATCH `/api/v1/admin/tool-categories/:id`

编辑分类。

### DELETE `/api/v1/admin/tool-categories/:id`

软删除分类。

### POST `/api/v1/admin/tool-categories/:id/restore`

恢复分类。

### GET `/api/v1/admin/tools`

工具列表。

### POST `/api/v1/admin/tools`

创建工具。

### PATCH `/api/v1/admin/tools/:id`

编辑工具。

必须支持编辑：

- 基础信息。
- 分类。
- 图标。
- 字段配置。
- 点数消耗。
- 模型选项。
- NewAPI 模型映射。
- 上传限制。
- 排序。
- 上下架。

### DELETE `/api/v1/admin/tools/:id`

软删除工具。

### POST `/api/v1/admin/tools/:id/restore`

恢复工具。

## 8. 案例内容接口

### GET `/api/v1/admin/prompt-cases`

案例列表。

规则：案例完整提示词首版公开可见，后台不提供“登录可见/付费可见”开关。

### POST `/api/v1/admin/prompt-cases`

创建案例。

### PATCH `/api/v1/admin/prompt-cases/:id`

编辑案例。

### POST `/api/v1/admin/prompt-cases/:id/publish`

发布案例。

### POST `/api/v1/admin/prompt-cases/:id/unpublish`

下架案例。

### DELETE `/api/v1/admin/prompt-cases/:id`

软删除案例。

### POST `/api/v1/admin/prompt-cases/:id/restore`

恢复案例。

## 9. 生成任务接口

### GET `/api/v1/admin/generation-tasks`

生成任务列表。

筛选：

- 状态。
- 工具。
- 模型。
- NewAPI 渠道。
- 用户。
- 时间。

### GET `/api/v1/admin/generation-tasks/:id`

生成任务详情。

任务规则：

- 单个用户最多允许 5 个 `queued` 或 `processing` 任务。
- 所有工具单次生成结果数量固定为 1。
- NewAPI 内部同一任务最多轮换 5 次，全部失败后不自动创建新任务。

### POST `/api/v1/admin/generation-tasks/:id/retry`

手动重试失败任务。

要求：

- 只允许 `super_admin`。
- 必须写入审计日志。
- 重试时后端按 NewAPI 渠道循环轮换选择渠道，最多尝试 5 次。
- 手动重试会创建新的任务或重置失败任务，不能绕过并发限制和点数规则。

### POST `/api/v1/admin/generation-tasks/:id/cancel`

取消排队中或处理中任务。

要求：

- 取消后回退本次扣点。
- 写入审计日志。
- 仅允许取消 `queued` 或 `processing` 任务。
- 取消后同步对应作品状态为 `canceled`。
- 点数回退必须走统一 `rollbackTask` 和 Admin 配置规则，不新增退款接口。

### 禁止接口

首版不提供任务退款接口。

## 10. 素材作品接口

### GET `/api/v1/admin/assets`

素材列表。

### GET `/api/v1/admin/assets/:id`

素材详情。

### DELETE `/api/v1/admin/assets/:id`

软删除素材记录。

### POST `/api/v1/admin/assets/:id/restore`

恢复素材记录。

### GET `/api/v1/admin/works`

作品列表。

### GET `/api/v1/admin/works/:id`

作品详情。

### DELETE `/api/v1/admin/works/:id`

软删除作品。

### POST `/api/v1/admin/works/:id/restore`

恢复作品。

## 10.1 作品广场接口

### GET `/api/v1/admin/gallery-works`

作品广场列表。

筛选：

- 分类。
- 工具。
- 图片/视频类型。
- 发布状态。
- 是否精选。
- 发布时间。

### GET `/api/v1/admin/gallery-works/:id`

作品广场详情，包含原始作品、生成任务、用户资料、公开详情 URL、下载 URL、浏览量和点赞量。

### PATCH `/api/v1/admin/gallery-works/:id`

编辑广场展示信息，支持标题、摘要、排序、精选状态。

### POST `/api/v1/admin/gallery-works/:id/feature`

设置为精选。

### POST `/api/v1/admin/gallery-works/:id/unfeature`

取消精选。

### POST `/api/v1/admin/gallery-works/:id/hide`

隐藏广场作品。隐藏不删除用户作品。

### POST `/api/v1/admin/gallery-works/:id/restore`

恢复广场作品。

## 11. 点数与支付接口

### GET `/api/v1/admin/credit-rules`

点数规则列表。

首版默认使用 `key=default` 的规则：

```json
{
  "key": "default",
  "enabled": true,
  "value": {
    "currency": "CNY",
    "pointRate": 1,
    "newUserGrantPoints": 70,
    "generationFailureRollback": true,
    "allowPayPerGeneration": true
  }
}
```

业务读取顺序：

- 新用户福利读取 `value.newUserGrantPoints`。
- 余额与充值换算读取 `value.pointRate`，充值配置可覆盖。
- 生成失败是否回退读取 `value.generationFailureRollback`。
- 生成时直接支付开关读取 `value.allowPayPerGeneration`。

### POST `/api/v1/admin/credit-rules`

创建点数规则。

### PATCH `/api/v1/admin/credit-rules/:id`

编辑点数规则。

### GET `/api/v1/admin/credit-transactions`

点数流水列表。

### GET `/api/v1/admin/recharge-settings`

充值配置列表。

首版默认使用 `key=default` 的配置：

```json
{
  "key": "default",
  "enabled": true,
  "value": {
    "currency": "CNY",
    "pointRate": 1,
    "minAmountCents": 100,
    "maxAmountCents": 999900,
    "allowCustomAmount": true,
    "allowPayPerGeneration": true
  }
}
```

用户端 `/credits/recharge-settings` 返回该配置的业务化结果。充值下单必须校验 `minAmountCents`、`maxAmountCents` 与 `allowCustomAmount`，生成时直接支付必须校验 `allowPayPerGeneration`。

### POST `/api/v1/admin/recharge-settings`

创建充值配置。

### PATCH `/api/v1/admin/recharge-settings/:id`

编辑充值配置。

### DELETE `/api/v1/admin/recharge-settings/:id`

软删除充值配置。

### GET `/api/v1/admin/payment-providers`

支付渠道列表。

必须支持：

- 微信支付。
- 支付宝支付。
- 抖音支付。
- QQ 支付。
- Telegram Stars。
- Crypto bridge。
- disabled。
- mock 仅开发可用。

### POST `/api/v1/admin/payment-providers`

创建支付渠道配置。

### PATCH `/api/v1/admin/payment-providers/:id`

编辑支付渠道配置。

平台小程序支付的 `configEncrypted` 需要支持：

- 微信支付：`appId`、`mchId`、`privateKey`、`certificateSerialNo`、`notifyUrl`、`callbackSecret`。
- 支付宝支付：`appId`、`privateKey`、`gatewayUrl`、`notifyUrl`、`callbackSecret`。
- 抖音支付：`createOrderUrl`、`headers`、`requestTemplate`、`responsePayParamsPath`、`responseOrderIdPath`、`responseTokenPath`、`callbackSecret`。
- QQ 支付：`createOrderUrl`、`headers`、`requestTemplate`、`responsePayParamsPath`、`callbackSecret`。
- Crypto bridge：不允许保存 `bridgeApiKeys`、`bridgeApiKey`、`bridgeApiSecret`、`apiKey`、`apiSecret` 等 Bridge 密钥字段；Bridge Key 与 Bridge Base URL 只能由后端运行环境变量提供。

具体支付准备接口见 `docs/2026061910多端平台支付实现说明.md`。

包含 `configEncrypted` 的资源必须遵守 `docs/2026061911管理后台敏感配置编辑说明.md`：列表与导出脱敏，编辑前拉详情，详情失败时空 JSON 字段不提交。

### POST `/api/v1/admin/payment-providers/:id/test`

测试支付渠道配置。默认 `dryRun=true`，只检查商户参数、密钥占位值、回调地址、回调密钥和请求模板，不创建真实支付订单。

`crypto_bridge` 测试只检查环境变量 `BRIDGE_API_KEYS`、`BRIDGE_API_BASE_URL` 与轮询配置，不读取 Admin JSON 中的 Bridge Key。

请求：

```json
{
  "dryRun": true
}
```

返回：

- `ok`：required 检查项是否全部通过。
- `mode`：`dry_run`、`health_endpoint` 或 `telegram_get_me`。
- `checks`：逐项检查结果。
- `requestPreview`：无敏感信息的请求预览。

当显式 `dryRun=false` 且配置了 `healthEndpoint` 时，后端会调用健康检查端点；Telegram Stars 会调用 Bot API `getMe` 做无成本检查。实现细节见 `docs/2026061913支付渠道后台测试说明.md`。

### GET `/api/v1/admin/payment-orders`

支付订单列表。

### GET `/api/v1/admin/payment-orders/:id`

支付订单详情。

### POST `/api/v1/admin/payment-orders/:id/mark-paid`

人工标记主支付订单为已支付。该接口必须走统一入账逻辑，不能只改 `payment_orders.status`。

规则：

- 若订单已是 `paid`，不重复发点，只补跑佣金幂等逻辑。
- 若订单不是 `paid`，更新为 `paid`，创建点数流水，记录 `operatorId`，并补跑代理佣金。
- 点数流水 `reason=admin_mark_paid`。
- 可选提交 `providerTradeNo`。

### POST `/api/v1/admin/payment-orders/:id/close`

人工关闭非已支付订单。已支付订单不得关闭，不退款、不回退点数、不生成佣金。

### POST `/api/v1/admin/payment-orders/:id/mark-failed`

人工标记非已支付订单为失败。已支付订单不得标记失败，不退款、不回退点数、不生成佣金。

说明：

- `PATCH /api/v1/admin/payment-orders/:id` 不允许直接提交 `status` 字段。
- 支付订单状态必须通过上述动作接口处理。
- 详细规则见 `docs/2026061916主支付订单人工处理说明.md`。

### 禁止接口

首版不提供支付退款接口。

## 12. 支付扩展接口

### GET `/api/v1/admin/payment/acquiring-setting`

获取当前唯一 active crypto bridge 收单配置。

### PUT `/api/v1/admin/payment/acquiring-setting`

创建或更新唯一 active crypto bridge 收单配置。

请求字段：

- `chain`：平台最终收款链，例如 `tron`、`bsc`。
- `token`：平台最终收款代币，例如 `USDT`、`USDC`。
- `bridgeCurrency`：平台接收 bridge currency。
- `receiveAddress`：平台最终收款地址。
- `enabled`：是否启用。
- `active`：是否 active。
- `remark`：备注。

规则：

- 保存新 `active=true && enabled=true` 配置时，后端必须自动取消其他同 provider 的有效 active 配置。
- 唯一 active 约束由后端强制执行，不依赖管理后台页面状态；专用接口、通用资源接口、单条恢复和批量恢复都必须遵守。
- 所有修改写入审计日志。
- 真实 bridge API key 不通过 Admin 表单、通用资源 JSON 或数据库保存，只允许运行环境变量注入；若尝试保存，后端返回 `CRYPTO_BRIDGE_ADMIN_KEY_FORBIDDEN`。

### GET `/api/v1/admin/payment/acquiring-settings`

Crypto 收单路线列表。

### POST `/api/v1/admin/payment/acquiring-settings`

创建 Crypto 收单路线。

请求字段：

- Bridge provider，默认 `crypto_bridge`。
- 收款链。
- 收款代币。
- Bridge currency。
- 平台收款地址。
- 启用状态。

规则：

- 支持 Ethereum、BNB Smart Chain、Polygon、Arbitrum、Base、Solana、TRON、TON 的主流稳定币路线。
- Bridge currency 由 provider 映射生成，只读保存，不允许管理员自由输入。
- 创建 `active=true && enabled=true` 路线后，后端自动保留本次路线为唯一有效 active，并将其他有效 active 路线置为 inactive。

### PATCH `/api/v1/admin/payment/acquiring-settings/:id`

编辑 Crypto 收单路线。

规则：

- 当编辑后的路线为 `active=true && enabled=true` 时，后端自动取消其他有效 active 路线。
- 通过通用资源接口 `/api/v1/admin/crypto-acquiring-settings` 新增、编辑或恢复数据时，也必须执行同样的唯一 active 仲裁。

### GET `/api/v1/admin/payment/crypto-orders`

Crypto 充值订单列表。

字段：

- 用户。
- 钱包记账金额。
- 稳定币实付金额。
- 链。
- 代币。
- Bridge order ID。
- 用户打币地址。
- 平台收款地址。
- 本地状态。
- Bridge 状态。
- 过期时间。
- 入账流水。

### GET `/api/v1/admin/payment/crypto-orders/:id`

Crypto 充值订单详情。

### POST `/api/v1/admin/payment/crypto-orders/:id/sync`

手动同步 Crypto 订单状态。

说明：

- 后台状态刷新为手动刷新。
- 同步结果必须幂等。
- 当前实现会按 `bridgeOrderId + bridgeToken` 调用 bridge `/api/v2/order`，更新 `crypto_payments.status/bridgeStatus`。
- 返回 `{ crypto, providerStatus }`。
- 当同步结果为 `paid` 且订单属于钱包充值时，若尚未入账，则幂等创建 `wallet_transactions.recharge` 并增加钱包余额。
- 当同步结果为 `paid` 且订单关联主支付订单时，按点数支付链路幂等创建点数流水、标记主支付订单为 `paid` 并补跑代理佣金。
- 当同步结果为 `expired` 或 `failed` 时不入账；若关联主支付订单且主订单仍为 `pending`，则分别更新为 `closed` 或 `failed`。
- 详细规则见 `docs/2026061914Crypto支付手动同步说明.md`。

### GET `/api/v1/admin/wallet-withdrawals`

钱包提现申请列表。必须支持分页、筛选、排序、批量导出、全量导出。

字段：

- 用户。
- 金额与币种。
- 提现链、代币、地址、Memo。
- 状态：`pending`、`approved`、`rejected`、`paid`、`cancelled`。
- 冻结流水、解冻流水、打款流水。
- 付款凭证 `payoutRef`。
- 审核管理员、审核时间、打款时间。

### GET `/api/v1/admin/wallet-withdrawals/:id`

钱包提现详情。

### PATCH `/api/v1/admin/wallet-withdrawals/:id`

审核或处理钱包提现。

请求字段：

- `status`：`approved`、`rejected`、`paid`。
- `payoutRef`：标记 `paid` 时必填。
- `adminNote`：可选备注。

规则：

- `pending -> approved` 仅改变审核状态，不解冻余额。
- `pending/approved -> rejected` 必须解冻余额。
- `pending/approved -> paid` 必须填写 `payoutRef`，并扣减冻结余额。
- 所有动作必须写入审计日志。

### GET `/api/v1/admin/payment/telegram-stars-orders`

Telegram Stars 订单列表。

字段：

- 用户。
- 人民币标价金额。
- Stars 数量。
- Stars/点折算快照。
- invoice link。
- payload。
- Telegram payment charge id。
- 本地状态。
- 入账流水。
- 创建时间。

### GET `/api/v1/admin/payment/telegram-stars-orders/:id`

Telegram Stars 订单详情。

### POST `/api/v1/admin/payment/telegram-stars-orders/:id/sync`

手动同步或重新查询 Telegram Stars 订单状态。首版不提供退款接口。

## 13. 代理分佣接口

### GET `/api/v1/admin/agents`

代理列表。

### GET `/api/v1/admin/agents/:id`

代理详情。

### PATCH `/api/v1/admin/agents/:id`

编辑代理状态。代理身份完全由 Admin 人工开通、关闭和维护，用户端不提供代理申请入口。

### GET `/api/v1/admin/agent-relations`

邀请关系列表。

### POST `/api/v1/admin/agent-relations`

人工创建邀请关系。

### PATCH `/api/v1/admin/agent-relations/:id`

人工解绑、改绑或禁用邀请关系。用户不能自行解绑或改绑；Admin 操作必须写入审计日志。

### GET `/api/v1/admin/commission-records`

佣金记录列表。佣金记录由支付订单完成后系统幂等生成，后台只允许查询、筛选、导出和软删除/恢复，不开放手工新增。核心字段包括 `userId`、`agentId`、`agentUserId`、`relationId`、`paymentOrderId`、`level`、`sourceAmountCents`、`commissionRate`、`commissionAmountCents`、`status`、`paidAt`、`settleAt`。

### POST `/api/v1/admin/commission-records/settle-due`

结算已到期佣金。后端只处理 `status=pending` 且 `settleAt` 已到期的佣金记录，更新为 `settled` 并写入 `settledAt`。该接口用于 Admin 手动补偿自动结算任务，不开放代理提现、打款或退款能力。

### 禁止接口

首版不提供代理提现接口。

## 14. NewAPI 渠道接口

当前后端同时支持 `/api/v1/admin/newapi-providers` 与 `/api/v1/admin/generation-provider-configs` 两套路由；管理端页面默认使用 `/newapi-providers`，文档兼容路径继续可用。实现细节以 `docs/2026061912NewAPI后台测试与排序说明.md` 为准。

### GET `/api/v1/admin/generation-provider-configs`

NewAPI 渠道列表。

### POST `/api/v1/admin/generation-provider-configs`

创建 NewAPI 渠道。

### PATCH `/api/v1/admin/generation-provider-configs/:id`

编辑 NewAPI 渠道。

支持字段：

- Base URL。
- API Key。
- 模型映射。
- 能力。
- 循环轮换顺序。
- 单任务最大尝试次数，固定上限 5。
- 是否启用。
- 是否参与循环轮换。

### POST `/api/v1/admin/generation-provider-configs/:id/test`

默认 `dryRun=true`，只做配置校验与请求预览，不触发真实生成；当配置 `healthEndpoint` 且显式 `dryRun=false` 时，调用健康检查端点。

测试渠道连接。

### POST `/api/v1/admin/generation-provider-configs/:id/test-model`

默认 `dryRun=true`，只预览模型请求；显式 `dryRun=false` 时使用指定渠道调用真实 NewAPI，结果写入 OSS，可能产生模型成本。

测试模型调用。

### POST `/api/v1/admin/generation-provider-configs/reorder`

支持 `ids` 顺序数组或 `items[{id|key,sort}]`；排序仅作用于 `provider=newapi` 的渠道，并写入审计日志。

调整渠道循环轮换顺序。

要求：

- 生成任务调用失败时，后端必须按循环顺序尝试下一个可用渠道。
- 单任务最多尝试 5 次。

## 15. 应用配置接口

### GET `/api/v1/admin/app-configs`

配置列表。

### PATCH `/api/v1/admin/app-configs/:key`

编辑配置。

必须支持并保持以下用户端功能开关 key：`feature.generationEnabled`、`feature.galleryEnabled`、`feature.rechargeEnabled`、`feature.agentEnabled`。用户端会直接消费 `/api/v1/app/config` 返回值隐藏入口、禁用操作或阻断请求，字段不得改名。
这些 key 也被后端业务接口直接读取并用于服务端拦截，不能只作为前端展示配置处理。

### GET `/api/v1/admin/bootstrap-configs/preview`

预览 `docs/初始化配置建议.md` 对应的首批配置导入差异，包括将新增、覆盖、跳过的工具、案例、点数规则、支付渠道、客服、首页视频、作品广场和协议运营主体配置。

当前实现返回每个模块的差异摘要：

```json
{
  "tools": {
    "existing": 0,
    "incoming": 4,
    "willCreate": 4,
    "willOverwrite": 0,
    "willSkip": 0
  }
}
```

字段说明：
- `existing`：当前集合中的总记录数。
- `incoming`：初始配置建议内该模块待导入条数。
- `willCreate`：本次确认导入后会新增的条数。
- `willOverwrite`：本次确认导入会覆盖的条数；首版导入只补齐缺失项，因此固定为 `0`。
- `willSkip`：已存在相同业务键、本次会跳过的条数。

### POST `/api/v1/admin/bootstrap-configs/import`

导入初始配置建议。导入后所有配置必须可在后台编辑、禁用、删除或重新发布；导入操作必须写入审计日志。

管理后台必须先调用预览接口展示差异弹窗，再由管理员确认导入。导入成功后刷新通用资源列表缓存，并展示中文成功提示。

配置范围：

- 品牌。
- Logo。
- Favicon。
- 首页视频。
- 客服。
- 协议。
- 功能开关。
- 多端开关。

### GET `/api/v1/admin/agreements`

协议列表，返回用户协议、隐私政策、创作与生成服务条款、代理推广协议的标题、版本、启用状态、发布时间。

### GET `/api/v1/admin/agreements/:type`

协议详情，`type` 支持 `user`、`privacy`、`creator`、`agent`，必须返回完整 `contentMarkdown`。

### PATCH `/api/v1/admin/agreements/:type`

编辑协议草稿，支持标题、版本、完整 Markdown 正文、可选外链。

### POST `/api/v1/admin/agreements/:type/publish`

发布协议版本。发布后用户端获取最新启用版本，已登录用户在需要时重新确认。

发布后的公开读取接口 `GET /api/v1/agreements/:type` 必须返回结构化 `AgreementResponse`，包含 `id`、`type`、`title`、`version`、`contentMarkdown`、`externalUrl`、`status`、`publishedAt`、`createdAt`、`updatedAt`，不得向用户端暴露数据库内部字段。实现说明见 `docs/20260620-100协议公开接口结构化契约说明.md`。

## 16. 审计日志接口

### GET `/api/v1/admin/audit-logs`

审计日志列表。

要求：

- 只读。
- 不允许编辑。
- 不允许删除。
- 支持筛选和导出。

### GET `/api/v1/admin/audit-logs/:id`

审计日志详情。

## 17. 导出接口

### POST `/api/v1/admin/export-tasks`

创建导出任务。

请求：

```json
{
  "module": "users",
  "filters": {
    "status": "active"
  },
  "ids": []
}
```

说明：

- `module` 为后台资源名，例如 `users`、`works`、`payment-orders`。
- `filters` 为空对象时表示全量导出。
- `ids` 存在时表示已选数据批量导出，并会合并到 `_id in ids` 条件。
- `format` 固定为 CSV。
- 全量导出不限制行数。
- 全量导出必须异步。
- 导出文件存储到阿里云 OSS。
- 导出文件永久保存，不设置自动过期清理。
- 导出操作必须写审计日志。

### POST `/api/v1/admin/{resource}/export`

创建指定资源的导出任务，等价于向 `/api/v1/admin/export-tasks` 提交 `module={resource}`。用于单段资源名的便捷导出入口。

请求：

```json
{
  "filters": {
    "keyword": "seeFactory"
  },
  "ids": []
}
```

### GET `/api/v1/admin/export-tasks`

导出任务列表，走通用资源列表接口。

### GET `/api/v1/admin/export-tasks/:id`

导出任务详情。

### GET `/api/v1/admin/export-tasks/:id/download`

下载导出文件。如果文件已上传 OSS，后端返回重定向；否则返回后端即时生成的 CSV。

2026062087 更新：已上传 OSS 的导出文件不得原样跳转 `fileUrl`，后端必须基于 `ExportTask.ossKey` 签发阿里云 OSS 短期 URL 后再重定向。Admin 前端必须统一调用该接口下载，不得直接打开任务记录中的外链。

## 18. 系统设置接口

### GET `/api/v1/admin/admin-users`

管理员列表。只返回 `role=super_admin` 的账号，不返回 `passwordHash`。

查询参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `page` | number | 页码 |
| `pageSize` | number | 每页数量 |
| `keyword` | string | 按账号、昵称、邮箱筛选 |
| `includeDeleted` | boolean | 是否包含软删除账号 |

### POST `/api/v1/admin/admin-users`

创建管理员。

请求体：

```json
{
  "account": "admin@seefactory.ai",
  "password": "至少 8 位",
  "nickname": "运营管理员",
  "email": "admin@seefactory.ai",
  "status": "active"
}
```

要求：

- 后端保存前必须 hash 密码。
- 管理员角色固定为 `super_admin`，前端不提供角色选择。
- 账号或邮箱重复返回 409。
- 创建操作必须写入审计日志。

### PATCH `/api/v1/admin/admin-users/:id`

编辑管理员。

请求体允许字段：

```json
{
  "account": "admin2@seefactory.ai",
  "password": "留空则不修改",
  "nickname": "运营管理员",
  "email": "admin2@seefactory.ai",
  "status": "disabled"
}
```

要求：

- 修改密码时必须重新 hash。
- 不允许通过该接口修改角色。
- 编辑操作必须写入审计日志。

### DELETE `/api/v1/admin/admin-users/:id`

软删除管理员。

要求：

- 仅写入 `deletedAt/deletedBy` 并将状态置为 `deleted`。
- 用户已确认允许软删除管理员账号，不需要二次确认。
- 删除操作必须写入审计日志。

### POST `/api/v1/admin/admin-users/:id/restore`

恢复软删除管理员。

要求：

- 清空 `deletedAt/deletedBy` 并将状态置为 `active`。
- 恢复操作必须写入审计日志。

### GET `/api/v1/admin/system/health`

系统健康检查。

检查项：

- MongoDB。
- 阿里云 OSS。
- 当前启用工具数量。
- 当前启用 NewAPI 渠道数量。
- 管理员数量、用户数量、待处理任务、待支付订单。
- API 环境、运行时长、内存占用、CORS 和导出策略。

要求：

- 该接口仅 `super_admin` 可访问。
- 返回值用于管理后台系统设置页展示，不应暴露密钥、连接串、OSS AK/SK 或支付商 token。
- NewAPI。
- 微信支付。
- 支付宝支付。
- 抖音支付。
- QQ 支付。
- Telegram Stars。
- Crypto bridge。

### GET `/api/v1/admin/system/readiness`

上线 Readiness 检查。

检查项：

- 运行基础：MongoDB、超级管理员、JWT 密钥。
- 外部凭据：Telegram、微信、支付宝、抖音、QQ、Google、X、Crypto bridge。
- 运营配置：AppConfig、工具分类、工具、公开案例、已发布协议。
- 生成链路：NewAPI 环境变量、NewAPI 渠道 dry-run、生成 Worker。
- 支付链路：各端支付覆盖、支付渠道 dry-run、唯一 active Crypto 收单路线、收款地址、轮询器。
- 存储交付：阿里云 OSS、公开或 CDN URL、下载签名有效期。
- 人工验收：多端真机登录、真实支付、真实生成、OSS 保存下载、正式协议和首页素材复核。

要求：

- 该接口仅 `super_admin` 可访问。
- 返回结构必须使用 `DeploymentReadinessResponse`，不得退回通用 `DataResponse`。
- 只返回配置是否满足、阻塞原因、负责方和修复动作，不得暴露密钥、连接串、商户 token、Bridge API key 或平台最终收款地址。
- 管理后台系统设置页必须展示“上线 Readiness”面板，并在管理员创建、删除、恢复或手动刷新后重新拉取该接口。
- 部署验收时还必须确认 MongoDB、Nginx、PM2/Node 管理器等基础环境通过宝塔 API 安装、启用或登记；Readiness 可展示应用状态，但不得替代宝塔托管环境检查。

## 19. 禁止能力清单

首版明确不提供：

- 物理删除。
- 支付退款。
- 点数退款。
- 代理提现。
- 用户端自助注销账号。
- XLSX 导出。
- 自动轮询后台状态。
- 普通用户访问后台。
- 非阿里云 OSS 存储。
