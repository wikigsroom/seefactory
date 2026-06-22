# 2026061917 Dashboard 图表 PNG 导出说明

本文记录 seeFactory Admin Dashboard 趋势图表 PNG 导出的当前实现契约。

## 1. 背景

管理后台要求数据看板图表支持 PNG 导出。后端负责提供趋势数据，前端负责把当前图表渲染为 PNG。

## 2. 接口

Dashboard 继续使用：

```text
GET /api/v1/admin/dashboard/charts?days=7
```

返回中的 `exportPngSupported=true` 表示前端应展示 PNG 导出按钮。

## 3. 当前实现

Admin 趋势卡片已提供 `PNG` 按钮，覆盖：

- 用户新增
- 生成任务
- 支付金额
- 作品产出

点击按钮后，前端使用 Canvas 生成一张独立 PNG：

- 深色 seeFactory 风格背景。
- 标题。
- seeFactory Admin Dashboard 标识。
- 当前 7 天日期和趋势条。
- 数值标签。
- 导出时间。

## 4. 文件名

导出的文件名格式：

```text
seefactory-<chart-title>-YYYY-MM-DD.png
```

标题会做安全化处理，去除不可用于文件名的字符。

## 5. 边界

- 不新增后端图片生成接口。
- 不引入 `html2canvas` 等额外依赖。
- PNG 内容来自当前接口数据，不包含管理员敏感信息。
- 若后端返回 `exportPngSupported=false` 或数据尚未加载，按钮禁用。

## 6. 文件

- `admin/src/pages/DashboardPage.tsx`：Canvas PNG 生成逻辑和趋势卡导出按钮。
- `backend/src/routes/admin.routes.ts`：`/dashboard/charts` 返回 `exportPngSupported=true`。
