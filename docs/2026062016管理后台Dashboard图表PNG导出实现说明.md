# 2026062016 管理后台 Dashboard 图表 PNG 导出实现说明

## 1. 本次目标

补齐 `docs/管理后台API需求.md` 中的 `POST /api/v1/admin/dashboard/charts/export-png`，让 Dashboard 图表导出不只停留在前端本地 canvas 下载，而是具备后端 API、导出任务和 OSS 闭环。

## 2. 后端实现

- 新增 `backend/src/utils/pngChart.ts`，使用 Node 内置 `zlib` 和纯 TypeScript PNG 编码生成 `1200 x 720` 图表 PNG，不依赖服务端 Canvas 原生库。
- 新增 `POST /api/v1/admin/dashboard/charts/export-png`。
- 请求参数：
  - `chart`：`registrations`、`generations`、`payments`、`works`。
  - `days`：7 到 30。
- 接口创建 `export_tasks` 记录，`module=dashboard-charts`，`contentType=image/png`。
- 生产环境 OSS 已配置时，PNG 上传阿里云 OSS，返回公开文件地址。
- 开发环境 OSS 未配置时，返回 `/api/v1/admin/export-tasks/:id/download`，下载时按导出任务 filters 现场重新生成 PNG。

## 3. 下载兼容

`GET /api/v1/admin/export-tasks/:id/download` 已支持：

- CSV 导出任务：继续按原有资源查询重新生成 CSV。
- Dashboard PNG 导出任务：按 `chart/days` 重新生成 PNG，并设置 `content-type=image/png` 与 `.png` 文件名。

## 4. 文档同步

- `docs/api/openapi.yaml` 已新增 `/admin/dashboard/charts/export-png`。
- `docs/管理后台API需求.md` 已将请求体从旧的 `imageData` 上传口径调整为服务端生成口径。
