# seeFactory Mini App Workspace

本工作区统一管理 seeFactory 用户端多平台分支、后端、PC Dashboard、Admin 和 API 文档。
各目录保留独立 Git 仓库与发布周期，根仓库用于跨仓库文档、部署编排和一致性检查。

## 仓库目录

| 目录 | 远端仓库 | 职责 |
| --- | --- | --- |
| `app/`、`frontend/*` | `seeFactory/userapp.git` | Taro H5、TMA、微信、支付宝、抖音、QQ、Android Web |
| `backend/` | `seeFactory/userapp-backend.git` | API、MongoDB 模型、生成/支付服务、OSS |
| `dashboard/` | `seeFactory/dashboard.git` | PC 用户工作台与公开站点 |
| `admin/` | `seeFactory/userapp-admin.git` | 运营管理后台 |
| `docs/api/openapi.yaml` | 根工作区 | 跨端 OpenAPI 契约 |

## Changelog

### 2026-08-08 - 旧生产数据库与媒体完整恢复

- 从历史会话定位到仍在线的旧生产机，并确认旧 MongoDB `aladdin_ai`、生产环境文件、历史备份目录与 Cloudflare R2 数据仍然存在；重新生成完整 MongoDB 归档并完成 gzip、SHA-256 和 `mongorestore --dryRun` 校验，全程未调用生图或生视频接口。
- 将源库 51 个集合、669 条文档先恢复到隔离库 `seefactory_recovered_20260808_200051`。逐集合检查 `_id`、唯一索引和业务引用均无冲突后，只合并用户、身份、会话、余额快照/冻结、报价、生成任务、Provider 历史任务、资产、作品、审计和案例数据；当前 Provider、49 个模型、价格、渠道状态、22 个工具、6 个首页推荐和 28 个组件保持不变。
- 线上现有数据恢复为 26 个用户、23 个身份、36 个会话、54 条资产、37 个作品、37 个生成任务、23 个 Provider 历史任务和 91 条审计记录；13 个成功作品中 11 个已发布。历史任务全部为成功或失败终态，待处理生成任务和 Provider 任务均为 0，不会因恢复触发上游调用。
- 只读枚举旧 R2 Bucket 得到 121 个对象、172,088,266 字节：50 个对象由资产表直接引用，另有 2 个历史封面引用和 69 个未引用对象。121 个对象已完整镜像到 `/opt/seeFactoryMiniApp/storage`，业务 URL 统一改写为小程序白名单域名 `https://seefactory-api.sidcloud.cn/api/v1/files/...`，文件哈希与公网回读均通过。
- 恢复了旧 JWT 签名密钥，使已恢复会话具备原签名验证条件；旧生产 `.env` 仅以 600 权限保全，不重新启用旧 Provider、模型或支付配置。恢复前库、源库、恢复后库、媒体快照和旧机保全包均已保存到服务器 `/opt/seeFactoryMiniApp/recovery` 与本机受忽略目录 `.deploy/recovery`。
- 部署验收通过：两个 API 域名健康检查、49 个模型（28 可选、21 置灰）、22 个工具、6 个首页推荐、案例、11 个公开作品、作品详情/下载保护，以及 Admin、H5、TMA、Dashboard 静态资源与深链接均正常。详细过程与回滚点见 `docs/2026080501宝塔站点重置恢复说明.md`。

### 2026-08-06 - 小程序上传与服务器存储灾备恢复

