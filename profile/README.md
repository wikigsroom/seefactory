<p align="center">
  <img src="./assets/logo.png" width="96" alt="seeFactory logo" />
</p>

<h1 align="center">seeFactory</h1>

<p align="center">
  No-code AI workflow factory for images, video, multimodal creation, workflow packaging, and creator marketplace distribution.
</p>

<p align="center">
  <a href="#zh-cn">中文</a>
  ·
  <a href="#english">English</a>
  ·
  <a href="#русский">Русский</a>
</p>

<p align="center">
  <img src="./assets/preview-banner.png" alt="seeFactory preview banner" />
</p>

---

## ZH-CN

### seeFactory 是什么

seeFactory 是一个面向普通创作者、AI 短剧创作者、设计师和小型工作室的无代码 AI 工作流平台。它的目标不是复刻 ComfyUI 的专业复杂度，而是把 ComfyUI 式的链式生产能力压缩成更容易理解、可以多端使用、可以平台化运营的创作系统。

核心方向：

- 无代码拖拽式 workflow 控制台
- 文生文、图生文、文生图、文生视频、图生视频五类基础节点
- 基于 `QuantumNous/new-api` 兼容格式的 Provider / Model 体系
- 平台统一供应模型，用户通过余额或单次预估费用调度
- 创作者可以把 workflow 打包发布到创意工坊
- 创意工坊支持开源/闭源、评分、收藏、评论、举报和付费 workflow
- Dashboard、Admin、Mobile H5 / Miniapp 多端一致

### 产品预览

<p align="center">
  <img src="./assets/preview-poster.png" width="520" alt="seeFactory poster" />
</p>

| Dashboard | Workflow |
|---|---|
| ![Dashboard](./assets/screenshots/dashboard-main.png) | ![Workflow](./assets/screenshots/dashboard-workflow.png) |

| Billing | Admin | Mobile |
|---|---|---|
| ![Billing](./assets/screenshots/dashboard-billing.png) | ![Admin](./assets/screenshots/admin-main.png) | ![Mobile](./assets/screenshots/mobile-home.png) |

### 系统逻辑框图

```mermaid
flowchart LR
  User["创作者 / 普通用户"] --> Site["官网首页"]
  User --> Dashboard["Dashboard\n工作流 / 操练场 / 工坊 / 账单 / 资产"]
  User --> Mobile["Mobile H5 / Miniapp\n移动端完整功能"]
  AdminUser["管理员"] --> Admin["Admin\nProvider / 模型 / 组件 / 用户 / 账务 / 审核"]

  Dashboard --> API["Express API"]
  Mobile --> API
  Admin --> API
  Site --> Dashboard

  API --> MySQL["MySQL\n业务数据 / 任务 / 账务 / 工坊"]
  API --> Storage["R2 / OSS / Local Storage\n图片 / 视频 / JSON 资产"]
  API --> Runtime["本地运行器\n文本 / 海报 / 视频任务资产"]
  API --> Providers["Provider 体系\nnew-api compatible"]
  Providers --> Upstream["上游模型服务\nLLM / Image / Video / Multimodal"]
```

### 工作流运行链路

```mermaid
sequenceDiagram
  participant U as 用户
  participant D as Dashboard / Mobile
  participant A as API
  participant W as Workflow Engine
  participant P as Provider / Runtime
  participant S as Storage
  participant B as Wallet

  U->>D: 拖拽节点并保存 workflow
  D->>A: 提交 graph JSON
  A->>W: 校验节点、连线、模型状态
  W-->>A: 返回校验结果与预估费用
  U->>D: 运行 workflow
  D->>A: 创建运行任务
  A->>B: 冻结预估费用
  A->>W: 执行 DAG 节点
  W->>P: 调度本地运行器或 Provider
  P-->>W: 返回文本、图片、视频任务或上游任务 ID
  W->>S: 写入产出资产
  W-->>A: 回写任务状态、节点状态和资产 ID
  A->>B: 成功扣费 / 失败释放或部分扣费
  A-->>D: 返回任务与资产
```

