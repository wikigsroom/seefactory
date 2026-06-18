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