- 在旧阿里云 OSS AccessKey 无法从服务器、仓库、部署归档或历史会话中找回的情况下，新增后端本地对象存储灾备链路：上传策略继续由登录态签发，短期 HMAC 上传令牌绑定用户对象 Key、素材类型、MIME、声明大小和过期时间，文件持久化到 `/opt/seeFactoryMiniApp/storage`，公开访问统一使用已加入小程序白名单的 `https://seefactory-api.sidcloud.cn/api/v1/files/...`。
- 新增受限 multipart 上传端点 `/api/v1/assets/local-upload`，保留 `/assets/upload-token -> 上传 -> /assets` 的既有客户端流程；H5、TMA、微信、支付宝、抖音、QQ 和 Android 全部转发策略响应中的上传请求头，因此无需平台端改用另一套素材协议。OSS 凭据重新配置完整后，存储 Provider 会自动恢复原有 OSS signed PUT/POST 路径。
- 本地灾备策略同时把同一短期令牌放入 multipart 表单字段，当前已发布但尚未带请求头透传的旧小程序也能立即使用；新包继续优先发送请求头，不需要等待微信、支付宝、抖音或 QQ 平台重新提审才恢复上传。
- 修复宝塔 API 站点的两层拦截：Nginx 上传上限由 `50m` 对齐到后端视频上限 `500m`；新增 `^~ /api/v1/files/` 代理，防止宝塔默认图片静态规则抢占 `.png/.jpg` 下载并重写到 `/404.html`。两个 API 域名的配置已通过 `nginx -t` 并热重载。
- 完成后端全量校验及 H5、TMA、微信、支付宝、抖音、QQ、Android Web 发布构建。公网闭环使用自动清理的 1x1 PNG 验证登录鉴权、令牌签发、上传、资产入库和下载，状态依次为 `200/200/201/200`，下载字节一致；测试文件和临时数据库记录均已物理清理，`generationSubmitted=false`。
- 宝塔 Node 项目 `seefactory_backend` 已重新部署、重启并保持开机启动，运行用户 `www` 对持久化目录可写。当日未找到旧 MongoDB 的结论已由 2026-08-08 的旧生产机恢复结果取代；Telegram、QQ、Google、X 与 Crypto bridge 等未取得凭据的外部渠道仍需单独恢复，边界见 `docs/2026080501宝塔站点重置恢复说明.md`。

### 2026-08-05 - 宝塔服务器重置后站点恢复

- 在不使用 Docker、WSL 或其他虚拟化环境的前提下，重新建立 `seefactory.xyz`、`admin.seefactory.xyz`、`app.seefactory.xyz`、`tma.seefactory.xyz`、`api.seefactory.xyz` 与 `seefactory-api.sidcloud.cn` 六个宝塔站点；四个静态前端重新构建部署，两个 API 域名统一反向代理到 `127.0.0.1:31087`。
- 通过宝塔安装并管理 MongoDB 8.0.17、Node.js 22.23.2、pnpm 与 PM2，将 Backend 注册为 `seefactory_backend` Node 项目并开启随宝塔启动；六个域名均已部署有效 Let's Encrypt 证书，公网逐项返回 HTTP 200。
- 从本机保留的受忽略环境文件恢复微信、抖音和支付宝凭据，重新生成 JWT 安全密钥，并把唯一 NewAPI Provider 恢复到既定地址；只读取 `/v1/models` 和 `/api/pricing`，未提交真实生图或视频任务。
- 新 MongoDB 完成基础种子、49 个前缀模型、18 个 Provider 生成工具和 28 个组件同步；当前 28 个模型可选、21 个置灰，首页只保留既定 6 个推荐模型。同步逻辑会主动清除非 Provider 工具的旧推荐标记，防止新库种子污染首页顺序。
- 当日仅凭重置后的服务器与仓库无法找到旧 MongoDB 和旧生产 `.env`；该结论已由 2026-08-08 的跨主机追溯取证更新，旧业务库、旧环境文件和 R2 媒体现已恢复。仍缺失的第三方登录与支付渠道凭据不在本次数据恢复范围内，完整记录见 `docs/2026080501宝塔站点重置恢复说明.md`。

### 2026-07-25 - 小程序图片上传失败系统修复

