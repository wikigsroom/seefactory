# 20260623 Dashboard 深链路由实现说明

## 背景

`20260622用户dashboard需求文档.md` 将 PC Dashboard 定义为独立 `dashboard/` React + Vite 项目，并把登录后工作台拆成作品库、Workflow、已购模板库、钱包、账户等明确页面。此前 Dashboard 已具备这些面板，但主要依赖前端内存状态切换，直接访问 `/dashboard/workflow-purchases` 等地址时无法稳定表达目标页面。

## 本次实现口径

- Dashboard 登录后工作台 Tab 必须具备 URL 语义。
- 侧边栏切换必须同步浏览器地址。
- 浏览器前进、后退必须同步 Dashboard 当前面板。
- 未登录访问受保护 Dashboard 路径时，先停留公开态并弹出登录弹窗。
- 登录完成后必须回到用户原本访问的 Dashboard 目标面板。
- 分享作品 `/share/:ticket` 优先于 Dashboard 路由，仍保持公开访问和登录后同款创作能力。

## 路由映射

| 页面 | 路径 |
|---|---|
| 工作台概览 | `/dashboard` |
| 创作工具 | `/dashboard/create` |
| 我的作品 | `/dashboard/works` |
| 公开广场 | `/dashboard/showcase` |
| Workflow 控制台 | `/dashboard/workflow` |
| Workflow 案例广场 | `/dashboard/workflow-cases` |
| 已购模板库 | `/dashboard/workflow-purchases` |
| 创作者收益 | `/dashboard/workflow-income` |
| Workflow 运行记录 | `/dashboard/workflow-runs` |
| 钱包 | `/dashboard/wallet` |
| 帮助中心 | `/dashboard/help` |
| 账户设置 | `/dashboard/account` |

## 防回归校验

- `dashboard/scripts/verify-dashboard-contract.mjs` 检查 Dashboard 路由映射、登录回跳、`popstate` 同步和侧边栏 URL 导航。
- `backend/scripts/verifyDeployedSites.ts` 检查生产环境能直接访问 `/dashboard/workflow-purchases`、`/dashboard/wallet`、`/dashboard/workflow-runs`，并且生产 bundle 保留对应路由标记。
- 宝塔 Nginx 已通过 `seefactory-dashboard-spa.conf` 保留 `try_files $uri $uri/ /index.html;`，保证 Dashboard 深链地址刷新后返回 SPA 入口。

## 验收标准

- 已登录用户直接打开 `/dashboard/workflow-purchases` 后进入已购模板库。
- 已登录用户点击侧边栏“钱包”后地址变为 `/dashboard/wallet`。
- 未登录用户打开 `/dashboard/workflow-runs` 时弹出登录弹窗，登录成功后进入运行记录。
- 刷新 `/dashboard/workflow-purchases` 不回到公开首页。
- `/share/:ticket` 仍按公开分享页处理，不被 Dashboard 路由吞掉。
