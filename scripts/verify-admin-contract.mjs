import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const adminRoot = resolve(scriptDir, "..");

function readSource(relativePath) {
  return readFileSync(resolve(adminRoot, relativePath), "utf8");
}

function assertIncludes(source, pattern, message) {
  assert.ok(source.includes(pattern), message);
}

function assertNotIncludes(source, pattern, message) {
  assert.ok(!source.includes(pattern), message);
}

function assertIncludesAll(source, label, patterns) {
  for (const pattern of patterns) {
    assertIncludes(source, pattern, `${label} must include ${pattern}.`);
  }
}

const packageSource = readSource("package.json");
const envExampleSource = readSource(".env.example");
const appSource = readSource("src/App.tsx");
const shellSource = readSource("src/components/AdminShell.tsx");
const dataTableSource = readSource("src/components/DataTable.tsx");
const detailModalSource = readSource("src/components/DetailModal.tsx");
const navigationSource = readSource("src/data/navigation.ts");
const authStoreSource = readSource("src/lib/authStore.ts");
const apiSource = readSource("src/lib/api.ts");
const textSanitizerSource = readSource("src/lib/textSanitizer.ts");
const loginSource = readSource("src/pages/LoginPage.tsx");
const resourcePageSource = readSource("src/pages/ResourcePage.tsx");
const paymentAcquiringSource = readSource("src/pages/PaymentAcquiringPage.tsx");
const appConfigSource = readSource("src/pages/AppConfigPage.tsx");
const dashboardSource = readSource("src/pages/DashboardPage.tsx");
const settingsSource = readSource("src/pages/SettingsPage.tsx");

assertIncludesAll(packageSource, "package.json stack contract", [
  "\"react\"",
  "\"vite\"",
  "\"@vitejs/plugin-react\"",
  "\"lucide-react\"",
  "\"react-router-dom\"",
  "\"zustand\"",
  "\"class-variance-authority\"",
  "\"tailwind-merge\"",
  "\"build:prod\"",
  "\"verify:admin-contract\"",
  "\"verify:env-example\"",
  "\"verify:production-api\"",
  "pnpm build:prod && pnpm verify:admin-contract && pnpm verify:env-example && pnpm verify:payment-admin-workflow && pnpm verify:feedback-system && pnpm verify:production-api"
]);

assert.ok(existsSync(resolve(adminRoot, ".env.example")), "Admin must provide .env.example for independent deployment.");
assertIncludesAll(envExampleSource, "Admin env example contract", [
  "VITE_API_BASE=http://127.0.0.1:10087/api/v1/admin",
  "VITE_ADMIN_CLIENT_VERSION=0.1.0"
]);

assertIncludesAll(appSource, "App route contract", [
  "function Protected()",
  "<Navigate to=\"/login\" replace />",
  "<AdminShell />",
  "path=\"/dashboard\"",
  "path=\"/gallery-works\"",
  "path=\"/app-configs\"",
  "path=\"/settings\"",
  "path=\"/payment/acquiring-setting\"",
  "resourceOverride=\"payment/crypto-orders\"",
  "resourceOverride=\"payment/telegram-stars-orders\"",
  "path=\"/:resource\""
]);

for (const path of [
  "/dashboard",
  "/users",
  "/auth-identities",
  "/tools",
  "/tool-categories",
  "/prompt-cases",
  "/generation-tasks",
  "/assets",
  "/works",
  "/gallery-works",
  "/credit-rules",
  "/credit-transactions",
  "/recharge-settings",
  "/payment-orders",
  "/payment/crypto-orders",
  "/payment/telegram-stars-orders",
  "/payment-providers",
  "/payment/acquiring-setting",
  "/crypto-acquiring-settings",
  "/newapi-providers",
  "/providers",
  "/provider-models",
  "/models",
  "/components",
  "/provider-jobs",
  "/agents",
  "/agent-relations",
  "/commission-records",
  "/agreements",
  "/app-configs",
  "/audit-logs",
  "/export-tasks",
  "/settings"
]) {
  assertIncludes(navigationSource, `path: "${path}"`, `Navigation must expose ${path}.`);
}

