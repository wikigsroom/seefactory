# seeFactory Admin

seeFactory 管理后台，用于平台运营人员管理用户、模型、订单、系统设置和平台资源。功能逻辑参考 new-api 的后台管理思路：列表分页、筛选、详情操作、状态变更和资源配置集中在一个后台面板内完成。

## 功能范围

- 管理员登录和权限校验。
- 总览面板：用户、余额、工作流、任务、订单和平台资源摘要。
- 用户管理：分页、搜索、角色/状态筛选、新增用户、编辑用户、余额调整。
- 模型管理：模型能力列表、启停、价格和配置维护。
- 支付订单：充值订单查看和确认入账。
- 系统设置：平台配置项查看和更新。
- 资源列表：工作流、创意工坊、任务、资产、钱包流水等后台资源分页查看。

## 技术栈

- React 18
- Vite 5
- lucide-react

## 目录结构

```text
.
├── public/
│   └── brand/
├── src/
│   ├── main.jsx
│   └── styles.css
├── index.html
├── package.json
└── vite.config.js
```

## 环境要求

- Node.js 20 或更高版本。
- seeFactory Backend 已启动。
- 当前账号角色必须为 `admin` 或 `super_admin`。

## 安装

```bash
npm install
```

## 本地开发

```bash
npm run dev
```

默认开发地址：

```text
http://localhost:18184
```

Admin 会按当前访问域名推导 API 地址：

```text
http://<当前页面 hostname>:18280
```

例如访问 `http://192.168.31.26:18284` 时，前端会请求 `http://192.168.31.26:18280`。

## 构建

```bash
npm run build
```

构建产物输出到：

```text
dist/
```

本地预览：

```bash
npm run preview
```

## 管理员账号

Admin 不负责创建首个管理员。请在 Backend 启动时设置：

```bash
BOOTSTRAP_ADMIN_EMAIL=admin@seefactory.local
BOOTSTRAP_ADMIN_PASSWORD=change-this-password
BOOTSTRAP_ADMIN_NAME="seeFactory Admin"
```

随后使用该账号登录 Admin 面板。

## 后端依赖

Admin 依赖 Backend 的以下接口：

- `POST /api/auth/login`
- `GET /api/users/me`
- `GET /api/admin/overview`
- `GET /api/admin/users`
- `POST /api/admin/users`
- `PATCH /api/admin/users/:id`
- `POST /api/admin/users/:id/balance`
- `POST /api/admin/payments/:id/confirm`
- `PATCH /api/admin/models/:id`
- `PATCH /api/admin/settings/:key`
- `GET /api/admin/<resource>`

## 权限模型

允许进入 Admin 的角色：

```text
admin
super_admin
```

普通创作者账号会被拒绝访问后台资源。

## 部署建议

- 推荐通过 Nginx 或容器静态服务托管 `dist/`。
- 不建议直接使用 80/443 作为应用容器端口；平台默认外部端口为 `18284`。
- 需要确保 Admin 所在域名或 IP 可以访问 Backend 的 `18280` 端口。

## 常见问题

### 登录后提示无后台权限

确认用户角色为 `admin` 或 `super_admin`。可以通过 Backend bootstrap 创建超级管理员。

### 列表没有分页

Admin 列表请求会携带 `page` 和 `pageSize`。确认 Backend 对应 `/api/admin/<resource>` 接口返回分页结构：

```json
{
  "items": [],
  "page": 1,
  "pageSize": 10,
  "total": 0,
  "totalPages": 1
}
```

### API 请求地址错误

Admin 会根据当前页面 hostname 访问 `:18280`。如果使用反向代理或自定义域名，需要确保该地址可以访问 Backend。

## 代码提交

当前仓库远端：

```text
git@github.com:seeFactory/admin.git
```