### Provider、模型、组件与 workflow 的关系

```mermaid
erDiagram
  PROVIDER ||--o{ UPSTREAM_MODEL : syncs
  UPSTREAM_MODEL ||--o| PLATFORM_MODEL : maps_to
  PLATFORM_MODEL ||--o{ COMPONENT : powers
  COMPONENT ||--o{ WORKFLOW_NODE : used_by
  WORKFLOW ||--o{ WORKFLOW_NODE : contains
  WORKFLOW ||--o{ WORKFLOW_VERSION : publishes
  WORKFLOW_VERSION ||--o{ WORKSHOP_ITEM : listed_as
  WORKFLOW ||--o{ TASK : runs_as
  TASK ||--o{ ASSET : outputs
  USER ||--o{ WORKFLOW : owns
  USER ||--o{ TASK : runs
  USER ||--o{ WALLET_LEDGER : pays
```

### 实现思路

seeFactory 的设计重点是把复杂模型能力拆成“平台可治理、用户可理解、工作流可组合”的三层结构。

1. Provider 层负责接入供应方。Provider 以 `QuantumNous/new-api` 为兼容基准，管理员可以配置 endpoint、API Key、权重、优先级和模型同步规则。
2. 上游模型层保存供应方原始模型清单。它不直接暴露给用户，而是由管理员映射为平台模型。
3. 平台模型层定义可运营能力，包括基础节点类型、输入输出模态、价格、状态、延迟、schema 和调度供应方。
4. 组件层把平台模型封装成用户能拖拽的无代码节点，让用户面对“生成图片”“描述图片”“生成视频”这样的自然概念。
5. Workflow 层只处理 AI 能力节点和 DAG，不做循环，不做非 AI 辅助处理节点，保持上手门槛低。
6. 执行层负责校验、费用预估、余额冻结、节点执行、资产落库、失败释放和任务事件记录。
7. 创意工坊层把可运行 workflow 变成可分享、可评分、可购买的产品，平台按付费 workflow 抽佣。
8. 多端层保持 Dashboard、Mobile H5 / Miniapp 的业务能力一致，Admin 独立承载平台治理。

### 仓库结构

| Repository | Role |
|---|---|
| `seeFactory/backend` | Express + MySQL API, Provider, Workflow runtime, Wallet, Assets, Workshop |
| `seeFactory/dashboard` | User Dashboard, Workflow editor, Playground, Model Lab, Billing, Workshop |
| `seeFactory/admin` | Admin console for Provider, upstream models, platform models, users, finance, moderation |
| `seeFactory/miniapp` | Taro-based mobile / miniapp implementation |

### 当前能力

- 用户注册、登录、资料、钱包、账单、提现
- Admin 用户管理、Provider 管理、上游模型同步、平台模型映射、组件配置
- Dashboard workflow 创建、保存、导出、导入、运行、发布创意工坊
- 操练场保存 session，支持对话、生图、生视频、多模态和图生视频
- 模型测试台支持比例、分辨率、宽高、质量、风格、seed、负面词等细化参数
- 图片资产支持从本地上传并直接用于图生文、图生视频
- 创意工坊支持浏览、运行、克隆、收藏、评分、评论、举报、付费购买

### 面向谁

| 角色 | 目标 | seeFactory 提供什么 |
|---|---|---|
| 普通创作者 | 快速生成图片、视频、脚本和素材 | 操练场、模型测试台、资产库、可复用 workflow |
| AI 短剧创作者 | 把文案、分镜、首帧、视频片段串成产出链 | 文生图、图生视频、文生视频节点和工作流打包 |
| 设计师 / 工作室 | 复用稳定风格和批量生成流程 | 可导出单文件 workflow、创意工坊样例和多端控制 |
| 平台管理员 | 管理模型供应、定价、用户、账务、审核 | Admin Provider / Model / Component / Billing / Moderation |
| Workflow 创作者 | 把产出链变成可收费作品 | 创意工坊发布、开源/闭源选择、付费 workflow 收入 |

### 产品模块矩阵