assertIncludesAll(shellSource, "AdminShell layout contract", [
  "Sidebar className=\"hidden lg:flex\"",
  "className=\"lg:hidden\"",
  "drawerOpen",
  "role=\"dialog\"",
  "aria-modal=\"true\"",
  "navigationGroups.map",
  "openGroups",
  "toggleGroup",
  "aria-expanded={openGroups.has(group.label)}",
  "ChevronDown",
  "NavLink",
  "BrandLockup",
  "logoUrl",
  "sticky top-0 h-screen w-64",
  "max-w-80",
  "document.body.style.overflow = \"hidden\""
]);

assertIncludesAll(navigationSource, "Admin grouped navigation contract", [
  "export const navigationGroups",
  "label: \"工作台\"",
  "label: \"用户与身份\"",
  "label: \"创作运营\"",
  "label: \"模型接入\"",
  "label: \"交易与钱包\"",
  "label: \"代理分销\"",
  "label: \"配置与审计\"",
  "navigationGroups.flatMap"
]);

assertIncludesAll(authStoreSource, "admin auth storage contract", [
  "seeFactoryAdminToken",
  "seeFactoryAdminRefreshToken",
  "seeFactoryAdminUser",
  "localStorage.getItem",
  "localStorage.setItem",
  "localStorage.removeItem"
]);

assertIncludesAll(apiSource, "admin api contract", [
  "VITE_API_BASE",
  "VITE_ADMIN_CLIENT_VERSION",
  "ADMIN_CLIENT_VERSION",
  ".replace(/\\/$/, \"\")",
  "\"x-admin-client-version\": ADMIN_CLIENT_VERSION",
  "authorization: `Bearer ${token}`",
  "refreshAdminAuth",
  "TOKEN_INVALID",
  "AUTH_REQUIRED",
  "fieldErrors",
  "downloadAdminFile",
  "resolveAdminUrl"
]);

assertIncludesAll(dataTableSource, "DataTable workflow contract", [
  "selectable?: boolean",
  "selectedIds?: string[]",
  "toggleAll",
  "toggleOne",
  "sortBy?: string",
  "onSortChange",
  "pagination?:",
  "onPageSizeChange",
  "hidden overflow-x-auto md:block",
  "space-y-3 p-3 md:hidden",
  "Skeleton",
  "RefreshCw"
]);

assertIncludesAll(resourcePageSource, "ResourcePage list workflow contract", [
  "buildListParams",
  "keyword.trim()",
  "statusFilter",
  "enabledFilter",
  "dateFrom",
  "dateTo",
  "includeDeleted",
  "buildExportFilters",
  "exportRows(\"filtered\")",
  "exportRows(\"selected\", selectedIds)",
  "exportRows(\"all\")",
  "const runBulkAction = async (action: \"delete\" | \"restore\")",
  "`/${resource}/batch-${action}`",
  "const actionKey = action === \"delete\" ? \"bulk-delete\" : \"bulk-restore\"",
  "selectedIds",
  "pagination={{",
  "onPageSizeChange: setPageSize",
  "ResourceFormModal",
  "DetailModal",
  "fieldErrors"
]);

assertIncludesAll(resourcePageSource, "ResourcePage placeholder contract", [
  "resourceKeywordPlaceholders",
  "resourceFieldPlaceholders",
  "function keywordPlaceholder",
  "function fieldPlaceholder",
  "keywordPlaceholder(resource)",
  "placeholder={placeholder}",
  "填写唯一供应方标识，例如 newapi-main",
  "填写参考仓库价格字段，单位为分，例如 700",
  "填写结构配置 JSON，需包含 protocol、nodeType、capabilityKey 和 upstreamModelName",
  "aria-label=\"开始日期\"",
  "aria-label=\"结束日期\""
]);

