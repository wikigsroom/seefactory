# 20260622 Dashboard 工作流控制台实现说明

## 本轮实现范围

本轮围绕 `20260622用户dashboard需求文档.md` 中的 Workflow 控制台要求，补齐 PC Dashboard 的真实工作流草稿、发布链路、案例运行链路，并继续补齐点数钱包与 PC Crypto 充值入口。

已实现内容：

- Dashboard 工作流控制台从后端 `/components` 获取组件定义，不在前端硬编码业务组件。
- 用户可从组件库添加节点，形成首期线性 Workflow graph。
- 前端构建 `seeFactory.workflow.v1` graph，节点包含 `componentKey`、`toolKey`、`modelKey`、`promptTemplate`、`params` 和 `costPoints`。
- 节点 `toolKey` 依据组件类型、模型标识和后端 `/tools` 工具列表自动映射。
- 支持保存草稿到 `POST /workflows`。
- 已保存草稿支持更新到 `PUT /workflows/:id/draft`。
- 支持本地结构校验，包括空节点、不可执行节点、闭源售价等基础检查。
- 支持服务端结构校验到 `POST /workflows/:id/validate`，校验节点、连线、工具启用状态和组件可用性。
- 支持服务端估价到 `POST /workflows/:id/estimate`，返回总预估点数、点数区间和节点级消耗摘要。
- 支持 `POST /workflows/:id/run` 对自己的 Workflow 草稿做真实测试运行，测试运行会走点数冻结、生成任务、运行记录和节点状态链路。
- 支持 `GET /workflow-runs` 展示当前用户自己的 Workflow 运行记录。
- 支持 `GET /workflow-runs/:id` 查看单次运行详情和逐节点状态。
- 支持发布到 `POST /workflows/:id/publish-case`。
- 支持读取 `GET /workflows` 展示当前用户自己的 Workflow 草稿列表。
- 支持 `GET /workflows/:id/export` 导出当前用户自己的 Workflow 草稿为 `.seeflow`。
- 支持 `POST /workflows/import` 将 `.seeflow` JSON 导入为当前用户私有草稿。
- 支持 `GET /workflow-cases` 展示登录后的 Workflow 案例广场。
- 支持 `GET /workflow-cases/:id` 和 `GET /workflow-cases/:id/purchase-status` 同步案例详情、购买状态、禁用状态和剩余试运行次数。
- 支持 `POST /workflow-cases/:id/purchase` 购买闭源付费 Workflow 模板。
- 支持 `POST /workflow-cases/:id/trial-run` 对作者开放试运行的闭源案例发起购买前试运行。
- 支持 `POST /workflow-cases/:id/run` 对开源案例或已购买闭源案例发起正式运行。
- 支持 `POST /workflow-cases/:id/clone` 将开源案例克隆为当前用户私有草稿。
- 支持 `GET /workflow-cases/:id/export` 将开源案例导出为 `.seeflow`。
- 支持 `GET /workflow-purchases` 展示当前用户的已购 Workflow/模板库，并保留已购发布版本运行入口。
- Workflow 案例广场 UI 已补齐购买、试运行、正式运行、克隆、导出和闭源权益提示。
- Workflow 案例广场和已购模板库均已按后端 `runForm.fields` 渲染动态运行表单，支持提示词、比例、分辨率、视频精度、数字项、开关项和普通输入。
- Workflow 运行表单已支持素材上传字段，字段类型包含 `upload`、`multiUpload`、`asset`、`file`、`image`、`video`、`audio` 等；上传流程复用后端 `/assets/upload-token` 和 `/assets`，直传 OSS 后登记资产。
- Workflow 素材字段提交时会按字段配置生成 `inputAssetIds` 或 `inputAssets[slotKey]`，与后端 Workflow 执行器和现有生成链路对齐。
- 上传中的素材会禁用正式运行和试运行按钮，避免半上传状态进入调度。
- Workflow 运行提交会按后端契约发送 `input` 与 `params`，不再以空参数或固定 prompt 文本框调度复杂模板。
- Workflow 运行详情已展示节点输出预览，支持图片和视频结果预览。
- Workflow 运行节点已接入 `GET /works/:id` 打开作品结果，以及 `GET /works/:id/download-url` 生成下载链接。
- 中间结果和最终结果都会在节点卡片中标识，并显示对应 `workId`、生成任务 ID、结果数量和点数消耗。
- Workflow 编辑器已支持节点拖拽重排、上移、下移和移除。
- Workflow 编辑器已支持节点配置面板，可配置绑定工具、模型 Key、节点预估点数、Prompt 模板和运行者可修改字段。
- 节点配置中的暴露字段会进入 graph 的 `config.exposedFields`，并驱动发布版本 `runForm.fields`，避免前端硬编码运行表单。
- 导入 `.seeflow` 或打开历史草稿时，会从 graph 还原节点配置、Prompt 模板、tool/model 绑定和暴露字段。
- 案例列表加载后会自动同步当前/首个案例的详情与购买状态，避免首屏只展示静态卡片。
- 发布 payload 包含 `licenseMode`、`pricePoints`、`trialEnabled`、`trialLimitPerUser`、`runForm` 和 `publishAgreementAccepted=true`。
- `open_free` 与 `closed_paid` 发布模式在 UI 中可切换。
- 闭源付费模式可配置模板售价点数、试运行次数和是否开放试运行。
- 运行表单由所选组件能力生成，包含提示词、比例、图像分辨率、视频精度等字段。
- 钱包页已从占位状态改为真实读取 `/credits/balance`、`/credits/recharge-settings`、`/wallet/recharge-options` 和 `/credits/transactions`。
- 钱包页已支持 PC H5 自填人民币充值金额，按后端固定 `pointRate` 展示预计到账点数。
- 钱包页创建订单时先调用 `POST /credits/recharge-orders` 创建主支付订单，再调用 `POST /payments/crypto-orders` 创建 Crypto bridge 支付订单。
- 钱包页支持选择支付链和支付代币，路线来自后端 `CRYPTO_RECHARGE_OPTIONS`，不在前端固定 TRON/USDT。
- 钱包页支持展示 Crypto 支付地址、支付金额、订单状态、过期时间和点数流水。
- 钱包页支持 `GET /payments/crypto-orders/:id` 同步订单状态，到账后刷新点数余额和流水。
- 固定点数汇率已统一为 `1 CNY = 1 点`、`1 USD/USDT/USDC = 7 点`、`2 Stars = 1 点`，Admin 展示、后端入账计算和生成直付反算均按该规则处理。
- 普通创作工具页已从入口卡片升级为真实 PC 创作台，支持工具选择、模式切换、动态参数表单、素材上传、生成提交、任务轮询、结果预览、下载和发布/取消发布广场。
- 普通创作工具页复用后端 `/tools` 返回的 `fields`、`modes`、`assetSlots` 和 `options`，不在 Dashboard 写死工具、模型、比例、分辨率或风格枚举。
- 后端 `/tools` 公开 payload 已补齐有效生成选项：当工具字段需要风格、比例、分辨率、时长或模型时，由后端按生成服务规则返回可选项，避免前端补业务兜底。
- 普通工具提交使用 `POST /generation-tasks`，任务状态使用 `GET /generation-tasks/:id` 轮询。
- 生成结果进入现有作品体系；Dashboard 通过 `/works` 展示最近作品，通过 `/works/:id/download-url` 获取下载链接，通过 `/works/:id/publish-gallery` 与 `/works/:id/unpublish-gallery` 控制公开状态。
- 普通创作工具的素材上传复用 `/assets/upload-token` 和 `/assets`，按工具 `assetSlots` 提交 `inputAssets[slotKey]`，无槽位的旧工具使用 `inputAssetIds`。
- 已新增独立“我的作品”入口，对应需求文档 `/dashboard/works`。
- 我的作品库支持按状态和工具筛选，展示私有作品、普通生成结果、Workflow 最终结果、Workflow 中间结果和试运行锁定作品。
- 作品详情支持结果预览、提示词查看、参数查看、下载、发布/取消发布广场、生成分享链接、再次生成和删除。
- 试运行锁定作品会在详情中展示锁定原因，并禁用下载、分享和发布动作。
- 失败作品支持一键清理，成功作品支持再次生成，复用现有 `/generation-tasks` 主链路。
- 已新增 Dashboard 公开作品广场，对应需求文档公开态 `/showcase` 和登录态“公开广场”入口。
- 公开首页已读取 `GET /app/config`，使用后端配置的 `brand.name`、`brand.logoUrl`、`home.videoUrl`、`home.posterUrl`、`home.overlayOpacity` 和 `home.mainCardOpacity` 渲染品牌、Logo、首页视频背景、海报、遮罩透明度和主卡片透明度。
- 当后端 `brand.logoUrl=docs/logo.png` 时，Dashboard 会自动映射到静态资源 `/logo.png`，保证继续使用项目内的官方 Logo 文件。
- 公开首页会读取 `GET /gallery/works?pageSize=12` 展示首屏公开作品，不使用本地假数据。
- 公开广场支持按工具筛选、只看精选、刷新、瀑布流浏览和右侧公开详情。
- 公开作品详情通过 `GET /gallery/works/:id` 同步浏览量、脱敏作者、提示词、参数快照和下载权限。
- 公开作品下载通过 `GET /works/:id/download-url` 获取链接，若后端返回 `downloadEnabled=false`，前端禁用下载。
- 公开作品支持复制完整提示词；登录用户可从公开作品发起同款创作，未登录用户点击同款创作会先进入登录弹窗。
- 同款创作继续调用 `POST /generation-tasks`，带入公开作品的 `toolKey`、`modeKey`、`prompt`、`params` 和 `inputAssets`，不在前端重新拼业务参数。
- 账户设置页已从占位升级为真实账户面板，读取 `GET /auth/me` 和 `GET /credits/balance`。
- 账户设置页展示头像、昵称、用户 ID、主身份 ID、注册时间、更新时间、账户状态、角色、可用点数和冻结点数。
- 账户设置页支持复制用户 ID、刷新账户信息，并展示 Google、X、Telegram Login Widget 三种 PC H5 登录方式说明。
- 账户设置页明确用户端不开放解绑身份，身份调整由 Admin 审计操作；协议入口首期为中文展示项，后续可由 Admin 配置链接。
- 已新增公开分享作品页，Dashboard 生成的 `/share/:ticket` 链接可以在 PC 站直接打开。
- 分享页通过 `GET /works/share/:ticket` 读取公开分享作品，展示预览、脱敏作者、提示词、参数快照和元信息。
- 分享页下载通过 `GET /works/:id/download-url?shareTicket=:ticket` 进行权限校验，支持非广场公开但持有分享票据的下载场景。
- 分享页支持复制提示词；登录用户可同款创作，未登录用户会先进入登录弹窗。
- 已新增公开态与登录态共用的帮助中心，公开首页顶部导航新增“帮助”，登录态侧边栏新增“帮助中心”。
- 帮助中心读取 `GET /customer-service`，展示微信客服、Telegram、邮箱、客服二维码和客服说明。
- 帮助中心读取 `GET /faqs`，按后端 AppConfig 的 `faq.items` 展示可配置常见问题，支持按分类折叠浏览。
- 帮助中心支持复制微信、打开 Telegram、发送邮件；所有客服内容均以后端 AppConfig/Admin 配置为准。
- 已新增协议阅读组件，帮助中心和账户设置页均可打开协议正文。
- 协议入口读取 `GET /agreements/:type`，支持用户协议、隐私政策、创作者协议和代理说明。
- 协议正文由 Admin 发布，Dashboard 展示已发布版本的标题、版本、发布时间、Markdown 正文和外部协议链接。
- 公开价格说明已读取 `GET /credits/recharge-settings`，展示后端配置的点数汇率、最低/最高充值金额、自填金额开关和本次生成直付开关；公开态不再只在前端写死价格口径。
- 移动宽度下 Workflow 表单改为单列，操作按钮垂直排列，避免挤压。

