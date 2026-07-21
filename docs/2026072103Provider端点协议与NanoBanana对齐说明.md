# Provider 端点协议与 Nano Banana 对齐说明

日期：2026-07-21

> 2026-07-22 纠正：本说明最初把上游统一声明的 `openai` 误解为所有媒体模型都必须走 Chat。后续 NewAPI 任务日志证明 `sub2api.gpt-image-2` 必须走 `/v1/images/generations`，而 `tuzi.gpt-image-2` 走 `/v1/chat/completions`。当前实现和完整纠正清单以 `docs/2026072201Provider模型端点路由修复说明.md` 为准。

## 目标与边界

本轮对齐 `sidclouds/ALADDIN_AI_APP` 及其配套后端在模型调度、媒体参数承接、异步任务和用户侧渠道状态上的行为。只处理新增/缺失的功能协议，不包含品牌、删减、主题或色调修改。

验收边界严格限定为上游 `/v1/models`、`/api/pricing` 只读检查、离线请求/响应夹具、编译、契约测试和公开接口烟测。未提交真实生图或生视频请求。

## 上游事实

| 项目 | 当前结果 |
| --- | --- |
| 清洗后模型总数 | 49 |
| 渠道前缀 | `camel`、`sidcloud`、`sub2api`、`tuzi`、`weai`、`xiaoji` |
| 图片模型 | 22 |
| 视频模型 | 21 |
| 文本模型 | 6 |
| `supported_endpoint_types=openai` | 49/49 |
| `image-generation` | 0/49 |
| `openai-video` | 0/49 |
| Nano Banana | `sidcloud.nano-banana`、`tuzi.nano-banana-2`，均为 `openai` |

因此不能只根据模态固定端点，也不能把通用的 `openai` 声明等同于 Chat 端点。当前按完整前缀模型名执行显式端点策略。

## 完整差异编号

| 编号 | 对齐项 | 原状态/风险 | 最终实现 | 状态 |
| --- | --- | --- | --- | --- |
| P-001 | 实时端点元数据 | 能力表依赖旧模型快照，可能没有 `supported_endpoint_types` | 目录同步先只读实时 `/v1/models`；`--apply` 再刷新快照和能力表 | 已对齐 |
| P-002 | 端点类型规范化 | 未统一识别 `openai`、`image-generation`、`openai-video`、`gemini` 及别名 | 增加标准化、提取和显式空数组处理 | 已对齐 |
| P-003 | 按模型路由 | 图片/视频仅按本地模态或通用元数据猜端点 | 完整前缀模型名的显式策略优先；元数据仅作为未配置模型的后备 | 2026-07-22 已纠正 |
| P-004 | Gemini 视频边界 | `gemini generateContent` 可能被误认为 Veo 长任务协议 | `gemini-only` 视频明确不可路由，等待上游声明 `openai-video` 或 `openai` | 已对齐 |
| P-005 | OpenAI Chat 媒体请求 | 媒体模型没有 Chat 请求体适配 | 图片/视频构造 `messages`；文本提示词和多张参考图使用 `image_url` 内容块 | 已对齐 |
| P-006 | Nano Banana 参数 | 缺少 NewAPI Gemini 图片配置透传 | Nano Banana/Gemini 图片写入 `extra_body.google.image_config.aspect_ratio/image_size` | 已对齐 |
| P-007 | 多参考图去重 | 扁平素材与槽位素材可能重复发送 | 合并 `inputAssets/inputAssetSlots` 并按 URL 去重，保留顺序 | 已对齐 |
| P-008 | Chat 图片结果 | 只识别原生 `data[0].url` | 解析 Markdown URL、裸 HTTP URL、data URL、结构化 `image_url` | 已对齐 |
| P-009 | Chat 视频结果 | 只识别原生视频字段 | 解析结构化视频 URL、video data URL 和嵌套响应字段 | 已对齐 |
| P-010 | Gemini 内联结果 | 未识别 `inlineData` | 按 `mimeType + data` 还原 data URL，再走统一 OSS 落盘 | 已对齐 |
| P-011 | Chat 动态异步 | Chat 配置为同步时无法承接任务型响应 | 返回 `task_id/status/poll_url` 时自动转为 ProviderJob 异步轮询 | 已对齐 |
| P-012 | 原生媒体协议 | 新适配可能破坏旧图片/视频接口 | 保留原生协议；原生图片可由逐模型策略启用，原生视频仅在有明确接口契约时启用 | 2026-07-22 已纠正 |
| P-013 | 结果类型校验 | URL 可被误当成错误媒体类型 | 下载后校验 image/video MIME，再写 OSS 与资产记录 | 已对齐 |
| P-014 | Base URL 拼接 | Base URL 已含 `/v1` 时可能请求 `/v1/v1/...` | 模型列表和生成请求均去重 `/v1` 路径 | 已对齐 |
| P-015 | 未知协议发布 | 发布脚本可能把不可路由稳定渠道重新上线 | 同步、发布、公共列表、报价和任务提交均校验 `endpointRoutable` | 已对齐 |
| P-016 | 不可用原因 | 内部错误码可能直接暴露给用户 | 用户显示“上游接口协议暂不支持”，Schema 保留机器码 `upstream_endpoint_not_supported` | 已对齐 |
| P-017 | `sidcloud` 策略 | 协议修复可能误开放优惠渠道 | 19 个 `sidcloud` 模型继续强制 `testing + publicEnabled=false` | 保持策略 |
| P-018 | 逐模型覆盖 | 历史模型的高级运行时设置可能丢失 | 兼容既有运行时覆盖，并以受版本管理的目录策略作为当前 49 个模型的权威路由 | 2026-07-22 已纠正 |
| P-019 | Admin 可观测性 | 无法看到上游端点与最终路由 | Provider 模型和能力模型增加只读端点路由摘要 | 已对齐 |
| P-020 | 用户端契约 | 多端可能各自判断渠道状态 | 全端继续统一消费 `channelOfferId/quoteId/selectable/disabledReason` | 已对齐 |
| P-021 | 超时策略 | 长生成请求可能被 120 秒主动终止 | 创建请求 20 分钟；健康检查/轮询 30 秒；卡死回收 25 分钟 | 已对齐 |
| P-022 | 回调差异 | 原生视频任务可能需要 callback；当前通用 NewAPI 路由没有可直接证明的原生视频接口 | 21 个视频模型按当前上游声明保留 Chat；同步结果或 `task_id/poll_url` 由现有流程承接 | 当前协议不适用 |