assertIncludesAll(resourcePageSource, "Model provider workflow contract", [
  "const modelAccessResources = new Set",
  "function ModelAccessPanel",
  "模型接入流程",
  "新增 provider 后先测试连接，再同步上游模型",
  "to={`/${step.resource}`}",
  "{ key: \"providerKey\", label: \"供应方标识\" }",
  "{ key: \"endpointBaseUrl\", label: \"接口地址\" }",
  "{ key: \"priceCents\", label: \"价格（分）\", type: \"number\" }",
  "{ key: \"provider\", label: \"供应方\", type: \"select\", source: \"providers\" }",
  "function providerModelFormValue",
  "protocol: \"QuantumNous/new-api-compatible\"",
  "row.status === \"disabled\" ? \"offline\" : \"online\"",
  "const mappingKeys = [\"modelKey\", \"name\", \"nodeType\", \"capabilityKey\", \"modality\", \"priceCents\", \"latencyMs\", \"publicName\", \"publicVisible\", \"publicEnabled\", \"qualityLabel\", \"publicSort\", \"schema\"]",
  "cleaned.status = \"online\""
]);

assertIncludesAll(resourcePageSource, "Provider endpoint routing audit contract", [
  "function modelEndpointTypes",
  "function modelRoutingSummary",
  "supported_endpoint_types",
  "supportedEndpointTypes",
  "selectedEndpointType",
  "selectedEndpoint",
  "protocolRoute",
  "mediaChatAdapter",
  "endpointMetadataPresent",
  "endpointMetadataSource",
  "endpointRoutable",
  'key: "endpointRouting", label: "端点路由"'
]);

assertIncludesAll(resourcePageSource, "Generation core admin contract", [
  '"generation-quotes"',
  '{ key: "publicName", label: "用户端渠道名称"',
  '{ key: "publicEnabled", label: "用户端可选", type: "boolean" }',
  '{ key: "qualityLabel", label: "质量标签"',
  '{ key: "pricingVersion", label: "价格版本", type: "number", readOnly: true',
  'if (resource === "generation-quotes")'
]);
assertIncludesAll(navigationSource, "Generation quote navigation contract", [
  '{ label: "生成报价", path: "/generation-quotes"',
  '"generation-quotes": "生成报价"'
]);

assertIncludesAll(resourcePageSource, "Resource form select controls contract", [
  "type FieldSourceKey =",
  "| \"users\"",
  "| \"tools\"",
  "| \"tool-categories\"",
  "| \"providers\"",
  "| \"provider-models\"",
  "| \"models\"",
  "| \"components\"",
  "| \"agents\"",
  "| \"workflows\"",
  "| \"workflow-versions\"",
  "| \"case-contents\"",
  "| \"workflow-purchases\"",
  "| \"workflow-runs\"",
  "| \"generation-tasks\"",
  "| \"works\"",
  "type?: \"text\" | \"number\" | \"boolean\" | \"textarea\" | \"json\" | \"array\" | \"select\" | \"multi-select\"",
  "const toolFieldOptions",
  "{ label: \"分辨率\", value: \"resolution\" }",
  "{ key: \"fields\", label: \"字段\", type: \"multi-select\", options: toolFieldOptions",
  "ratioResolutionMap",
  "allowedInLinear",
  "allowedPublishModes",
  "videoQualityOptions",
  "已上线平台模型modelKey",
  "async function fetchResourceSelectOptions()",
  "apiRequest<Paged<Row>>(\"/providers?page=1&pageSize=200&includeDeleted=false&sortBy=priority&sortOrder=asc\")",
  "apiRequest<Paged<Row>>(\"/provider-models?page=1&pageSize=500&includeDeleted=false&sortBy=upstreamModelName&sortOrder=asc\")",
  "apiRequest<Paged<Row>>(\"/models?page=1&pageSize=500&includeDeleted=false&sortBy=modelKey&sortOrder=asc\")",
  "{ key: \"userId\", label: \"用户\", type: \"select\", source: \"users\" }",
  "{ key: \"toolKey\", label: \"工具\", type: \"select\", source: \"tools\" }",
  "{ key: \"clientRuntimeScope\", label: \"运行端范围\", type: \"multi-select\", options: clientRuntimeOptions }",
  "{ key: \"modelKey\", label: \"绑定模型\", type: \"select\", source: \"models\" }",
  "{ key: \"upstreamModelName\", label: \"上游模型\", type: \"select\", source: \"provider-models\" }",
  "{ key: \"nodeType\", label: \"基础节点类型\", type: \"select\", options: nodeTypeOptions }",
  "{ key: \"modelKey\", label: \"模型标识\", readOnly: true",
  "field.type === \"select\"",
  "field.type === \"multi-select\"",
  "toggleMultiOption",
  "safeModelKey(`${provider}.${upstreamModelName}`)",
  "const agentOptionsQuery = useQuery({",
  "选择新的代理身份",
  "请选择新的代理"
]);