## 当前接口依赖

Dashboard 当前依赖：

- `GET /api/v1/app/config`
- `GET /api/v1/tools`
- `GET /api/v1/components?pageSize=100&clientRuntime=h5-google`
- `GET /api/v1/workflows`
- `POST /api/v1/workflows`
- `PUT /api/v1/workflows/:id/draft`
- `POST /api/v1/workflows/:id/validate`
- `POST /api/v1/workflows/:id/estimate`
- `POST /api/v1/workflows/:id/run`
- `POST /api/v1/workflows/:id/publish-case`
- `GET /api/v1/workflows/:id/export`
- `POST /api/v1/workflows/import`
- `GET /api/v1/workflow-runs`
- `GET /api/v1/workflow-runs/:id`
- `GET /api/v1/workflow-cases`
- `GET /api/v1/workflow-cases/:id`
- `GET /api/v1/workflow-cases/:id/purchase-status`
- `POST /api/v1/workflow-cases/:id/purchase`
- `POST /api/v1/workflow-cases/:id/trial-run`
- `POST /api/v1/workflow-cases/:id/run`
- `POST /api/v1/workflow-cases/:id/clone`
- `GET /api/v1/workflow-cases/:id/export`
- `GET /api/v1/workflow-purchases`
- `GET /api/v1/works/:id`
- `GET /api/v1/works/:id/download-url`
- `GET /api/v1/works`
- `POST /api/v1/works/:id/publish-gallery`
- `POST /api/v1/works/:id/unpublish-gallery`
- `POST /api/v1/works/:id/share-ticket`
- `DELETE /api/v1/works/:id`
- `POST /api/v1/works/clear-failed`
- `GET /api/v1/gallery/works`
- `GET /api/v1/gallery/works/:id`
- `GET /api/v1/works/share/:ticket`
- `GET /api/v1/customer-service`
- `GET /api/v1/faqs`
- `GET /api/v1/agreements/:type`
- `POST /api/v1/generation-tasks`
- `GET /api/v1/generation-tasks/:id`
- `POST /api/v1/generation-tasks/:id/cancel`
- `GET /api/v1/credits/balance`
- `GET /api/v1/auth/me`
- `GET /api/v1/credits/recharge-settings`
- `GET /api/v1/credits/transactions`
- `GET /api/v1/wallet/recharge-options`
- `POST /api/v1/credits/recharge-orders`
- `GET /api/v1/payments/orders/:id`
- `POST /api/v1/payments/crypto-orders`
- `GET /api/v1/payments/crypto-orders/:id`