## 最终路由矩阵

| 模态 | 上游端点类型 | 请求端点 | 适配器 | 任务模式 | 是否可发布 |
| --- | --- | --- | --- | --- | --- |
| 文本 | `openai` | `/v1/chat/completions` | OpenAI Chat Text | 同步 | 是 |
| 文本 | `gemini` | `/v1beta/models/{model}:generateContent` | Gemini Generate Content | 同步 | 是 |
| 图片 | `image-generation` | `/v1/images/generations` | OpenAI Image | 同步 | 是 |
| 图片 | `openai` | `/v1/chat/completions` | OpenAI Chat Image | 同步或响应驱动异步 | 是 |
| 图片 | `gemini` | `/v1beta/models/{model}:generateContent` | Gemini Generate Content | 同步 | 是 |
| 视频 | `openai-video` | `/v1/video/generations` | OpenAI Video | 异步轮询 | 是 |
| 视频 | `openai` | `/v1/chat/completions` | OpenAI Chat Video | 同步或响应驱动异步 | 是 |
| 视频 | `gemini` | 不调度 | 无可靠 Veo 长任务协议 | 无 | 否 |
| 任意 | 空/未知 | 不调度 | 无 | 无 | 否，显示但置灰 |

## Nano Banana 兼容细节

Nano Banana 不再调用 `/v1/images/generations`。当前 `sidcloud.nano-banana` 与 `tuzi.nano-banana-2` 都按上游声明走 `/v1/chat/completions`。

文本生图使用字符串消息内容；图生图或多参考图使用以下结构：

```json
{
  "model": "tuzi.nano-banana-2",
  "messages": [
    {
      "role": "user",
      "content": [
        { "type": "text", "text": "用户提示词" },
        { "type": "image_url", "image_url": { "url": "https://..." } }
      ]
    }
  ],
  "stream": false,
  "extra_body": {
    "google": {
      "image_config": {
        "aspect_ratio": "16:9",
        "image_size": "2K"
      }
    }
  }
}
```

响应可以是 Markdown 图片、HTTP URL、data URL、结构化图片字段或 Gemini `inlineData`。所有媒体在创建平台资产前仍需通过 MIME 类型校验并写入 OSS。

## 渠道发布结果