- 定位到生产签名策略把微信、支付宝、抖音和 QQ 小程序直传地址返回为原始阿里云 Bucket 域名，而平台 `uploadFile` 合法域名使用公开 CNAME；小程序请求 API 成功后会在 OSS 直传阶段失败。
- 小程序 signed POST 统一改用已配置且已验证可写的 `https://sf-oss.sidcloud.cn`，H5/TMA/APK signed PUT 和服务端 OSS 写入继续使用原始上传端点，不改变下载 URL 与对象 Key。
- 修复微信 `chooseMedia` 不返回 MIME 时签名字段缺失的问题：客户端按扩展名和素材类型推断，服务端再次按规范化对象 Key 推断并始终签入 `Content-Type`；资产记录使用服务端最终 MIME。
- 对齐前后端图片/视频格式，补齐 GIF 与 M4V；上传错误现在区分小程序域名白名单、超时、取消、超限、HTTP 状态和签名凭证失败。
- 八个用户端源码和生成核心防回归契约已同步；H5/TMA/APK 将上传工具抽为单一公共 chunk，避免多页面重复打包并维持原体积预算。线上验收只上传自动清理的 1×1 PNG，不触发任何生图或生视频任务。完整说明见 `docs/2026072502小程序图片上传失败系统修复说明.md`。

### 2026-07-25 - Provider 多参考图数量策略修复

- 对标 `sidclouds/ALADDIN_AI_APP main@2e0a4dd` 后确认：参考仓库前端支持 `multiUpload` 2-6 张和任意 `maxCount` 素材槽位；当前用户端同样具备多选与继续添加能力，问题是 Provider 工具同步把所有模式统一配置为 1 张。
- 建立模式级权威策略：图文生图可选 `0-6` 张，图文生视频可选 `0-1` 张，严格图生视频必选 `1-1` 张，纯文生视频为 0；前端展示、服务端校验、作品复用和 Provider 数组请求共用该策略。
- Backend 提交 `06708e7` 已推送并部署，生产同步与双 API 域名回读成功：18 个工具、19 个模式、9 个多图模式、43 个渠道、27 个可选渠道，价格与置灰状态无变化。
- 八个用户端生成核心契约、完整 Backend 验证、H5 体积预算和微信正式编译均通过；全程未提交真实生图或视频请求。完整说明见 `docs/2026072501Provider多参考图数量策略修复说明.md`。

### 2026-07-24 - 微信作品图片全屏预览修复

- 修复作品详情中的图片被样式设为不可交互、点击后无法全屏查看的问题；详情页现在显式启用图片交互并调用微信原生 `previewImage`。
- 同一作品返回多张结果图时，原生预览支持左右滑动，并保留长按菜单；视频点击播放逻辑不变。
- 预览仅在作品详情开启，作品广场和“我的作品”卡片继续点击进入详情，避免改变已有导航行为。
- 微信平台实现使用独立编译模块，H5 保持轻量回退；生成核心回归、运行时契约、H5 体积预算及两份微信小程序实际编译均已通过。

### 2026-07-23 - 微信小程序生成图片保存修复

- 修复作品保存接口生成的 OSS 签名 URL 使用原始上传端点、可能绕过微信 `downloadFile` 合法域名的问题；签名、鉴权和有效期保持不变，下载主机改为生产环境已配置的公开 CNAME，当前为 `https://sf-oss.sidcloud.cn`。
- 微信端新增严格的 HTTPS 下载域名白名单，默认仅允许 `sf-oss.sidcloud.cn`；若旧服务端仍返回 `*.aliyuncs.com`，会过滤该地址并回退到作品已有的白名单 CDN 地址，不接受相似域名或其他 Provider 结果地址。
- 下载失败信息细分为域名、超时、HTTP 403 和相册保存错误；用户曾拒绝 `scope.writePhotosAlbum` 时，会引导打开微信设置并在授权后重试保存。
- 新增白名单候选、旧地址回退、相似域名拒绝、H5 下载保持和相册权限恢复回归；Backend 类型检查/编译、H5 编译、微信小程序编译及微信产物检查均通过。

### 2026-07-22 - 微信小程序原生分享能力