| 模块 | 用户侧 | 管理侧 | 关键状态 |
|---|---|---|---|
| Provider | 不直接暴露 | 配置 endpoint、API Key、权重、优先级、同步模型 | `testing`、`enabled`、`disabled`、`failed` |
| 上游模型 | 不直接暴露 | 同步清单、批量映射、禁用、删除原始记录 | `available`、`mapped`、`disabled` |
| 平台模型 | 在模型测试台和节点中选择 | 标注能力、价格、模态、schema、状态 | `online`、`testing`、`offline` |
| 组件节点 | 拖拽到 workflow 画布 | 绑定平台模型，配置输入输出 schema | AI-only DAG 节点 |
| Workflow | 创建、运行、导入、导出、发布 | 查看、归档、治理 | `draft`、`published`、`archived` |
| 操练场 | 保存 session，测试对话、图片、视频、多模态 | 统计运行成本与失败分布 | `chat`、`image`、`video`、`multimodal` |
| 创意工坊 | 浏览、运行、购买、评分、评论、举报 | 举报处理、评论治理、作品下架 | `open`、`closed`、`reported` |
| 钱包账务 | 余额、充值、提现、流水、冻结 | 订单确认、提现处理、账务审计 | 冻结、扣费、释放、部分扣费 |

### 运行状态模型

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: worker picked
  running --> waiting_callback: async provider job
  waiting_callback --> running: poll / callback update
  running --> succeeded: asset stored
  waiting_callback --> succeeded: provider result received
  running --> failed: runtime or provider error
  waiting_callback --> failed: timeout or upstream failure
  queued --> cancelled: user/admin cancel
  running --> cancelled: cancellable task
  succeeded --> [*]
  failed --> [*]
  cancelled --> [*]
```

### 部署拓扑

```mermaid
flowchart TB
  subgraph Browser["Client"]
    SiteApp["site\nReact + Vite"]
    DashApp["dashboard\nReact + Vite"]
    AdminApp["admin\nReact + Vite"]
    MobileApp["mobile-h5 / miniapp\nReact + Taro"]
  end

  subgraph Docker["Docker deployment"]
    NginxSite["nginx: site"]
    NginxDash["nginx: dashboard"]
    NginxAdmin["nginx: admin"]
    NginxMobile["nginx: mobile"]
    Api["api\nNode.js + Express"]
    Mysql["mysql:8"]
    Storage["storage volume / OSS adapter"]
  end

  SiteApp --> NginxSite
  DashApp --> NginxDash
  AdminApp --> NginxAdmin
  MobileApp --> NginxMobile
  DashApp --> Api
  AdminApp --> Api
  MobileApp --> Api
  Api --> Mysql
  Api --> Storage
