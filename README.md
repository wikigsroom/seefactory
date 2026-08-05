# seeFactory UserApp Backend

seeFactory 后端服务，面向 Taro H5/小程序、Telegram Mini App、Admin Dashboard 提供统一 API。当前技术栈为 TypeScript + Express + MongoDB，运行时通过 worker 处理生成任务、支付轮询、代理佣金结算等异步流程。

## 目录

```text
backend/
├─ src/                 # Express 服务、路由、模型、Provider、业务服务
├─ scripts/             # 初始化、导入、契约验证脚本
├─ dist/                # 构建产物，默认不提交
├─ docker-compose.yml   # 本地 MongoDB + API 开发编排
└─ .env.example         # 环境变量模板，不包含真实密钥
```

## 核心能力

- 多端用户登录：Telegram Mini App、微信小程序、支付宝小程序、抖音小程序、QQ 小程序、H5 Google、H5 X，并保留开发登录开关。
- 点数体系：点数规则、新用户福利、充值规则、生成消耗、失败回退均由 Admin 配置。
- 生成任务：创建任务时扣点，进入队列后由 worker 拉取，单用户最多 5 个排队/生成中任务，单次生成固定 1 个结果。
- NewAPI 接入：支持多个 NewAPI 渠道配置，按排序循环尝试，单任务最多 5 次，失败切换下一个可用渠道。
- 对象存储：凭据完整时使用阿里云 OSS signed PUT/POST；灾备模式使用带短期签名令牌的本地持久化存储，生成结果和导出文件继续复用同一 Provider 接口。
- 支付体系：微信、支付宝、抖音、QQ、Telegram Stars、Crypto bridge；用户端按运行端筛选渠道。
- Admin API：用户、身份、工具、案例、作品、广场、点数、支付、NewAPI、协议、导出、审计、系统 readiness 等后台资源。
- 安全边界：敏感字段在列表/公开接口中隐藏，写操作记录审计日志，生产环境禁止 mock 支付和开发登录误用。

## 模型、渠道与 NewAPI 管理现状

当前代码具备 Provider、上游模型清单、模型能力和用户公开渠道四层管理：

- `GenerationProviderConfig` 保存生成运行时渠道配置、请求模板、重试和模型映射。
- `Provider` 与 `ProviderModelRaw` 保存 Provider 配置及上游 `/v1/models` 同步结果。
- `ModelCapability` 保存内部模型键、上游模型、能力类型、输入/输出模态、价格、延迟和状态。
- 模型能力可配置公开名称、公开启用、质量标签和公开排序；用户端仅收到脱敏渠道信息。
- Admin 提供 Provider 测试、模型同步、原始模型批量映射、模型能力上下线和公开渠道配置。
- 生成任务记录实际 `providerKey`、`newApiModel`、`providerRequestId`、尝试次数、报价和价格版本。
- 工具仍通过 `tools.options.models` 或模式级 `allowedModels` 声明可用模型；后端拒绝跨工具提交渠道。

## 本地开发

```bash
pnpm install
pnpm dev
```

默认地址：

```text
http://127.0.0.1:10087/api/v1
```

也可以使用 Docker Compose 启动本地 MongoDB 与 API：

```bash
docker compose up
```

## 环境变量

复制模板：

```bash
cp .env.example .env
```

关键变量：

```env
NODE_ENV=development
PORT=10087
API_PREFIX=/api/v1
MONGODB_URI=mongodb://127.0.0.1:27017/seefactory

JWT_ACCESS_SECRET=replace-with-a-long-access-secret
JWT_REFRESH_SECRET=replace-with-a-long-refresh-secret

SUPER_ADMIN_ACCOUNT=admin@seefactory.ai
SUPER_ADMIN_PASSWORD=your-strong-password

NEWAPI_BASE_URL=https://your-newapi.example.com
NEWAPI_API_KEY=your-newapi-key

ALIYUN_OSS_REGION=oss-cn-hangzhou
ALIYUN_OSS_BUCKET=your-bucket
ALIYUN_OSS_ACCESS_KEY_ID=your-access-key-id
ALIYUN_OSS_ACCESS_KEY_SECRET=your-access-key-secret
PUBLIC_API_BASE_URL=https://api.example.com/api/v1
LOCAL_STORAGE_ROOT=/opt/seeFactoryMiniApp/storage

TELEGRAM_BOT_TOKEN=your-telegram-bot-token
```

生产环境必须提供非占位 JWT secret、OSS 凭据、NewAPI 凭据、支付渠道凭据以及对应平台登录凭据。真实密钥不要提交到仓库。

## 初始化超级管理员

配置 `.env` 中的：