- 新增统一的微信小程序分享 Hook，完整注册好友转发、朋友圈分享、分享菜单显隐、页面路径规范化和 query 编码；首页、创作中心、作品广场、创作工具、提示词详情、作品详情、Workflow 案例和 AI 模板均已开放分享。
- 代理中心新增微信原生“分享邀请”按钮，好友转发路径携带邀请码并由既有邀请归因流程接收；代理页不开放朋友圈分享，避免分享私有管理页面。
- 作品详情修复原先仅调用 `showShareMenu`、未注册分享生命周期的问题：公开作品直接分享，私有成功作品必须先生成后端分享票据，购买锁定或未完成作品继续禁止分享。
- 登录、我的、钱包、我的作品、已购模板和 Workflow 运行记录保持分享关闭；共享 Hook 会按页面状态主动显示或隐藏微信菜单，防止从私有页面产生无效或越权入口。
- 新增源码与微信构建产物双层回归检查，验证页面分享开关、原生 `open-type="share"` 按钮、菜单控制、生产 API、AppID 和私有页面边界；`app` 与 `frontend/wechat` 均已实际编译通过。
- 详细实现、页面矩阵、验证结果和微信开发者工具发布步骤见 `docs/2026072201微信小程序分享能力实现说明.md`。

### 2026-07-22 - Provider 前缀模型端点路由修复

- 确认最近一次 `sub2api.gpt-image-2` 失败源于后端误用 `/v1/chat/completions`，并非上游模型不可用；该模型改为按完整前缀模型名固定使用 `/v1/images/generations`。
- 端点选择从“49 个模型统一相信 `supported_endpoint_types=openai`”改为逐模型策略：39 个模型走 Chat、10 个图片模型走原生图片端点；`tuzi.gpt-image-2`、Nano Banana 和 Gemini Image 保留 Chat 媒体兼容。
- 全量审计 49 个模型：2 个端点已有 NewAPI 历史日志实证，26 个按协议契约配置，21 个视频模型按上游声明保留 Chat；没有擅自启用当前通用路由不能证明存在的原生视频端点。
- 同步与异步失败现在都会创建/更新 `ProviderJob`，保存上游请求 ID、HTTP 状态、请求体、响应体和详细错误，避免任务只留下笼统的“上游请求失败”。
- 新增逐模型端点覆盖、HTTP 502 诊断和失败任务关联回归；本轮只做只读检查与离线 mock，不发起真实生图或生视频。完整编号、模型清单和证据边界见 `docs/2026072201Provider模型端点路由修复说明.md`。
- Backend 提交 `2ce1d18` 已推送并部署；生产数据库回读为 49/49 可路由、28 个模型公开可用、`sidcloud` 0/19 可用。公开 API 与全部已部署站点烟测通过，最新生成记录保持不变。

### 2026-07-21 - 微信首页 Logo 迁移至 sidcloud.cn OSS

- 微信小程序首页顶部 Logo 原先引用包内 `/static/logo-hero.png`，现已上传至 `https://sf-oss.sidcloud.cn/branding/seefactory/home/2026/07/lAJalmQyrdKWH7PXSK.png` 并改用该绝对 HTTPS 地址。
- OSS 回读文件大小为 89,776 字节，SHA-256 为 `DCA4E06F0AF614E13E23CF1BCC416761231918ACC5E6A59C158F9A5022CB0430`，与微信源码中的 `logo-hero.png` 完全一致。
- 后端 AppConfig 初始值和公开接口兜底值同步改为该 OSS 地址；微信生产产物新增域名与本地回退防回归检查。

### 2026-07-21 - Provider 端点协议与 Nano Banana 全链路对齐