```

### 设计原则

- 用户侧尽量“无代码”：用户选择模式、模型、参数和图片资产，不要求理解底层 API。
- 管理侧尽量“选择化”：Provider、上游模型、平台模型、组件绑定尽量通过下拉框和批量操作完成。
- Workflow 只保留 AI 能力节点，避免循环、复杂控制流和非 AI 处理节点过早膨胀。
- 所有运行都要留下可追踪记录：task、node event、asset、wallet ledger、provider job。
- 失败要可解释：前端 toast / modal 展示错误，后端保留 `error_message` 与上游响应摘要。
- 多端能力一致：Dashboard 和 Mobile H5 / Miniapp 保持同一套用户功能，只调整交互密度。

### Roadmap

| 阶段 | 重点 |
|---|---|
| Alpha | Provider / Model / Component 管理闭环，workflow 真实运行，Dashboard / Admin / Mobile 基础可用 |
| Beta | 创意工坊付费链路、邀请优惠、提现、举报处理、模型价格策略和批量运营 |
| Production | 对象存储 R2 / OSS、支付网关、任务队列、Provider 熔断、审计报表和成本监控 |
| Creator Network | workflow 模板市场、创作者主页、作品数据分析、跨端分享和高级分发 |

---

## English

### What is seeFactory?

seeFactory is a no-code AI workflow platform for everyday creators, AI short-drama makers, designers, and small studios. It borrows the chain-building idea from ComfyUI, but reduces the complexity into a more approachable, platform-ready product.

Core direction:

- No-code drag-and-drop AI workflow console
- Five basic node classes: text-to-text, image-to-text, text-to-image, text-to-video, image-to-video
- Provider and model system based on `QuantumNous/new-api` compatibility
- Platform-managed models with balance-based or one-shot estimated payment execution
- Creator workflows can be packaged and published into a creative workshop
- Workshop supports open/closed publishing, ratings, favorites, comments, reports, and paid workflows
- Consistent Dashboard, Admin, Mobile H5, and Miniapp experiences

### Product Preview

<p align="center">
  <img src="./assets/preview-poster.png" width="520" alt="seeFactory poster" />
</p>

| Dashboard | Workflow |
|---|---|
| ![Dashboard](./assets/screenshots/dashboard-main.png) | ![Workflow](./assets/screenshots/dashboard-workflow.png) |

| Billing | Admin | Mobile |
|---|---|---|
| ![Billing](./assets/screenshots/dashboard-billing.png) | ![Admin](./assets/screenshots/admin-main.png) | ![Mobile](./assets/screenshots/mobile-home.png) |

### System Architecture

```mermaid
flowchart LR
  User["Creator / User"] --> Site["Landing Site"]
  User --> Dashboard["Dashboard\nWorkflow / Playground / Workshop / Billing / Assets"]
  User --> Mobile["Mobile H5 / Miniapp\nFull mobile control"]
  AdminUser["Admin"] --> Admin["Admin\nProviders / Models / Components / Users / Finance / Moderation"]

  Dashboard --> API["Express API"]
  Mobile --> API
  Admin --> API
  Site --> Dashboard

  API --> MySQL["MySQL\nBusiness data / Tasks / Wallet / Workshop"]
  API --> Storage["R2 / OSS / Local Storage\nImages / Videos / JSON assets"]
  API --> Runtime["Local runtime\nText / Poster / Video brief assets"]
  API --> Providers["Provider system\nnew-api compatible"]
  Providers --> Upstream["Upstream model services\nLLM / Image / Video / Multimodal"]
```

### Workflow Execution

```mermaid
sequenceDiagram
  participant U as User
  participant D as Dashboard / Mobile
  participant A as API
  participant W as Workflow Engine
  participant P as Provider / Runtime
  participant S as Storage
  participant B as Wallet

  U->>D: Build and save workflow
  D->>A: Submit graph JSON
  A->>W: Validate nodes, edges, and model status
  W-->>A: Return validation and cost estimate
  U->>D: Run workflow
  D->>A: Create task
  A->>B: Freeze estimated cost
  A->>W: Execute DAG nodes
  W->>P: Dispatch local runtime or provider
  P-->>W: Return text, image, video brief, or upstream job id
  W->>S: Store generated assets
  W-->>A: Persist task status, node events, and asset ids
  A->>B: Capture, release, or partially capture funds
  A-->>D: Return task and assets