assertIncludesAll(resourcePageSource, "Provider model batch mapping contract", [
  "const [batchMapping, setBatchMapping] = useState(false)",
  "const batchMapProviderModels = async () =>",
  "\"/provider-models/batch-map\"",
  "ids: selectedIds",
  "status: \"online\"",
  "已批量映射上游模型",
  "批量映射失败",
  "resource === \"provider-models\"",
  "onClick={batchMapProviderModels}",
  "批量映射"
]);

assertIncludesAll(textSanitizerSource, "Admin mojibake sanitizer contract", [
  "export function looksBrokenText",
  "mojibakeFragments",
  "text.includes(\"\\uFFFD\")",
  "/\\?{3,}/",
  "内容编码异常",
  "export function sanitizeAdminText",
  "export function sanitizeAdminValue",
  "export function stringifyAdminValue"
]);
assertIncludesAll(dataTableSource, "DataTable text sanitizer contract", [
  "sanitizeAdminText(row[column.key])"
]);
assertIncludesAll(detailModalSource, "DetailModal text sanitizer contract", [
  "sanitizeAdminText(value)",
  "stringifyAdminValue(value)",
  "const jsonText = stringifyAdminValue(data)"
]);

assertIncludesAll(resourcePageSource, "Resource row id contract", [
  "function idText(value: unknown)",
  "candidate.$oid",
  "candidate.toHexString",
  "text !== \"[object Object]\"",
  "return idText(row.id) || idText(row._id)"
]);

assertIncludesAll(resourcePageSource, "ResourcePage operational contract", [
  "const noCreateResources = new Set",
  "\"gallery-works\"",
  "{ key: \"galleryTitle\", label: \"广场标题\" }",
  "{ key: \"gallerySummary\", label: \"广场摘要\", type: \"textarea\" }",
  "{ key: \"galleryFeatured\", label: \"精选\", type: \"boolean\" }",
  "{ key: \"gallerySort\", label: \"排序\", type: \"number\" }",
  "{ key: \"downloadEnabled\", label: \"允许下载\", type: \"boolean\" }",
  "runAction(`/gallery-works/${id}/feature`, \"已设为精选\")",
  "runAction(`/gallery-works/${id}/unfeature`, \"已取消精选\")",
  "runAction(`/gallery-works/${id}/hide`, \"作品已隐藏\")",
  "runAction(`/gallery-works/${id}/restore`, \"作品已恢复公开\")",
  "const isCaseContent = resource === \"case-contents\"",
  "runAction(`/case-contents/${id}/feature`, \"统一案例已设为精选\")",
  "runAction(`/case-contents/${id}/unfeature`, \"统一案例已取消精选\")",
  "runAction(`/case-contents/${id}/hide`, \"统一案例已隐藏\")",
  "runAction(`/case-contents/${id}/list`, \"统一案例已恢复公开\")",
  "runAction(`/case-contents/${id}/disable`, \"统一案例已禁用\")",
  "\"payment-providers\"",
  "runAction(`/payment-providers/${id}/test`, \"",
  "\"newapi-providers\"",
  "runAction(`/newapi-providers/${id}/test`, \"",
  "runAction(`/newapi-providers/${id}/test-model`, \"",
  "runAction(`/payment/crypto-orders/${id}/sync`, \"",
  "runAction(`/payment/telegram-stars-orders/${id}/sync`, \"",
  "runAction(`/payment-orders/${id}/mark-paid`, \"",
  "runAction(`/payment-orders/${id}/close`, \"",
  "runAction(`/payment-orders/${id}/mark-failed`, \"",
  "runAction(\"/commission-records/settle-due\", \"到期佣金已结算\")",
  "结算到期",
  "{ key: \"settleAt\", label: \"应结算时间\"",
  "{ key: \"settledAt\", label: \"实际结算\"",
  "CreditAdjustModal",
  "EconomyRulesPanel",
  "stripFixedPointRateFromConfig",
  "\"wallet-withdrawals\""
]);