- Provider 模型同步改为实时读取上游 `/v1/models` 的 `supported_endpoint_types`，并将端点类型、选中端点、协议路由、媒体 Chat 适配器和可路由状态写入模型能力 Schema；显式空端点或不兼容端点保持可见但不可选，不再按图片/视频类型猜测接口。
- 当时依据上游统一的 `openai` 声明把 22 个图片模型和 21 个视频模型都配置为 `/v1/chat/completions`；该结论已被后续任务日志证伪，并由 2026-07-22 的逐模型端点策略取代。
- 新增 OpenAI Chat 媒体请求适配，支持文本、多参考图 `image_url`、Nano Banana/Gemini 的 `extra_body.google.image_config`，以及 Markdown URL、HTTP URL、data URL、结构化图片/视频字段和 Gemini `inlineData` 结果解析；Chat 返回任务 ID、状态或轮询地址时会自动转入既有 ProviderJob 异步流程。
- 修复 Provider Base URL 已含 `/v1` 时可能形成 `/v1/v1/...` 的路径问题；保持生成请求 20 分钟、单次健康检查/轮询 30 秒和卡死任务 25 分钟回收策略。
- 渠道发布、公共列表和服务端报价/提交入口全部增加 `endpointRoutable` 闸门；`sidcloud` 19 个渠道继续全部置灰，未知协议不能通过发布脚本或手工请求绕过。
- Admin 的 Provider 模型与能力模型列表新增只读“端点路由”审计列；Dashboard、H5、TMA、微信、支付宝、抖音、QQ 和 APK Web 已确认共用既有 `channelOfferId + quoteId + selectable + disabledReason` 契约，无需改变用户端提交格式。
- 新增端点路由和 NewAPI 媒体适配离线回归，完整 Backend 校验通过；测试明确记录 `liveGenerationRequests=0`，本轮未发起真实生图或生视频。完整差异编号、路由矩阵和验收口径见 `docs/2026072103Provider端点协议与NanoBanana对齐说明.md`。
- 已完成生产 Backend、模型目录、渠道发布、Admin 和 TMA 部署；微信、支付宝、抖音、QQ、Android APK Web 生产产物分别编译并归档。线上为 49/49 可路由、28 个模型公开可用、27 个媒体渠道可选，最新生成记录在部署前后保持不变。

### 2026-07-21 - Provider 生成请求超时调整为 20 分钟

- 图片和视频的上游 Provider 创建请求默认超时从 120 秒统一调整为 20 分钟（`1,200,000 ms`），并写入模型运行时目录与旧 NewAPI 种子配置。
- 生成 Worker 的 `processing` 卡死回收阈值同步调整为 25 分钟（`1,500,000 ms`），避免正在等待上游的任务在第 10 分钟被重新入队并重复调用。
- `/v1/models` 健康检查和异步任务单次轮询继续保持最多 30 秒，不会因生成超时延长而长时占用连接。
- 新增回归契约，固定检查 20 分钟生成超时、25 分钟卡死回收及模型目录运行时引用；详见 `docs/2026072102Provider生成请求20分钟超时说明.md`。
- 已同步更新生产 Provider 和 Worker 配置、重启后端并完成公开 API 与已部署站点烟测；本轮未提交真实生图或生视频请求。

### 2026-07-21 - 首页推荐模型顺序调整

- 首页推荐模型由 8 个收敛为 6 个，固定顺序为：GPT-Image 2、Nano Banana、Grok Imagine Image Pro、Seedance 2.0、Sora 2、Kling Video。
- Gemini Image 与 Wan 2.7 仅取消首页推荐标记，仍保留在 AI 生图、AI 生视频完整模型列表及对应渠道中。
- Provider 生成工具目录回归测试新增推荐 Key 与顺序的精确断言，防止后续同步恢复旧清单或改变展示顺序。

### 2026-07-21 - Provider 用户调用状态修复