```env
SUPER_ADMIN_ACCOUNT=admin@seefactory.ai
SUPER_ADMIN_PASSWORD=your-strong-password
SUPER_ADMIN_NICKNAME=超级管理员
```

执行：

```bash
pnpm backend:bootstrap-admin
pnpm smoke:public-upload-recovery
```

脚本具备幂等保护，已有 `super_admin` 时会拒绝覆盖。

## 常用命令

```bash
pnpm dev
pnpm build
pnpm start
pnpm verify
pnpm seed:preview
pnpm seed:import
pnpm backend:bootstrap-admin
```

`pnpm verify` 会执行构建和路由、OpenAPI、客户端契约、安全输出、支付对齐、运行时配置等验证脚本。

## 部署说明

- API 建议由宝塔或 Nginx 反向代理到后端监听端口。
- MongoDB、Node.js 等运行环境应通过宝塔面板接口安装和管理，方便后续维护。
- 静态前端、TMA、Admin 独立部署，均通过 `VITE_API_BASE` 或前端构建配置指向 API 域名。
- 生产环境不使用仓库内 `.env.example` 占位值，不提交 `.env`、日志、构建产物和 `node_modules`。

## Changelog

### 2026-08-06 - 本地对象存储灾备与公网上传闭环

- 当 OSS Bucket 或 AccessKey 不完整时，Storage Provider 自动启用本地灾备模式；`/assets/upload-token` 返回 `provider=local`、同源 signed POST 地址与 `x-upload-token`，令牌绑定对象 Key、类型、MIME、大小和 15 分钟有效期，并使用时间安全比较校验签名。
- 同一短期令牌同时放入请求头与 multipart 表单字段：新客户端使用请求头，尚未重新提审的旧小程序会原样提交策略表单，因此无需等待平台发版即可使用灾备上传；服务端在接受文件流前校验令牌，并在解析异常时清理临时文件。
- 新增 `/assets/local-upload` multipart 入口，按图片 20 MB、视频 500 MB、音频 100 MB 的既有类型限制落盘；临时文件仅允许位于 `.incoming`，最终文件只能写入规范化对象 Key，部署目录与持久化目录分离，代码更新不会清空素材。
- 本地文件通过 `/files/*` 公开回读，资产 URL 与对象 Key 仍执行同源、HTTPS 和当前用户前缀校验；服务端生成结果与导出写入继续通过 `putObjectToOss` 统一接口，在灾备模式下自动落本地存储。
- 新增 `verify:local-upload-recovery` 离线端到端回归和 `smoke:public-upload-recovery` 公网运维验收。线上验收创建临时用户与会话，上传并下载 68 字节 PNG 后物理删除文件和测试记录，全程不调用生成 Provider。
- 部署站点验收默认仍要求公开作品非空；服务器重置且旧作品无备份时，可显式使用 `pnpm verify:deployed-sites -- --allow-empty-gallery` 验证合法空态，其余公开目录与静态站点断言不放宽。
- OpenAPI 已补充本地上传端点与 `local` Provider 响应；完整 `pnpm verify` 通过。生产环境严格校验仍要求正式 OSS 凭据，当前灾备实例保持 `NODE_ENV=development` 且 `ALLOW_DEV_LOGIN=false`。

### 2026-08-05 - 宝塔后端与 Provider 灾后恢复

- 新增 `provider:bootstrap-env`，从 `NEWAPI_BASE_URL` 与 `NEWAPI_API_KEY/NEWAPI_KEYS` 幂等恢复唯一 `newapi` Provider，并软删除其他遗留 Provider；日志只输出地址与密钥是否已配置，不输出密钥内容。
- 新库恢复后依次执行基础种子、Provider 模型与价格同步、可调用渠道发布、生成工具同步和组件同步；上游模型列表验证成功且 `generationSubmitted=false`，当前目录为 49 个模型、28 个可选模型、21 个置灰模型、18 个生成工具和 28 个组件。
- 修正灾后新库会把 3 个旧示例工具重新加入首页推荐的问题：种子默认不再推荐旧工具，Provider 工具同步也会清除非当前 Provider 工具的推荐标记，首页稳定保持 6 个推荐模型。
- 宝塔恢复阶段使用 Node.js 22.23.2 编译并运行 `dist/src/server.js`，监听 `31087`；依赖安装使用 `pnpm install --frozen-lockfile --ignore-scripts`，避免为生产部署放开未审批的依赖安装脚本。

### 2026-07-25 - 小程序 OSS 直传域名与 MIME 修复

