# seeFactory Backend

## 2026-06-17 更新摘要

- Provider 新增 test/sync-models，并支持将上游模型映射为五类基础 AI 节点能力。
- Workflow/Playground runtime 支持本地模型与 `QuantumNous/new-api` compatible provider 自动分流。
- 钱包新增冻结、确认、释放链路，覆盖 workflow 运行、操练场运行、付费 workflow 购买和提现。
- 创意工坊新增付费购买、15% 平台抽佣、创作者入账、评分、收藏、评论、举报与排序。
- 用户资金能力新增优惠券、邀请奖励、提现订单；Admin 可审核提现和举报。
- Workflow 发布新增不可变版本快照、节点级运行明细、单文件导入/导出审计与微信/支付宝原渠道退款记录。

seeFactory Backend 是平台统一 API 服务，基于 Express + MySQL 实现。它为官网、用户 Dashboard、Admin 后台、Taro H5/小程序提供用户体系、钱包账单、模型调度、workflow、创意工坊、任务记录、资产库和后台管理能力。

## 功能范围

- 用户注册、登录、JWT 鉴权、资料维护和密码更新。
- 管理员 bootstrap 与后台权限控制。
- 钱包余额、充值订单、余额流水和模型扣费。
- Provider 体系：以 QuantumNous/new-api 兼容接口为基准维护上游 Provider、原始模型清单和平台模型映射。
- 模型能力管理、模型测试调用、操练场调度和价格估算。
- 组件定义初始化与 workflow graph 校验，基础节点覆盖文生文、图生文、文生图、文生视频、图生视频。
- Workflow 草稿保存、校验、运行、测试运行、发布、版本快照、单文件导出和单文件导入。
- 操练场：服务端保存 session/message/run，支持对话、生图、生视频、多模态、图生视频和真实账单流水。
- 创意工坊公开样例浏览、排序、费用预估、运行、克隆、评分、收藏、评论和举报。
- 任务记录、任务节点明细、任务事件、任务取消和输出资产关联。
- 资产库与外部 URL 资产登记。
- Admin 总览、用户管理、Provider 管理、模型管理、操练场审计、订单确认、系统设置和资源列表分页。

## 技术栈

- Node.js 20
- Express 4
- MySQL 8
- mysql2
- zod
- bcryptjs
- jsonwebtoken
- nanoid
- sharp
- adm-zip

## 目录结构

```text
.
├── src/
│   └── server.js
├── package.json
├── .gitignore
└── README.md
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `18080` | API 监听端口。平台部署通常映射为外部 `18280`。 |
| `JWT_SECRET` | `dev-only-change-me` | JWT 签名密钥，生产环境必须覆盖。 |
| `PROVIDER_KEY_SECRET` | `JWT_SECRET` | Provider API Key AES-GCM 加密密钥。生产环境应单独设置且保持稳定。 |
| `STORAGE_ROOT` | `../storage` | 资产、导出文件等本地存储根目录。 |
| `MYSQL_HOST` | `127.0.0.1` | MySQL 主机。 |
| `MYSQL_PORT` | `3306` | MySQL 端口。 |
| `MYSQL_DATABASE` | `seefactory` | 数据库名称。 |
| `MYSQL_USER` | `seefactory` | 数据库用户名。 |
| `MYSQL_PASSWORD` | `seeFactoryPass!` | 数据库密码，生产环境必须覆盖。 |
| `BOOTSTRAP_ADMIN_EMAIL` | 空 | 启动时自动创建或更新管理员账号。 |
| `BOOTSTRAP_ADMIN_PASSWORD` | 空 | 管理员初始密码。 |
| `BOOTSTRAP_ADMIN_NAME` | `seeFactory Admin` | 管理员显示名。 |

## 安装

```bash
npm install
```

如果在 seeFactory 多端 workspace 根目录安装，也可以使用：

```bash
npm install --workspace @seefactory/api
```

## 本地启动

```bash
npm run dev
```

或：

```bash
npm start
```

默认监听：

```text
http://localhost:18080
```

平台部署时通常暴露为：

```text
http://<server-ip>:18280
```

## 数据库初始化

服务启动时会自动确保核心表结构存在，并初始化必要的模型能力、组件定义和系统配置。首次运行前需要先创建 MySQL 数据库和账号。

示例：

```sql
CREATE DATABASE seefactory CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'seefactory'@'%' IDENTIFIED BY 'seeFactoryPass!';
GRANT ALL PRIVILEGES ON seefactory.* TO 'seefactory'@'%';
FLUSH PRIVILEGES;
```

生产环境请替换默认密码。

## 管理员初始化

设置以下变量后启动服务，会自动创建或更新管理员：

```bash
BOOTSTRAP_ADMIN_EMAIL=admin@seefactory.local
BOOTSTRAP_ADMIN_PASSWORD=change-this-password
BOOTSTRAP_ADMIN_NAME="seeFactory Admin"
```

管理员角色为：

```text
admin
```

## 健康检查

```bash
curl http://localhost:18080/health
```

正常响应：

```json
{
  "ok": true,
  "service": "seeFactory-api",
  "fakeDataAllowed": false,
  "runtime": "local-real-runtime"
}
```

## API 分组

### 认证与用户

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/users/me`
- `PATCH /api/users/me`
- `PATCH /api/users/me/password`
- `GET /api/users/me/summary`
- `PATCH /api/users/me/preferences`

### 钱包与账单

