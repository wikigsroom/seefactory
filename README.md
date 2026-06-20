# seeFactory UserApp Admin

seeFactory 管理后台，使用 React + Vite + TypeScript + Tailwind CSS，并按 shadcn/ui 风格封装基础组件。后台面向运营和超级管理员，用于管理用户、工具、案例、生成任务、作品广场、支付、NewAPI 渠道、协议、导出任务、审计日志和系统 readiness。

## 目录

```text
admin/
├─ src/
│  ├─ components/       # 管理后台布局、表格、弹窗、反馈体系、UI 组件
│  ├─ data/             # 左侧导航与资源标题
│  ├─ lib/              # API client、鉴权状态、工具函数
│  └─ pages/            # Dashboard、资源页、支付收单、系统设置等页面
├─ public/              # Vite 静态资源入口
├─ index.html
└─ .env.example
```

## 核心能力

- 管理员账号密码登录，token 存储在 `localStorage`。
- 左侧 tab 导航 + 右侧常规 dashboard 布局，移动端适配为顶部触发的侧滑导航。
- 全量中文界面，固定 seeFactory 深色视觉风格，不提供主题切换。
- 通用资源页支持分页、搜索、筛选、排序、批量选择、批量导出、全量导出、批量软删除、批量恢复、详情查看和 JSON 复制。
- 表单支持文本、数字、布尔、数组、JSON、文本域字段；JSON 字段支持格式化和校验。
- 全局 loading、toast、错误提示和操作反馈体系。
- 用户管理支持编辑用户细节、人工调整点数。
- 作品广场支持发布状态、精选、隐藏、恢复、下载开关和 CSV 导出。
- 支付订单支持标记已付、关闭、标失败；支付渠道支持后台测试。
- NewAPI 渠道支持配置测试和模型连通性测试。
- 系统页展示 readiness、NewAPI、支付、OSS、协议、关键运行依赖状态。

## 模型与 NewAPI 管理现状

当前 Admin 已提供 NewAPI 渠道入口：

- 左侧导航：`NewAPI`
- 资源路径：`/newapi-providers`
- 支持字段：渠道 Key、名称、Provider、启用、轮换顺序、最大尝试、配置 JSON。
- 支持动作：测配置、测模型。

这属于“NewAPI 渠道与模型映射配置”，还不是参考仓库 `seeFactory/backend` 那种完整模型中心。当前后台尚未提供独立的模型能力列表、上游模型同步、原始模型批量映射、模型价格/延迟管理、模型上下线、workflow 节点绑定等完整模型管理体。

## 本地开发

```bash
pnpm install
pnpm dev
```

默认地址：

```text
http://127.0.0.1:10088
```

默认 API：

```text
http://127.0.0.1:10087/api/v1/admin
```

可通过 `.env` 覆盖：

```env
VITE_API_BASE=http://127.0.0.1:10087/api/v1/admin
```

## 常用命令

```bash
pnpm dev
pnpm build
pnpm preview
pnpm typecheck
pnpm verify
```

`pnpm verify` 会执行构建、Admin API 契约、环境变量模板、支付后台工作流和反馈体系检查。

## 部署说明

- 构建产物位于 `dist/`，默认不提交仓库。
- 部署为纯静态站点，Nginx/宝塔站点根目录指向构建产物。
- API 地址需要在构建前通过 `VITE_API_BASE` 指向线上 Admin API。
- 不提交 `.env`、日志、`node_modules`、构建产物。
