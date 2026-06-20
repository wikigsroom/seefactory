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
- 阿里云 OSS：上传素材、生成结果、导出文件统一走 OSS；生成结果会从 NewAPI URL/base64 下载或解码后重新入库 OSS。
- 支付体系：微信、支付宝、抖音、QQ、Telegram Stars、Crypto bridge；用户端按运行端筛选渠道。
- Admin API：用户、身份、工具、案例、作品、广场、点数、支付、NewAPI、协议、导出、审计、系统 readiness 等后台资源。
- 安全边界：敏感字段在列表/公开接口中隐藏，写操作记录审计日志，生产环境禁止 mock 支付和开发登录误用。

## 模型与 NewAPI 管理现状

当前代码已经具备“生成渠道 + 模型映射”管理：

- `GenerationProviderConfig` 保存 NewAPI 渠道配置。
- 每个渠道可配置 `baseUrl`、`apiKey`、`endpoint`、`model`、`modelMap`、`requestTemplate`、`responseUrlPath`、`timeoutMs`、`headers`、`maxAttempts`。
- Admin 提供 `newapi-providers` / `generation-provider-configs` 资源入口，并提供配置测试与模型测试接口。
- 生成任务会记录实际使用的 `providerKey`、`newApiModel`、`providerRequestId`、`providerAttempts`。

但它还不是参考仓库 `seeFactory/backend` 那种完整的“模型中心”：

- 当前没有独立的 `model_capabilities` / `provider_models_raw` 等模型资产表。
- 当前没有上游 `/v1/models` 同步、原始模型清单、批量映射、模型能力价格、模型能力上下线、模型能力与 workflow 节点绑定。
- 当前模型选择主要来自工具配置 `tools.options.models`，并通过 NewAPI 渠道的 `modelMap` 映射到真实上游模型。

如果后续要达到参考仓库级别，需要新增独立模型能力管理模块、上游模型同步、模型定价和能力测试体系。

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