仍建议后续补强：

- Workflow 专业画布后续可继续补充自由 DAG 连线、节点坐标拖拽和条件分支；当前首期仍保持线性链路和顺序拖拽。
- 素材上传已支持直传和资产登记；后续仍可继续补充素材库复选、历史素材复用和上传进度百分比展示。
- 普通生成主路径、独立作品库和公开作品广场均已支持预览、下载权限处理、提示词查看、参数查看和同款/再次生成；后续仍可继续补充收藏、批量操作和更复杂的作品标签管理。
- 钱包页当前以支付订单状态同步为主；后续可增加二维码、复制金额、链上确认数和订单历史分页。

## 验证结果

本地已执行：

```bash
pnpm.cmd --dir dashboard verify
```

验证通过内容：

- TypeScript 无类型错误。
- Vite 生产构建成功。
- Dashboard 生产 API 地址为 `https://api.seefactory.xyz/api/v1`。
- 生产产物不包含 `localhost`、`127.0.0.1` 或源站 IP API 地址。
- 契约脚本已覆盖 Workflow graph 构建、草稿保存、草稿更新、草稿列表、服务端校验、服务端估价、草稿测试运行、运行记录详情、节点明细、`.seeflow` 导入导出、案例发布、发布协议确认和 prompt 模板字段。
- 契约脚本已覆盖 Workflow 编辑器节点拖拽重排、节点配置面板、节点配置恢复和暴露字段写入。
- 契约脚本已覆盖 Workflow 案例广场的详情、购买状态、购买、试运行、正式运行、克隆、导出和已购模板库入口。
- 契约脚本已覆盖 Workflow 案例广场和已购模板库使用后端 `runForm` 字段生成运行表单，并通过 `buildWorkflowRunPayload` 构造 `input`/`params`。
- 契约脚本已覆盖 Workflow 运行表单素材上传字段使用 `/assets/upload-token`、`/assets`，并提交 `inputAssetIds` 或 `inputAssets`。
- 契约脚本已覆盖 Workflow 运行详情节点输出预览、作品详情读取和作品下载链接。
- 契约脚本已覆盖 Workflow 案例广场的核心样式类，避免后续遗漏案例列表和运行表单样式。
- 契约脚本已覆盖钱包页读取点数余额、充值配置、支付路线、点数流水、创建点数充值主订单、创建 Crypto bridge 支付订单和同步支付状态。
- 契约脚本已覆盖普通创作工具生成链路，包括工具表单生成、比例联动分辨率、生成任务创建、任务轮询、取消任务、作品列表、下载链接和发布/取消发布广场。
- 契约脚本已覆盖独立作品库，包括列表筛选、详情查看、下载、分享链接、再次生成、删除、清理失败作品和发布/取消发布广场。
- 契约脚本已覆盖公开作品广场，包括 `/gallery/works` 列表、`/gallery/works/:id` 详情、公开下载链接、提示词复制、登录后同款创作和未登录同款创作登录拦截。
- 契约脚本已覆盖账户设置页，包括 `/auth/me`、点数余额读取、用户 ID 复制、登录方式说明、协议入口和用户端不开放解绑规则。
- 契约脚本已覆盖公开分享作品页，包括 `/works/share/:ticket`、带 `shareTicket` 的下载链接、提示词复制、同款创作和未登录登录拦截。
- 契约脚本已覆盖帮助中心，包括 `/customer-service`、`/faqs`、微信客服、Telegram、邮箱、二维码、复制、跳转动作和可配置 FAQ。
- 契约脚本已覆盖协议阅读组件，包括 `/agreements/:type`、四类协议按钮、Markdown 正文展示和外部协议链接。
- 后端全量 `pnpm.cmd --dir backend verify` 已通过，包含 TypeScript 构建、OpenAPI 路由一致性和运行时契约检查。
- Admin 全量 `pnpm.cmd --dir admin verify` 已通过，包含生产构建、Admin 契约、支付后台流程和生产 API 地址检查。