- 修复 Provider 目录/价格同步每次都把全部模型强制重置为 `testing`、`publicEnabled=false` 的问题；同步流程现在保留非强制禁用渠道已有的运营发布状态，不会让已经开放的渠道在再次同步后全部变灰。
- 对照 `sidclouds/ALADDIN_AI_APP` 及其配套后端确认：参考实现的模型映射会直接写入 `status=online`，用户端只提交工具参数，后端分别使用 `/v1/images/generations`、`/v1/video/generations` 和 `/v1/chat/completions`；当前系统协议与其一致，无需另造 Provider 适配层。
- 新增独立的“可调用发布”流程：只验证生产 Provider 地址、加密 Key、`/v1/models` 连通性以及清洗后的 49 个模型完整存在，不提交任何真实生图或视频请求。
- 按当前发布政策开放 28 个已完成固定定价的非 `sidcloud` 模型，其中 AI 生图 16、AI 生视频 11、文本 1；首页 43 个生成渠道中 27 个可供用户选择和提交调用。
- `sidcloud` 19 个渠道继续按既有要求全部置灰；5 个按量计费未完成的文本模型继续不可选。两个集合存在 3 个重叠模型，最终保留不可用模型共 21 个。
- 发布记录显式保存 `releaseBasis=provider_model_listing`、`generationSubmitted=false` 和发布时间，避免把“模型目录可见”误写成“已经完成真实生成验收”。
- 新增发布状态回归测试，覆盖 28/21、16/11/1 数量、`sidcloud` 强制禁用、按量模型禁用、同步保留上线状态，以及发布脚本不得引用真实生成函数或生成端点。
- 修复多模式工具的渠道收集边界：模式已经显式声明 `allowedModels` 时，不再从工具级 `modelLabels` 补入其他模式模型，避免 HappyHorse 图生视频/文生视频互相显示对方渠道并在提交时被服务端拒绝。
- 已完成生产发布和同步防回退复测：两个 API 域名均返回 28 个可选模型、27 个可选生成渠道、13 个至少包含一个可调用渠道的工具；8 个首页推荐全部可调用，模式渠道错配为 0，`sidcloud` 可选数保持 0。全程未提交真实生图或视频请求。

### 2026-07-21 - Provider 模型列表与首页生成工具同步

- 将已清洗的 49 个带渠道前缀模型作为唯一权威目录，按“模型家族 + 生图/视频能力”自动派生 18 个用户侧工具：AI 生图 9 个、AI 生视频 9 个；43 个生成模型全部且仅归入一个工具，6 个纯文本模型继续保留在完整模型列表中。
- 首页推荐新增 8 个模型家族：GPT-Image 2、Gemini Image、Grok Imagine Image Pro、Nano Banana、Seedance 2.0、Kling Video、Sora 2、Wan 2.7；推荐、生图、视频三个首页板块均由同一套工具数据返回，不再维护相互漂移的静态列表。
- 每个工具的渠道选项保留完整前缀模型名、实际点价、模式和可用状态；默认渠道按“非 `sidcloud` 稳定渠道、非 `sidcloud` 优惠渠道、`sidcloud`”排序，存在非 `sidcloud` 选项时不会默认到已置灰的 `sidcloud`。
- 所有工具即使当前渠道不可选也继续公开展示，由既有 `channelOffers.selectable/availabilityStatus/disabledReason` 契约统一置灰；服务端报价和生成入口仍拒绝测试中、价格待配置或公开禁用的渠道，避免仅靠前端限制。
- `sidcloud` 的 19 个渠道继续全部置灰；仅含 `sidcloud` 的 Qwen Image、Doubao Image、Jimeng Image、Doubao Video 和 Veo 3.1 工具会显示但暂无可选渠道。其他渠道同样不会因写入工具列表而自动上线，必须通过上游能力验收后再单独开放。
- 重写生成工具同步脚本并接入 Provider 渠道/价格同步：默认只做预览，传入 `--apply` 才写入；只禁用受本同步管理的 `provider-*` 工具和明确的旧生成目录工具，不再全局软删除其他业务工具。
- 新增目录不变量回归测试，固定检查 18/9/9/8 数量、43 个生成模型无遗漏无重复、6 个文本模型保留、默认渠道不落到 `sidcloud`、HappyHorse 双模式和 5 个纯 `sidcloud` 工具。
- 已发布到生产 API 并完成双域名核验：小程序域名与全局域名均返回总工具 18、推荐 8、生图 9、视频 9；线上全站烟测通过。当前上游凭据调用仍返回“暂不可用/需切换 SLA”，因此 18 个工具按真实状态展示但渠道全部置灰，待上游能力验收后再开放。
- 详细映射、推荐清单、同步命令和发布状态见 `docs/2026072101Provider模型列表与首页工具同步说明.md`。