- `/assets/upload-token` 继续从 `X-Client-Runtime` 获取运行端；四类小程序的 signed POST 上传地址改为 OSS 公开 CNAME，避免返回未加入 `uploadFile` 合法域名的原始 Bucket 地址。
- 上传策略在客户端未提供 MIME 时按最终对象扩展名推断，并始终把相同 MIME 写入 Policy 条件、`Content-Type` 表单字段和响应；signed PUT 保持原端点和同一 MIME。
- OSS 运行状态新增小程序上传端点 Origin，端到端脚本默认模拟 `wechat-miniapp` 且省略 MIME，验证 CNAME、MIME 推断、签名 POST、资产记录和下载回读。
- 前后端允许格式补齐 GIF 与 M4V；真实验收只使用自动清理的 1×1 PNG，不调用生成 Provider。

### 2026-07-25 - Provider 多参考图数量策略修复

- 对照 `sidclouds/ALADDIN_AI_APP` 最新 `main@2e0a4dd` 的 `multiUpload`、素材槽位和追加上传逻辑，确认微信选图 API 与用户端均支持多图，原问题来自 Provider 工具同步把全部 `uploadMax/referenceUploadMax` 固定为 1。
- Provider 模式改为统一数量策略：图文生图可选 `0-6` 张参考图，图文生视频可选 `0-1` 张，严格图生视频必选 `1-1` 张，纯文生视频不接受参考图；同一策略同时生成素材槽位和服务端校验参数。
- NewAPI Chat、Gemini、原生图片和异步视频适配继续接收去重后的完整图片数组；旧作品只有扁平素材 ID 时会自动恢复到新模式的首个素材槽位。
- 新增 9/7/1/2 模式数量、`0-6` 多图槽位、纯文生视频禁用参考图和八个用户端追加上传行为回归。完整 Backend `pnpm verify` 通过，未提交真实生图或视频请求。
- Backend 提交 `06708e7` 已推送并部署，生产工具目录同步成功；两个 API 域名均回读为 18 个工具、19 个模式、9 个多图模式、43 个渠道、27 个可选渠道，价格及置灰状态未改变。

### 2026-07-22 - Provider 前缀模型端点路由与失败诊断

- 为清洗后的 49 个完整前缀模型名增加显式端点策略，目录同步仍使用 `/v1/models` 验证模型存在，但不再让通用的 `supported_endpoint_types=openai` 覆盖精确路由。
- `sub2api.gpt-image-2` 固定使用 `/v1/images/generations`；`tuzi.gpt-image-2`、Nano Banana 与 Gemini Image 保持 `/v1/chat/completions` 媒体适配。当前汇总为 Chat 39、原生图片 10、原生视频 0。
- Provider 同步失败和异步轮询失败统一持久化 `providerRequestId`、`upstreamHttpStatus`、请求/响应载荷与详细错误；同步失败也会创建并关联失败的 `ProviderJob`。
- 端点目录、同步脚本、NewAPI 媒体适配和 ProviderJob 契约均增加离线回归；没有提交真实生图或生视频请求。
- 提交 `2ce1d18` 已推送并部署；生产目录回读为 49/49 可路由、Chat 39、原生图片 10、公开可用 28、`sidcloud` 可用 0，部署站点烟测通过。

### 2026-07-17 - 生成渠道、报价、复用与上传契约

- **N-002**：`ModelCapability` 增加公开渠道字段和价格版本；工具接口输出脱敏
  `channelOffers`；任务创建时服务端校验渠道是否属于当前工具/模式。
- **N-003**：新增 `GenerationQuote`、十分钟 TTL、稳定请求哈希和原子报价消费；
  任务、作品、支付订单记录 `quoteId/channelOfferId/pricingVersion`。
- **N-004**：新增作品复用上下文接口；跨用户复用素材保留
  `sourceAssetId/sourceWorkId`，并通过 partial unique index 幂等去重。
- **N-005**：统一校验多参考素材和槽位素材；素材创建支持 `width/height/duration`。
- **N-007**：OSS 策略同时支持 signed PUT 和 signed POST，并按运行端选择上传方式。
- **N-008**：公开作品/任务响应补齐媒体与输入素材字段，供客户端视频预览和复用。
- 新增生成核心契约验证，并扩展 OpenAPI、模型索引和运行时契约检查。
- 保持旧工具兼容：没有公开渠道的工具仍可使用原有模型参数。

上线注意：

- 若生产环境关闭 Mongoose `autoIndex`，需创建报价 TTL、渠道排序和素材来源索引。
- `assets(userId, sourceAssetId)` 必须是带 `sourceAssetId: {$type: "objectId"}`
  条件的 partial unique index，不能使用普通 sparse unique。
- 本次不包含品牌、功能删减、点数称呼或主题色修改。

验证：完整 `pnpm verify` 通过，覆盖构建、OpenAPI、鉴权、支付、资产安全、索引和工作流契约。