线上已部署到：

```text
https://seefactory.xyz/
```

当前线上静态资源：

```text
Dashboard: index-BbktM-eo.js
Dashboard: index-1-vL-b9W.css
Admin: index-EhgEBPIM.js
Admin: index-Dz05zkpJ.css
```

公网校验通过：

- 首页返回 `200`。
- Admin 首页返回 `200`。
- JS 包包含 `https://api.seefactory.xyz/api/v1`。
- JS 包包含 `/workflows`、`/workflow-runs`、`/validate`、`/estimate`、`/run`、`/export`、`/workflows/import`、`/publish-case`、`publishAgreementAccepted` 和 `{{prompt}}`。
- JS 包包含 `/workflow-cases`、`/purchase-status`、`/trial-run`、`/purchase`、`/clone`、`/export` 和 `/workflow-purchases`。
- JS 包包含 `/assets/upload-token`、`/assets`、`inputAssets` 和 `inputAssetIds`。
- JS 包包含 `/workflow-runs`、`/works/`、`/download-url` 和 `resultUrls`。
- JS 包包含 `promptTemplate` 和 `exposedFields`，说明节点配置已进入 graph 构建链路。
- JS 包包含 `/credits/balance`、`/credits/recharge-orders`、`/payments/crypto-orders` 和 `/credits/transactions`。
- JS 包包含 `/credits/recharge-settings`、`支持自填充值金额` 和 `本次生成直付暂不开放`，说明公开价格区已读取后端充值配置。
- JS 包包含 `/generation-tasks`、`/works`、`/download-url`、`/publish-gallery` 和 `/unpublish-gallery`。
- JS 包包含 `/share-ticket`、`/works/clear-failed`、`DELETE /works/:id` 对应删除 helper 和再次生成入口。
- JS 包包含 `/gallery/works`、`公开提示词`、`同款参数快照`、`同款创作` 和 `请先登录后再同款创作`。
- JS 包包含 `/auth/me`、`复制用户 ID`、`Google Identity Services`、`X OAuth2 PKCE`、`Telegram Login Widget` 和 `用户端不开放解绑`。
- JS 包包含 `/works/share/`、`shareTicket`、`分享作品不可访问` 和 `这是 seeFactory 用户分享的作品`。
- JS 包包含 `/customer-service`、`/faqs`、`帮助中心`、`FAQ`、`复制微信`、`打开 Telegram`、`发送邮件` 和 `客服渠道由 Admin 应用配置驱动`。
- JS 包包含 `/agreements/`、`协议正文由 Admin 发布`、`用户协议`、`隐私政策`、`创作者协议` 和 `代理说明`。
- Admin JS 包包含 `帮助中心 FAQ`、`faq.items`、`保存 FAQ`、`新增问答` 和 `Dashboard 帮助中心会读取 /faqs`。
- CSS 包包含 `case-run-form`、`asset-chip`、`node-output-preview`、`run-node-actions`、`node-config-panel`、`wallet-layout`、`transaction-row`、`create-studio`、`generation-preview`、`works-library`、`work-detail-panel`、`public-gallery`、`gallery-masonry`、`gallery-detail-panel`、`account-profile-card`、`identity-grid`、`share-work-layout`、`support-layout`、`support-card`、`faq-panel`、`faq-grid`、`faq-group`、`agreement-link-grid` 和 `agreement-viewer`。
- JS 包包含 `["works","我的作品","gallery"]` 导航入口。
- JS 包包含 `["showcase","公开广场","gallery"]` 导航入口。
- JS 包不包含 `localhost`、`127.0.0.1` 或 `43.165.167.179`。
- 公网 `/api/v1/credits/recharge-settings` 返回 `pointRate=1`、`minAmountCents=100`、`maxAmountCents=999900`、`allowCustomAmount=true`、`allowPayPerGeneration=true`。
- 公网 `/api/v1/credits/balance` 未登录返回 `401 AUTH_REQUIRED`，鉴权保护正常。
- 公网 `/api/v1/components?pageSize=1` 返回成功，组件总数为 `70`。
- 公网 `/api/v1/workflow-cases?pageSize=1` 返回成功。
- 公网 `/api/v1/workflow-runs?pageSize=1` 未登录返回 `401 AUTH_REQUIRED`，鉴权保护正常。
- 公网 `/api/v1/works` 未登录返回 `401 AUTH_REQUIRED`，作品库鉴权保护正常。
- 公网 `/api/v1/gallery/works?pageSize=1` 为公开接口，允许未登录浏览公开作品广场。
- 公网 `/api/v1/customer-service` 为公开接口，允许未登录读取客服配置。
- 公网 `/api/v1/faqs` 为公开接口，允许未登录读取 6 条由 AppConfig `faq.items` 驱动的常见问题。
- 公网 `/api/v1/agreements/user` 为公开接口；若 Admin 尚未发布对应协议，接口会返回“协议暂未发布”，Dashboard 会展示错误态而非空白页面。

## Git 状态说明

当前 `backend/`、`admin/`、`app/` 是独立 Git 仓库。

- `backend/` 已提交并推送到 GitHub：`58fb824 feat: expose effective tool generation options`。
- `backend/` 上一轮汇率修复提交：`ae86791 fix: align cny point conversion`。
- `backend/` 本轮 FAQ 提交并推送到 GitHub：`657886c feat: expose public faq config`。
- `admin/` 已提交并推送到 GitHub：`df4656d fix: show cny point conversion`。
- `admin/` 本轮 FAQ 面板提交并推送到 GitHub：`62f0d47 feat: add faq config panel`。
- `app/` 本轮未改动。
- `dashboard/` 本地目录尚不是 Git 仓库，FAQ 展示已通过 `.deploy/dashboard-remote` 克隆同步到 GitHub：`68cf4af feat: add configurable dashboard faq`。
- `dashboard/` 本轮公开价格配置驱动提交并推送到 GitHub：`1a55d08 feat: drive public pricing from recharge policy`。
- 当前根目录仍不是 Git 仓库，因此 `docs/` 变更已完成本地落盘，但无法从根目录直接提交推送；需要后续确定根文档仓库归属。