- `GET /api/wallet/balance`
- `GET /api/wallet/ledgers`
- `GET /api/payments/recharge-orders`
- `POST /api/payments/recharge-orders`
- `POST /api/admin/payments/:id/confirm`
- `POST /api/admin/payments/:id/refund`

充值订单创建支持 `channel=wechat|alipay|manual`，默认微信支付；支持任意正金额，最小记账单位 1 分；可通过 `purpose/ref_type/ref_id` 标记余额充值、workflow 运行、操练场或模型测试的单次支付来源；余额只在真实支付回调或 Admin 确认后入账，微信/支付宝已支付订单可记录原渠道退款。

### 模型与组件

- `GET /api/admin/providers`
- `POST /api/admin/providers`
- `PATCH /api/admin/providers/:id`
- `GET /api/admin/provider-models`
- `PATCH /api/admin/provider-models/:id`
- `GET /api/models/capabilities`
- `POST /api/models/test`
- `GET /api/components`
- `POST /api/admin/components`
- `PATCH /api/admin/components/:id`
- `POST /api/billing/estimate`

### 操练场

- `GET /api/playground/sessions`
- `POST /api/playground/sessions`
- `PATCH /api/playground/sessions/:id`
- `DELETE /api/playground/sessions/:id`
- `GET /api/playground/sessions/:id/messages`
- `POST /api/playground/sessions/:id/messages`
- `POST /api/playground/sessions/:id/run`
- `POST /api/playground/sessions/:id/stop`
- `POST /api/playground/sessions/:id/rerun-message`
- `GET /api/playground/runs/:id`
- `GET /api/admin/playground/stats`

### Workflow

- `GET /api/workflows`
- `POST /api/workflows`
- `GET /api/workflows/:id`
- `PUT /api/workflows/:id/draft`
- `POST /api/workflows/:id/validate`
- `POST /api/workflows/:id/run`
- `POST /api/workflows/:id/test-run`
- `POST /api/workflows/:id/publish`
- `POST /api/workflows/:id/estimate`
- `GET /api/workflows/:id/export`
- `POST /api/workflows/:id/export`
- `POST /api/workflows/import`

### 创意工坊

- `GET /api/workshop/items`
- `GET /api/workshop/items/:id`
- `GET /api/workshop/items/:id/comments`
- `POST /api/workshop/items/:id/comments`
- `POST /api/workshop/items/:id/rating`
- `POST /api/workshop/items/:id/favorite`
- `DELETE /api/workshop/items/:id/favorite`
- `POST /api/workshop/items/:id/report`
- `GET /api/workshop/items/:id/estimate`
- `POST /api/workshop/items/:id/run`
- `POST /api/workshop/items/:id/clone`

### 任务与资产

- `GET /api/tasks`
- `GET /api/tasks/:id`
- `GET /api/tasks/:id/events`
- `GET /api/tasks/:id/nodes`
- `POST /api/tasks/:id/cancel`
- `GET /api/assets`
- `POST /api/assets/upload`

### Admin

- `GET /api/admin/overview`
- `GET /api/admin/users`
- `POST /api/admin/users`
- `PATCH /api/admin/users/:id`
- `POST /api/admin/users/:id/balance`
- `POST /api/admin/providers`
- `PATCH /api/admin/providers/:id`
- `PATCH /api/admin/provider-models/:id`
- `PATCH /api/admin/models/:id`
- `POST /api/admin/components`
- `PATCH /api/admin/components/:id`
- `PATCH /api/admin/settings/:key`
- `GET /api/admin/<resource>`

## Workflow graph 要求

Workflow graph 必须包含：

- `schemaVersion`
- `kind`
- `nodes`
- `edges`
- `runtime`

节点必须包含合法 `type`，并且 `type` 必须存在于组件定义中。新建 workflow 推荐使用以下基础节点：

| 节点 | 能力 |
| --- | --- |
| `input.text` | 文本输入 |
| `input.asset` | 图片/视频资产输入 |
| `text.dialogue` | 文生文 |
| `vision.describe` | 图生文/多模态理解 |
| `image.poster.render` | 文生图 |
| `video.storyboard.generate` | 文生视频 |
| `video.image.animate` | 图生视频 |
| `asset.output` | 资产输出 |

`image.resize` 等非 AI 处理节点不再被 workflow 校验放行。历史 workflow 如包含此类节点，需要导入后改造为五类 AI 能力节点加输入/输出节点。每个节点仍建议保留：

- `type`
- `componentKey`
- `component`
- `label`
- `config`

## 部署建议

- 使用 Node.js 20 运行。
- 使用 MySQL 8。
- 生产环境必须设置 `JWT_SECRET` 和真实 MySQL 密码。
- 推荐使用容器或进程管理器守护服务。
- 不建议直接使用 80/443 作为 API 服务端口；平台约定外部端口为 `18280`。

## 验证

```bash
node --check src/server.js
```

完整接口 smoke 需要先启动 MySQL 和 API：

```bash
cd ..
docker compose up -d mysql api
npm run test:server
```

本地未启动 Docker daemon 或 18280 API 时，`test:server` 会因连接失败退出。

## 常见问题

### 登录后提示未授权

确认请求头包含：

```text
Authorization: Bearer <token>
```

### Admin 无法进入

确认当前用户角色为：

```text
admin
```

如果没有管理员账号，请使用 bootstrap 环境变量创建。

### Workflow 保存失败

检查 graph 节点是否包含合法 `type`，并确认 `/api/components` 返回的组件定义中存在该类型。

## 远端仓库

```text
git@github.com:seeFactory/backend.git
```