assertIncludesAll(paymentAcquiringSource, "Payment acquiring contract", [
  "chainOptions",
  "USDTTRC",
  "USDCBASE",
  "USDTTON",
  "updateChain",
  "updateToken",
  "bridgeCurrency",
  "receiveAddress",
  "active",
  "enabled",
  "/payment/acquiring-setting",
  "PageLoading",
  "ErrorState",
  "InlineNotice",
  "placeholder=\"选择入账链和代币后自动生成\"",
  "placeholder=\"填写平台最终收款地址，例如 TRON USDT 收款地址\"",
  "placeholder=\"填写内部备注，例如 主收单线路、备用线路、限额或维护说明\""
]);

assertIncludesAll(loginSource, "Login placeholder contract", [
  "placeholder=\"请输入管理员账号，例如 admin@seefactory.ai\"",
  "placeholder=\"请输入管理员密码\""
]);

assertIncludesAll(settingsSource, "Settings admin placeholder contract", [
  "placeholder=\"填写管理员登录账号，例如 ops@seefactory.ai\"",
  "placeholder=\"填写后台显示昵称，例如 运营管理员\"",
  "placeholder=\"可选：填写联系邮箱，例如 ops@seefactory.ai\"",
  "placeholder={editing ? \"留空则保留当前密码\" : \"设置至少 8 位的登录密码\"}"
]);

assertIncludesAll(appConfigSource, "bootstrap config contract", [
  "/bootstrap-configs/preview",
  "/bootstrap-configs/import",
  "previewing",
  "importing",
  "ResourcePage",
  "resourceOverride=\"app-configs\""
]);

assertIncludesAll(appConfigSource, "app config brand home panel", [
  "BRAND_HOME_INPUT_FIELDS",
  "BRAND_HOME_CONFIG_KEYS",
  "brand.name",
  "brand.logoUrl",
  "brand.faviconUrl",
  "home.videoUrl",
  "home.posterUrl",
  "/home-bg.mp4",
  "/home-bg-poster.jpg",
  "支持站点静态路径",
  "home.fallbackMode",
  "home.videoFixed",
  "home.videoMuted",
  "home.videoLoop",
  "home.overlayOpacity",
  "home.mainCardOpacity",
  "BRAND_HOME_TOGGLE_FIELDS",
  "saveBrandHomeConfig",
  "/app-configs?page=1&pageSize=50&keyword=brand.",
  "/app-configs?page=1&pageSize=50&keyword=home.",
  "品牌与首页视觉",
  "用户端 /app/config",
  "BrandHomePreviewItem"
]);

assertIncludesAll(appConfigSource, "app config feature switch panel", [
  "FEATURE_SWITCHES",
  "feature.generationEnabled",
  "feature.galleryEnabled",
  "feature.rechargeEnabled",
  "feature.agentEnabled",
  "toggleFeature",
  "/app-configs?page=1&pageSize=50&keyword=feature.",
  "apiRequest<Paged<AppConfigRow>>",
  "运行开关",
  "后台服务端也会同步拦截"
]);

assertIncludesAll(appConfigSource, "app config workflow publish policy panel", [
  "WORKFLOW_POLICY_FIELDS",
  "WORKFLOW_POLICY_CONFIG_KEYS",
  "EMPTY_WORKFLOW_POLICY_DRAFT",
  "workflow.priceMinPoints",
  "workflow.priceMaxPoints",
  "workflow.trialLimitMaxPerUser",
  "workflow.commissionRate",
  "workflow.maxGraphNodes",
  "workflow.maxGraphModelNodes",
  "workflow.maxLinearSteps",
  "workflow.maxLinearModelNodes",
  "workflow.maxConcurrentRunsPerUser",
  "workflow.runTimeoutMinutes",
  "workflow.nodeRetryMax",
  "workflow.publishMaxPerDay",
  "workflow.publishMaxTotal",
  "workflow.publishLimitPolicyRef",
  "发布数量限制",
  "rowsToWorkflowPolicyDraft",
  "normalizeWorkflowPolicyDraft",
  "workflowPolicyQuery",
  "saveWorkflowPolicyConfig",
  "/app-configs?page=1&pageSize=80&keyword=workflow.",
  "Workflow 发布策略",
  "保存策略",
  "策略生效预览",
  "WorkflowPolicyPreviewItem"
]);