```

### Data Logic

```mermaid
erDiagram
  PROVIDER ||--o{ UPSTREAM_MODEL : syncs
  UPSTREAM_MODEL ||--o| PLATFORM_MODEL : maps_to
  PLATFORM_MODEL ||--o{ COMPONENT : powers
  COMPONENT ||--o{ WORKFLOW_NODE : used_by
  WORKFLOW ||--o{ WORKFLOW_NODE : contains
  WORKFLOW ||--o{ WORKFLOW_VERSION : publishes
  WORKFLOW_VERSION ||--o{ WORKSHOP_ITEM : listed_as
  WORKFLOW ||--o{ TASK : runs_as
  TASK ||--o{ ASSET : outputs
  USER ||--o{ WORKFLOW : owns
  USER ||--o{ TASK : runs
  USER ||--o{ WALLET_LEDGER : pays
```

### Implementation Thinking

The product is built around three layers: governable model supply, understandable user-facing components, and composable workflow execution.

1. The Provider layer connects upstream vendors and follows the `QuantumNous/new-api` interface style.
2. The upstream model layer stores raw provider model lists. These are not directly exposed to users.
3. Platform models define operational capability: node type, modality, price, status, schema, and provider routing.
4. Components wrap platform models into no-code nodes that users can drag onto a workflow canvas.
5. Workflows are AI-only DAGs: no loops, no low-level processing nodes, and no excessive low-code configuration.
6. The runtime handles validation, cost estimation, balance freezing, node execution, asset storage, failure release, and task events.
7. The workshop turns runnable workflows into public or private creator products.
8. Dashboard and Mobile share the same user capabilities, while Admin is isolated for platform governance.

### Repositories

| Repository | Role |
|---|---|
| `seeFactory/backend` | Express + MySQL API, Provider, Workflow runtime, Wallet, Assets, Workshop |
| `seeFactory/dashboard` | User Dashboard, Workflow editor, Playground, Model Lab, Billing, Workshop |
| `seeFactory/admin` | Admin console for Provider, upstream models, platform models, users, finance, moderation |
| `seeFactory/miniapp` | Taro-based mobile / miniapp implementation |

### Who It Serves

| Role | Goal | What seeFactory Provides |
|---|---|---|
| Everyday creator | Generate images, videos, scripts, and assets quickly | Playground, Model Lab, asset library, reusable workflows |
| AI short-drama creator | Connect script, storyboard, keyframe, and video clips | Text-to-image, image-to-video, text-to-video nodes and workflow packaging |
| Designer / studio | Reuse stable styles and repeatable production chains | Single-file workflow export, workshop templates, multi-device control |
| Platform admin | Govern supply, pricing, users, finance, and moderation | Admin Provider / Model / Component / Billing / Moderation tools |
| Workflow creator | Turn a production chain into a paid creative product | Workshop publishing, open/closed licensing choice, paid workflow income |

### Product Module Matrix

| Module | User Side | Admin Side | Key States |
|---|---|---|---|
| Provider | Hidden from end users | Endpoint, API key, weight, priority, model sync | `testing`, `enabled`, `disabled`, `failed` |
| Upstream model | Hidden from end users | Synced raw list, batch mapping, disable, raw record delete | `available`, `mapped`, `disabled` |
| Platform model | Selected in Model Lab and workflow nodes | Capability, price, modality, schema, status | `online`, `testing`, `offline` |
| Component node | Dragged onto the workflow canvas | Binds a platform model and input/output schema | AI-only DAG node |
| Workflow | Create, run, import, export, publish | Inspect, archive, govern | `draft`, `published`, `archived` |
| Playground | Persistent sessions for chat, image, video, multimodal tests | Cost and failure distribution stats | `chat`, `image`, `video`, `multimodal` |
| Workshop | Browse, run, buy, rate, comment, report | Reports, comments, takedowns | `open`, `closed`, `reported` |
| Wallet | Balance, recharge, withdraw, ledger, holds | Order confirmation, withdrawal, audit | hold, capture, release, partial capture |

### Runtime State Model

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: worker picked
  running --> waiting_callback: async provider job
  waiting_callback --> running: poll / callback update
  running --> succeeded: asset stored
  waiting_callback --> succeeded: provider result received
  running --> failed: runtime or provider error
  waiting_callback --> failed: timeout or upstream failure
  queued --> cancelled: user/admin cancel
  running --> cancelled: cancellable task
  succeeded --> [*]
  failed --> [*]
  cancelled --> [*]
```

### Deployment Topology

```mermaid
flowchart TB
  subgraph Browser["Client"]
    SiteApp["site\nReact + Vite"]
    DashApp["dashboard\nReact + Vite"]
    AdminApp["admin\nReact + Vite"]
    MobileApp["mobile-h5 / miniapp\nReact + Taro"]
  end

  subgraph Docker["Docker deployment"]
    NginxSite["nginx: site"]
    NginxDash["nginx: dashboard"]
    NginxAdmin["nginx: admin"]
    NginxMobile["nginx: mobile"]
    Api["api\nNode.js + Express"]
    Mysql["mysql:8"]
    Storage["storage volume / OSS adapter"]
  end

  SiteApp --> NginxSite
  DashApp --> NginxDash
  AdminApp --> NginxAdmin
  MobileApp --> NginxMobile
  DashApp --> Api
  AdminApp --> Api
  MobileApp --> Api
  Api --> Mysql
  Api --> Storage
```

### Design Principles

- User-facing flows stay no-code: users choose modes, models, parameters, and image assets without touching provider APIs.
- Admin flows stay selection-first: provider, upstream model, platform model, and component binding should rely on selects and batch actions.
- Workflows stay AI-only DAGs to avoid early complexity from loops, low-level transforms, and general-purpose low-code controls.
- Every run is traceable through task, node event, asset, wallet ledger, and provider job records.
- Failures must be explainable: frontend toast / modal feedback plus backend `error_message` and upstream response summaries.
- Multi-device parity matters: Dashboard and Mobile H5 / Miniapp expose the same user capabilities with different interaction density.

### Roadmap

| Stage | Focus |
|---|---|
| Alpha | Provider / Model / Component loop, real workflow execution, usable Dashboard / Admin / Mobile |
| Beta | Paid workshop flow, invitations, coupons, withdrawals, moderation, model pricing, batch operations |
| Production | R2 / OSS storage, payment gateways, task queue, provider circuit breaking, audit reports, cost monitoring |
| Creator Network | Workflow template market, creator pages, product analytics, cross-device sharing, distribution tools |

---

## Русский

### Что такое seeFactory?

seeFactory — это no-code платформа AI workflow для обычных пользователей, авторов AI short-drama, дизайнеров и небольших студий. Идея похожа на цепочки ComfyUI, но интерфейс и продуктовая логика упрощены: пользователь работает с понятными творческими действиями, а не с низкоуровневой конфигурацией.

Ключевые направления:

- No-code workflow-консоль с drag-and-drop
- Пять базовых типов узлов: text-to-text, image-to-text, text-to-image, text-to-video, image-to-video
- Provider / Model система на базе совместимости с `QuantumNous/new-api`
- Модели предоставляет платформа; пользователи оплачивают запуск через баланс или разовый расчет стоимости
- Авторы могут упаковывать workflow и публиковать их в Creative Workshop
- Workshop поддерживает открытые/закрытые workflow, рейтинги, избранное, комментарии, жалобы и платные сценарии
- Единая логика для Dashboard, Admin, Mobile H5 и Miniapp

### Превью продукта

<p align="center">
  <img src="./assets/preview-poster.png" width="520" alt="seeFactory poster" />
</p>

| Dashboard | Workflow |
|---|---|
| ![Dashboard](./assets/screenshots/dashboard-main.png) | ![Workflow](./assets/screenshots/dashboard-workflow.png) |

| Billing | Admin | Mobile |
|---|---|---|
| ![Billing](./assets/screenshots/dashboard-billing.png) | ![Admin](./assets/screenshots/admin-main.png) | ![Mobile](./assets/screenshots/mobile-home.png) |

### Архитектура системы

```mermaid
flowchart LR
  User["Автор / Пользователь"] --> Site["Промо-сайт"]
  User --> Dashboard["Dashboard\nWorkflow / Playground / Workshop / Billing / Assets"]
  User --> Mobile["Mobile H5 / Miniapp\nПолное мобильное управление"]
  AdminUser["Администратор"] --> Admin["Admin\nProviders / Models / Components / Users / Finance / Moderation"]

  Dashboard --> API["Express API"]
  Mobile --> API
  Admin --> API
  Site --> Dashboard

  API --> MySQL["MySQL\nБизнес-данные / задачи / кошелек / workshop"]
  API --> Storage["R2 / OSS / Local Storage\nИзображения / видео / JSON assets"]
  API --> Runtime["Локальный runtime\nText / Poster / Video brief assets"]
  API --> Providers["Provider system\nnew-api compatible"]
  Providers --> Upstream["Внешние модели\nLLM / Image / Video / Multimodal"]
```

### Логика запуска workflow

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant D as Dashboard / Mobile
  participant A as API
  participant W as Workflow Engine
  participant P as Provider / Runtime
  participant S as Storage
  participant B as Wallet

  U->>D: Собирает и сохраняет workflow
  D->>A: Отправляет graph JSON
  A->>W: Проверяет узлы, связи и статус моделей
  W-->>A: Возвращает результат проверки и оценку стоимости
  U->>D: Запускает workflow
  D->>A: Создает задачу
  A->>B: Замораживает расчетную стоимость
  A->>W: Выполняет DAG
  W->>P: Вызывает local runtime или provider
  P-->>W: Возвращает текст, изображение, video brief или upstream job id
  W->>S: Сохраняет assets
  W-->>A: Записывает статус задачи, события узлов и asset ids
  A->>B: Списывает, освобождает или частично списывает средства
  A-->>D: Возвращает задачу и assets
```

### Связь данных

```mermaid
erDiagram
  PROVIDER ||--o{ UPSTREAM_MODEL : syncs
  UPSTREAM_MODEL ||--o| PLATFORM_MODEL : maps_to
  PLATFORM_MODEL ||--o{ COMPONENT : powers
  COMPONENT ||--o{ WORKFLOW_NODE : used_by
  WORKFLOW ||--o{ WORKFLOW_NODE : contains
  WORKFLOW ||--o{ WORKFLOW_VERSION : publishes
  WORKFLOW_VERSION ||--o{ WORKSHOP_ITEM : listed_as
  WORKFLOW ||--o{ TASK : runs_as
  TASK ||--o{ ASSET : outputs
  USER ||--o{ WORKFLOW : owns
  USER ||--o{ TASK : runs
  USER ||--o{ WALLET_LEDGER : pays
```

### Подход к реализации

seeFactory делит сложную модельную инфраструктуру на три понятных уровня: управляемое снабжение моделями, понятные пользовательские компоненты и компонуемый workflow runtime.

1. Provider подключает внешние поставщики и ориентируется на формат `QuantumNous/new-api`.
2. Upstream model хранит исходный список моделей поставщика и не показывается пользователю напрямую.
3. Platform model описывает бизнес-возможность: тип узла, модальность, цену, статус, schema и маршрутизацию.
4. Component превращает platform model в no-code узел для canvas.
5. Workflow остается AI-only DAG без циклов и без лишних low-code настроек.
6. Runtime отвечает за валидацию, расчет цены, заморозку баланса, запуск узлов, хранение assets и события задач.
7. Workshop превращает runnable workflow в продукт автора.
8. Dashboard и Mobile имеют одинаковые пользовательские функции; Admin изолирован для управления платформой.

### Репозитории

| Repository | Role |
|---|---|
| `seeFactory/backend` | Express + MySQL API, Provider, Workflow runtime, Wallet, Assets, Workshop |
| `seeFactory/dashboard` | User Dashboard, Workflow editor, Playground, Model Lab, Billing, Workshop |
| `seeFactory/admin` | Admin console for Provider, upstream models, platform models, users, finance, moderation |
| `seeFactory/miniapp` | Taro-based mobile / miniapp implementation |

### Для кого это

| Роль | Цель | Что дает seeFactory |
|---|---|---|
| Обычный автор | Быстро создавать изображения, видео, сценарии и материалы | Playground, Model Lab, библиотека assets, повторно используемые workflow |
| Автор AI short-drama | Связать текст, раскадровку, keyframe и видеофрагменты в цепочку | Узлы text-to-image, image-to-video, text-to-video и упаковка workflow |
| Дизайнер / студия | Повторять стабильный стиль и серийные production-процессы | Экспорт workflow одним файлом, шаблоны workshop, управление с разных устройств |
| Администратор платформы | Управлять поставщиками, ценами, пользователями, финансами и модерацией | Admin для Provider / Model / Component / Billing / Moderation |
| Создатель workflow | Превратить production-chain в платный творческий продукт | Публикация в workshop, открытый или закрытый вариант, доход от платных workflow |

### Матрица модулей

| Модуль | Сторона пользователя | Сторона администратора | Ключевые статусы |
|---|---|---|---|
| Provider | Не показывается конечному пользователю | Endpoint, API key, вес, приоритет, синхронизация моделей | `testing`, `enabled`, `disabled`, `failed` |
| Upstream model | Не показывается конечному пользователю | Сырой список моделей, batch mapping, отключение, удаление исходных записей | `available`, `mapped`, `disabled` |
| Platform model | Выбор в Model Lab и workflow-узлах | Capability, цена, модальность, schema, status | `online`, `testing`, `offline` |
| Component node | Перетаскивается на workflow canvas | Привязка platform model и input/output schema | AI-only DAG node |
| Workflow | Создание, запуск, импорт, экспорт, публикация | Просмотр, архивирование, управление | `draft`, `published`, `archived` |
| Playground | Сессии для chat, image, video и multimodal тестов | Статистика стоимости и распределения ошибок | `chat`, `image`, `video`, `multimodal` |
| Workshop | Просмотр, запуск, покупка, оценка, комментарии, жалобы | Обработка жалоб, комментариев и снятие с публикации | `open`, `closed`, `reported` |
| Wallet | Баланс, пополнение, вывод, ledger, заморозки | Подтверждение заказов, вывод средств, аудит | hold, capture, release, partial capture |

### Модель состояний runtime

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: worker picked
  running --> waiting_callback: async provider job
  waiting_callback --> running: poll / callback update
  running --> succeeded: asset stored
  waiting_callback --> succeeded: provider result received
  running --> failed: runtime or provider error
  waiting_callback --> failed: timeout or upstream failure
  queued --> cancelled: user/admin cancel
  running --> cancelled: cancellable task
  succeeded --> [*]
  failed --> [*]
  cancelled --> [*]
```

### Топология развертывания

```mermaid
flowchart TB
  subgraph Browser["Client"]
    SiteApp["site\nReact + Vite"]
    DashApp["dashboard\nReact + Vite"]
    AdminApp["admin\nReact + Vite"]
    MobileApp["mobile-h5 / miniapp\nReact + Taro"]
  end

  subgraph Docker["Docker deployment"]
    NginxSite["nginx: site"]
    NginxDash["nginx: dashboard"]
    NginxAdmin["nginx: admin"]
    NginxMobile["nginx: mobile"]
    Api["api\nNode.js + Express"]
    Mysql["mysql:8"]
    Storage["storage volume / OSS adapter"]
  end

  SiteApp --> NginxSite
  DashApp --> NginxDash
  AdminApp --> NginxAdmin
  MobileApp --> NginxMobile
  DashApp --> Api
  AdminApp --> Api
  MobileApp --> Api
  Api --> Mysql
  Api --> Storage
```

### Принципы дизайна

- Пользовательские сценарии остаются no-code: пользователь выбирает режим, модель, параметры и assets, не работая с provider API.
- Admin-сценарии строятся вокруг выбора: provider, upstream model, platform model и component binding должны использовать selects и batch actions.
- Workflow остается AI-only DAG, без циклов и без преждевременного усложнения low-code контролами.
- Каждый запуск должен быть трассируемым через task, node event, asset, wallet ledger и provider job.
- Ошибки должны быть понятны: frontend toast / modal плюс backend `error_message` и краткое описание upstream response.
- Dashboard и Mobile H5 / Miniapp сохраняют одинаковые пользовательские возможности, но отличаются плотностью интерфейса.

### Roadmap

| Этап | Фокус |
|---|---|
| Alpha | Полный цикл Provider / Model / Component, реальный запуск workflow, рабочие Dashboard / Admin / Mobile |
| Beta | Платный workshop, приглашения, купоны, вывод средств, модерация, цены моделей, batch operations |
| Production | R2 / OSS storage, платежные шлюзы, очередь задач, provider circuit breaking, audit reports, cost monitoring |
| Creator Network | Рынок workflow-шаблонов, страницы авторов, аналитика продуктов, cross-device sharing, distribution tools |