| 项目 | 数量/策略 |
| --- | --- |
| 目录模型 | 49 |
| 固定价格且非强制禁用 | 28 |
| 其中可调用媒体渠道 | 27 |
| `sidcloud` 强制置灰 | 19 |
| 按量计费待实现 | 5 |
| 最终不可用模型 | 21（两类有 3 个重叠） |

发布脚本不再只检查“模型存在+价格完成”，还必须确认 `schema.endpointRoutable=true`。服务端报价和生成提交也使用同一条件，不能通过直接构造 HTTP 请求绕过前端灰态。

## 前端同步结论

| 前端 | 处理结果 |
| --- | --- |
| H5 Main | 既有渠道灰态与报价契约可直接消费后端新状态 |
| TMA | 与 Main 生成源码一致 |
| 微信小程序 | 与 Main 生成源码一致，生产 API 地址不变 |
| 支付宝小程序 | 与 Main 生成源码一致 |
| 抖音小程序 | 与 Main 生成源码一致 |
| QQ 小程序 | 与 Main 生成源码一致 |
| APK Web | 与 Main 生成源码一致 |
| PC Dashboard | 已有渠道灰态、报价和任务提交契约，无字段变更 |
| Admin | 增加只读端点路由审计列 |

## 回归与验收

- Backend 完整 `pnpm verify` 通过。
- Admin 契约检查与生产构建通过。
- Dashboard 契约检查通过。
- App 生成核心升级检查和 Main/TMA/微信/支付宝/抖音/QQ/APK 分支差异检查通过。
- 离线媒体测试覆盖 OpenAI Chat 图片、视频、Nano Banana、多参考图、原生图片、原生视频、Gemini、Markdown/data URL、结构化结果和动态异步任务。
- 离线测试输出 `liveGenerationRequests: 0`。
- 未运行 Docker、WSL 或其他本地虚拟化环境。
- 未发起真实生图或生视频。

## 生产落地结果

| 检查项 | 生产结果 |
| --- | --- |
| Provider 状态 | `enabled` |
| Provider 地址 | `http://43.160.221.28:3000/` |
| Provider 生成超时 | `1,200,000 ms` |
| 能力模型 | 49 |
| `endpointRoutable=true` | 49 |
| `openai_chat` | 6 |
| `openai_chat_media` | 33 |
| `openai_image_generation` | 10 |
| 公开可用模型 | 28 |
| 可选媒体渠道 | 27/43 |
| `sidcloud` 可选数 | 0/19 |
| Nano Banana 默认渠道 | `newapi.tuzi.nano-banana-2`，可选 |
| Nano Banana 优惠渠道 | `newapi.sidcloud.nano-banana`，显示但不可选 |
| 首页工具 | 总数 18、推荐 6、生图 9、视频 9 |
| 已部署 | Backend、Admin、TMA |
| 已编译归档 | 微信、支付宝、抖音、QQ、Android APK Web |

部署前后最新生成记录均为 `6a5f3d564aa4da17e548a1a0`，状态 `failed`，创建时间 `2026-07-21T09:35:18.899Z`，失败原因为旧记录 `This operation was aborted`。记录未变化，证明本轮目录同步、发布和烟测没有提交真实生成。

## 提交与正式分支

| 仓库/分支 | 提交 | 内容 |
| --- | --- | --- |
| Backend `codex/fuse-generation-core` | `0a52258` | Provider 端点路由与媒体适配 |
| Admin `codex/fuse-generation-core` | `c0d3f9c` | 端点路由只读审计列 |
| App `main` | `67d5346` | 公共源码对齐后的运行端体积预算 |
| App `tma` | `c09ec93` | TMA 公共源码与预算同步 |
| App `wechat` | `1c9abf2` | 微信小程序公共源码与预算同步 |
| App `alipay` | `118f248` | 支付宝小程序公共源码与预算同步 |
| App `douyin` | `2c52bc4` | 抖音小程序公共源码与预算同步 |
| App `qq` | `07b1ded` | QQ 小程序公共源码与预算同步 |
| App `android` | `5aa9a5e` | Android 公共源码、Agent 门禁与预算同步 |
| App `apk` | `c1b7992` | APK 公共源码、Agent 门禁与预算同步 |

根工作区仅承载文档和部署编排，没有配置远端；根提交保留在本地分支。Backend、Admin 与 App 各正式分支均已推送到对应 GitHub 仓库。
