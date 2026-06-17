# seeFactory Admin

## 2026-06-17 更新摘要

- Provider 列表新增测试和同步模型动作。
- Provider 原始模型可映射为平台模型能力，支持五类基础节点类型、价格、延迟和 schema。
- 组件库支持新增和编辑组件定义，可把平台模型能力包装为无代码 workflow 组件。
- 新增提现审核、优惠券管理、工坊举报审核入口。
- 新增 wallet holds、workflow purchases、platform revenue、invite rewards、workshop comments/ratings/favorites/reports 等运营列表。
- 新增 workflow versions、workflow run nodes、workflow manifests、payment refunds 资源列表，并支持微信/支付宝已支付充值订单退款记录。

seeFactory Admin 是平台运营后台，用于管理用户、Provider、模型、组件、workflow、操练场、创意工坊、订单、账单、任务、资产、审核、系统设置和审计日志。它对标 new-api 的后台管理逻辑：所有列表均具备分页、搜索、筛选和资源操作入口，重要资源通过抽屉完成新增、编辑、状态调整和配置维护。

## 功能范围

- 管理员登录、Token 持久化和后台权限校验。
- 总览面板：用户、余额、workflow、任务、收入和资产摘要。
- 用户管理：搜索、分页、角色筛选、状态筛选、新增用户、编辑用户、余额调整。
- Provider 管理：新增 Provider，编辑 endpoint、权重、优先级、状态、settings JSON 和模型映射 JSON。
- Provider 原始模型：查看上游模型同步结果，调整 available/mapped/disabled 状态。
- 模型管理：模型能力列表、状态启停、价格、延迟和配置编辑。
- 组件管理：查看、新增和编辑 workflow 可用组件，维护绑定模型能力、输入输出 schema 和 UI schema。
- Workflow 管理：查看用户链条、状态、发布版本、导入导出 manifest 和节点级运行记录。
- 创意工坊：查看已发布 workflow 样例、开源状态、互动数据和举报处理状态。
- 充值订单：查看订单、分页筛选、确认入账；微信/支付宝已支付订单支持退款记录。
- 账单流水：查看用户余额变动和模型扣费记录。
- 操练场：查看用户会话、运行记录、模型、Provider、费用和失败原因。
- 任务与资产：查看调度任务、产物资产和错误信息。
- 审核、平台设置、审计日志：集中维护后台运营资源。

## 技术栈

- React 18
- Vite 5
- lucide-react
- 原生 CSS，新扁平风格，支持亮色/暗色主题

## 目录结构

```text
.
├── public/
│   └── brand/
│       └── logo-icon.png
├── src/
│   ├── main.jsx
│   └── styles.css
├── index.html
├── package.json
├── vite.config.js
└── README.md
```

## 环境要求

- Node.js 20 或更高版本。
- seeFactory Backend 已启动，并可通过 `http://<hostname>:18280` 访问。
- 当前登录账号角色必须为 `admin`。

## 安装

```bash
npm install
```

如果在 seeFactory 多端 workspace 根目录安装，也可以使用：

```bash
npm install --workspace @seefactory/admin
```

## 本地开发

```bash
npm run dev
```

默认开发地址：

```text
http://localhost:18184
```

Admin 会按当前访问页面的 hostname 推导 API 地址：

```text
http://<当前页面 hostname>:18280
```

例如访问 `http://192.168.31.26:18284` 时，前端会请求 `http://192.168.31.26:18280`。

## 构建与预览

```bash
npm run build
npm run preview
```

构建产物输出到：

```text
dist/
```

本轮验证命令：

```bash
npm run build
```

## 后端依赖

Admin 依赖 Backend 的以下接口能力：

- `POST /api/auth/login`
- `GET /api/users/me`
- `GET /api/admin/overview`
- `GET /api/admin/users`
- `POST /api/admin/users`
- `PATCH /api/admin/users/:id`
- `POST /api/admin/users/:id/balance`
- `GET /api/admin/providers`
- `POST /api/admin/providers`
- `PATCH /api/admin/providers/:id`
- `GET /api/admin/provider-models`
- `PATCH /api/admin/provider-models/:id`
- `GET /api/admin/playground-sessions`
- `GET /api/admin/playground-runs`
- `GET /api/admin/playground/stats`
- `PATCH /api/admin/models/:id`
- `PATCH /api/admin/settings/:key`
- `POST /api/admin/payments/:id/confirm`
- `POST /api/admin/payments/:id/refund`
- `GET /api/admin/workflow-versions`
- `GET /api/admin/workflow-run-nodes`
- `GET /api/admin/workflow-manifests`
- `GET /api/admin/payment-refunds`
- `GET /api/admin/<resource>`

后台列表接口需要返回统一分页结构：

```json
{
  "items": [],
  "page": 1,
  "pageSize": 20,
  "total": 0,
  "totalPages": 1
}
```

## 管理员初始化

Admin 不负责创建首个管理员。请在 Backend 启动时设置：

```bash
BOOTSTRAP_ADMIN_EMAIL=admin@seefactory.local
BOOTSTRAP_ADMIN_PASSWORD=change-this-password
BOOTSTRAP_ADMIN_NAME="seeFactory Admin"
```

允许进入 Admin 的角色：

```text
admin
```

## 设计规范

- 与官网、Dashboard、Mobile H5 保持同一套 seeFactory 色系。
- 默认亮色主题，支持暗色主题切换。
- 主要控件使用大圆角、胶囊按钮和更松弛的内容间距。
- 导航 icon 与文字采用固定栅格对齐，列表、分页、输入框保持统一基线。

## 部署建议

- 推荐通过容器或 Nginx 托管 `dist/`。
- 不建议直接暴露 80/443 给应用容器；平台约定外部端口为 `18284`。
- 确保 Admin 所在域名或 IP 可以访问 Backend 的 `18280` 端口。

## 常见问题

### 登录后提示无后台权限

确认当前用户角色为 `admin`。如果没有管理员账号，请使用 Backend bootstrap 环境变量创建。

### 列表无法分页

确认 Backend 对应 `/api/admin/<resource>` 接口返回 `items/page/pageSize/total/totalPages` 结构。

### API 请求地址错误

Admin 会根据当前页面 hostname 请求 `:18280`。如果使用反向代理或自定义域名，需要确保该地址可以访问 Backend。

## 远端仓库

```text
git@github.com:seeFactory/admin.git
```