### 2026-07-20 - Provider 上游模型价格同步

- Provider 渠道同步流程接入上游公开 `/api/pricing`，按完整的前缀模型名严格匹配当前 49 个模型；任何缺失、重复、非法计费类型或非法价格都会终止整批同步，避免部分模型误标价。
- 固定单次计费的 44 个模型按系统既有经济口径 `1 USD = 7 点` 配置，最终点价为 `ceil(model_price × default_group_ratio × 7)`；同步时保存上游价格版本、原始美元价、分组倍率、计费类型、换算规则和同步时间。
- 5 个按 Token/倍率计费的文本模型不再误用 `model_ratio` 作为单次价格，继续保持 `pricingPending=true`、0 点占位和用户侧置灰，待生成核心支持按实际 Token 用量结算后再开放。
- 完成固定价格配置不等于完成能力验收：全部模型继续保持 `testing` 和不可选；其中 `sidcloud` 19 个渠道按既有要求继续全部置灰，固定价仅用于后台核对和后续验收。
- 价格变化时只递增对应模型的 `pricingVersion`，重复同步相同有效点价不会无意义涨版本；Provider 设置和审计日志同步保留本轮价格源与汇总。
- 新增价格解析、美元点价向上取整、缺失模型拒绝、重复模型拒绝和按量模型待配置回归验证。49 个模型的逐项价格表见 `docs/2026072002Provider模型价格配置说明.md`。

### 2026-07-20 - 公开渠道置灰与不可选状态

- `ModelCapability` 新增 `publicVisible`，将“是否展示”和 `publicEnabled` 的“是否可选”拆分为两个独立控制项。
- 用户端只返回显式可见的渠道；测试中、维护中、暂未开放或价格待配置的渠道继续展示，但不会成为默认渠道。
- `channelOffers` 和公开模型响应新增 `selectable`、`availabilityStatus`、`disabledReason`，OpenAPI 同步补齐 `ChannelOfferPublic` 契约。
- 报价与生成服务在服务端再次校验渠道必须显式可见、在线、公开可选且价格配置完成，不能通过手工请求绕过前端置灰状态。
- App、Main、TMA、微信、支付宝、抖音、QQ、APK Web 和 PC Dashboard 均增加灰态、不可点击、不可提交和不可用原因展示；所有渠道不可选时显示“渠道配置中/暂无可用渠道”。
- Admin 增加“用户端可见”和“用户端可选”两个配置项及列表状态，关闭可见后完全隐藏，保持可见但关闭可选时用户端置灰。
- Provider 渠道同步脚本会为当前清洗后的 49 个渠道显式写入 `publicVisible=true`，旧数据不会因缺少字段被意外公开。
- 新增后端五种渠道状态回归测试，用户端契约测试同步检查不可选字段、默认渠道选择和锁定图标。
- 主 H5、TMA、微信、支付宝、抖音、QQ、APK Web、Dashboard 和 Admin 已完成生产构建验证；小程序产物仍需分别在对应平台开发者工具中上传发布。

### 2026-07-20 - 微信小程序凭据切换与重新编译

- 微信小程序工程切换至“灵镜工厂”AppID，并同步更新构建产物校验契约。
- 后端本地与生产环境同步更新对应的微信 AppID/AppSecret；AppSecret 仅保存在受忽略环境文件中。
- 重新编译微信生产小程序并校验运行端、生产 API 地址、开发者工具工程配置和产物布局。
- 重启生产 API 后，通过微信 `jscode2session` 响应验证新凭据已加载；最终端到端登录仍需真实小程序临时 `code`。
- 新 AppID 的 request/uploadFile/downloadFile 合法域名需在微信公众平台单独确认，旧 AppID 设置不会自动继承。