assertIncludesAll(appConfigSource, "app config customer service panel", [
  "CUSTOMER_CONFIG_FIELDS",
  "customer.wechat",
  "customer.telegram",
  "customer.email",
  "customer.qrCodeUrl",
  "customer.note",
  "customerDraft",
  "saveCustomerConfig",
  "/app-configs?page=1&pageSize=50&keyword=customer.",
  "客服配置",
  "用户端客服弹窗",
  "ContactPreview"
]);

assertIncludesAll(appConfigSource, "app config faq panel", [
  "type FaqDraftItem",
  "DEFAULT_FAQ_DRAFT",
  "EMPTY_FAQ_ITEM",
  "rowsToFaqDraft",
  "normalizeFaqDraft",
  "faq.items",
  "faqDraft",
  "faqQuery",
  "saveFaqConfig",
  "addFaqItem",
  "removeFaqItem",
  "moveFaqItem",
  "/app-configs?page=1&pageSize=50&keyword=faq.",
  "帮助中心 FAQ",
  "常见问题配置",
  "保存 FAQ",
  "新增问答",
  "Dashboard 帮助中心会读取 /faqs"
]);

assertIncludesAll(appConfigSource, "app config legal operator panel", [
  "LEGAL_CONFIG_FIELDS",
  "legal.operatorName",
  "legal.contactEmail",
  "legal.contactAddress",
  "legal.jurisdiction",
  "legalDraft",
  "saveLegalConfig",
  "/app-configs?page=1&pageSize=50&keyword=legal.",
  "法务主体",
  "协议正文仍通过",
  "LegalPreviewItem"
]);

assertIncludesAll(dashboardSource, "dashboard contract", [
  "/dashboard/summary",
  "/dashboard/charts?days=7",
  "/dashboard/charts/export-png",
  "downloadTrendPng",
  "exportingChart",
  "PageLoading",
  "ErrorState",
  "InlineNotice"
]);

const forbiddenNavigationSurface = `${navigationSource}\n${appSource}`;
for (const forbidden of [
  "/refund",
  "refunds",
  "Refund",
  "agent-withdrawals",
  "agent/withdraw",
  "agentWithdrawal"
]) {
  assertNotIncludes(forbiddenNavigationSurface, forbidden, `Admin navigation/routes must not expose ${forbidden}.`);
}

console.log(JSON.stringify({
  checked: [
    "React/Vite/shadcn-style dependency contract",
    "Admin env example deployment contract",
    "protected admin routing",
    "full left navigation resource coverage",
    "desktop sidebar and mobile drawer",
    "collapsible grouped sidebar",
    "logo and localStorage admin auth",
    "token refresh and export download API helpers",
    "table selection, sorting, pagination and mobile cards",
    "keyword/status/enabled/date/deleted filters",
    "filtered/selected/all CSV export actions",
    "batch soft delete and restore actions",
    "generic create/edit/detail form workflow",
    "admin placeholder guidance coverage",
    "model provider workflow contract",
    "resource form select controls contract",
    "provider model batch mapping",
    "admin mojibake sanitizer",
    "resource row id normalization",
    "gallery works dedicated action UI and no generic create/delete",
    "payment provider and NewAPI test actions",
    "payment order manual status actions",
    "crypto/stars order sync actions",
    "withdrawal history read-only workflow",
    "commission due settlement action",
    "payment acquiring chain/token configuration",
    "bootstrap config preview/import",
    "app config brand home panel",
    "app config feature switch panel",
    "app config workflow publish policy panel",
    "app config customer service panel",
    "app config faq panel",
    "app config legal operator panel",
    "dashboard chart PNG export",
    "no refund or agent withdrawal navigation"
  ]
}, null, 2));