### 2026-07-17 - 生成核心六项能力融合

参考后续仓库 `sidclouds/ALADDIN_AI_APP` 的功能实现，仅融合
`N-002 / N-003 / N-004 / N-005 / N-007 / N-008`。本次没有引入品牌替换、
功能删减、点数称呼替换或全局主题/色调调整。

#### N-002 公开生成渠道

- `ModelCapability` 增加公开名称、启用状态、质量标签、公开排序和价格版本。
- 工具公开响应增加 `channelOffers/defaultChannelOfferId`，不在渠道选项中暴露供应商和上游模型。
- App 与 Dashboard 增加渠道选择；Backend 强制校验渠道属于当前工具/模式。
- Admin 支持公开渠道字段配置和价格版本只读展示。

#### N-003 请求绑定的持久报价

- 新增 `POST /api/v1/generation-quotes` 和 `GenerationQuote` 集合。
- 报价绑定工具、模式、提示词、参数、输入素材和渠道，默认有效期十分钟。
- 任务通过原子更新消费报价，锁定点数和价格版本；支付订单、任务和作品保留报价关联。
- App 与 Dashboard 防抖获取报价，并在过期、失配或已消费时刷新。
- Admin 增加只读生成报价资源。

#### N-004 完整作品复用

- 新增 `POST /api/v1/works/{id}/reuse-context`。
- “做同款/重新生成”恢复提示词、工具、模式、参数、渠道和全部参考素材。
- 支持所有者、有效分享票据和公开广场作品；跨用户复用会创建带来源溯源的素材记录。
- 旧作品缺少输入素材字段时回退读取原生成任务。

#### N-005 可配置多参考素材

- 支持扁平多图和按槽位素材，以及数量、类型、重复、所有权和大小校验。
- 工具/模式可配置最小数量、最大数量、允许类型和上传文案。
- H5 视频参考图按横竖方向归一到 `1280x720` 或 `720x1280`。
- 素材记录补充宽、高和时长，确保再次创作时元数据完整。

#### N-007 运行端感知的 OSS 上传

- 上传策略扩展 `uploadMode/httpMethod/headers`。
- H5 Google、H5 X、TMA、Android、Dashboard 和 Admin 使用 signed PUT。
- 微信、支付宝、抖音和 QQ 小程序继续使用 signed POST。
- 两种模式均保留上传进度、类型/大小校验和开发环境兼容行为。

#### N-008 视频作品媒体体验

- 过滤视频 URL 被误当作图片封面的情况。
- H5 在缺少封面时通过离屏 Video + Canvas 捕获首帧，并带超时、跨域和空尺寸保护。
- 用户点击预览后才挂载可交互视频并尝试播放；小程序继续使用 Taro Video 回退。

#### API、数据与发布注意事项

- 新增报价、复用上下文和 Admin 上传策略接口，扩展生成任务、生成支付和素材字段。
- 新增报价 TTL/查询索引、公开渠道排序索引和素材来源 partial unique 索引。
- 生产环境若关闭 Mongoose `autoIndex`，必须通过数据库运维流程创建新增索引。
- 素材来源索引必须使用 `partialFilterExpression`，不能替换为普通 sparse unique。
- 多端同步入口为 `scripts/sync-generation-core-platforms.mjs`，不会覆盖平台登录和支付差异。

#### 验证结果

- Backend 完整 `pnpm verify` 通过。
- App、Main、TMA、微信、支付宝、抖音、QQ、APK Web 均完成实际编译。
- App 与七个平台的 `verify:generation-core-upgrades` 全部通过。
- Dashboard、Admin 类型检查、契约检查和生产构建通过。
- 全工作区 `git diff --check` 通过，无未解决冲突。

详细设计与接口说明见 `docs/2026071601生成核心六项更新融合说明.md`。
