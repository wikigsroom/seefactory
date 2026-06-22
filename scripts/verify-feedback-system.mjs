import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

const packageSource = readSource("package.json");
const mainSource = readSource("src/main.tsx");
const adminStateSource = readSource("src/components/AdminState.tsx");
const feedbackSource = readSource("src/components/FeedbackProvider.tsx");
const dataTableSource = readSource("src/components/DataTable.tsx");
const dashboardSource = readSource("src/pages/DashboardPage.tsx");
const paymentAcquiringSource = readSource("src/pages/PaymentAcquiringPage.tsx");
const loginSource = readSource("src/pages/LoginPage.tsx");
const resourceSource = readSource("src/pages/ResourcePage.tsx");
const gallerySource = readSource("src/pages/GalleryWorksPage.tsx");
const settingsSource = readSource("src/pages/SettingsPage.tsx");
const appConfigSource = readSource("src/pages/AppConfigPage.tsx");

for (const exportName of ["PageLoading", "EmptyState", "ErrorState", "InlineNotice", "LoadingOverlay"]) {
  assertIncludes(adminStateSource, `export function ${exportName}`, `AdminState must export ${exportName}.`);
}
for (const pattern of ["Loader2", "AlertTriangle", "Inbox", "role=\"status\"", "aria-live=\"polite\""]) {
  assertIncludes(adminStateSource, pattern, `AdminState must include ${pattern}.`);
}

assertIncludes(mainSource, "<FeedbackProvider>", "Admin app must wrap routes in FeedbackProvider.");
assertIncludes(feedbackSource, "role={toast.variant === \"danger\" ? \"alert\" : \"status\"}", "Toasts must expose alert/status roles.");
assertIncludes(feedbackSource, "window.setTimeout", "Toasts must auto dismiss.");
assertIncludes(feedbackSource, "dismiss", "Toasts must support manual dismiss.");

for (const pattern of ["loading?: boolean", "refreshing?: boolean", "errorText?: string", "emptyText?: string", "Skeleton", "RefreshCw", "animate-spin"]) {
  assertIncludes(dataTableSource, pattern, `DataTable must include ${pattern}.`);
}

for (const pattern of [
  "PageLoading",
  "ErrorState",
  "InlineNotice",
  "firstLoad",
  "summaryUnavailable",
  "chartsUnavailable",
  "fullError",
  "summaryQuery.refetch",
  "chartsQuery.refetch",
  "exportingChart",
  "notify({"
]) {
  assertIncludes(dashboardSource, pattern, `Dashboard feedback flow must include ${pattern}.`);
}

for (const pattern of [
  "PageLoading",
  "ErrorState",
  "InlineNotice",
  "loadError",
  "setLoadError",
  "notify({ title: \"收单配置加载失败\"",
  "disabled={loading || saving}",
  "saving ? \"保存中\""
]) {
  assertIncludes(paymentAcquiringSource, pattern, `Payment acquiring feedback flow must include ${pattern}.`);
}

for (const pattern of ["const [loading, setLoading]", "setError", "Loader2", "animate-spin", "disabled={loading}"]) {
  assertIncludes(loginSource, pattern, `Login feedback flow must include ${pattern}.`);
}

for (const pattern of [
  "DataTable",
  "loading={query.isLoading}",
  "refreshing={query.isFetching && !query.isLoading}",
  "errorText={query.isError",
  "notify({ title: \"保存失败\"",
  "actionLoadingKey",
  "bulkActionKey",
  "exportingKey",
  "ResourceFormModal",
  "DetailModal",
  "CreditAdjustModal",
  "EconomyRulesPanel",
  "fieldErrors"
]) {
  assertIncludes(resourceSource, pattern, `Resource page feedback flow must include ${pattern}.`);
}

for (const pattern of [
  "DataTable",
  "loading={query.isLoading}",
  "errorText={query.isError",
  "detailLoadingId",
  "actionKey",
  "notify({ title: \"操作失败\"",
  "DetailModal"
]) {
  assertIncludes(gallerySource, pattern, `Gallery works feedback flow must include ${pattern}.`);
}

for (const pattern of [
  "DataTable",
  "loading={adminsQuery.isLoading}",
  "notify({ title: \"保存失败\"",
  "saving ? \"保存中\"",
  "formOpen",
  "feedback"
]) {
  assertIncludes(settingsSource, pattern, `Settings feedback flow must include ${pattern}.`);
}

for (const pattern of [
  "useFeedback",
  "previewing",
  "importing",
  "预览失败",
  "导入失败",
  "初始配置已导入",
  "savingBrandHome",
  "brandHomeQuery",
  "品牌首页配置加载失败",
  "品牌首页配置保存失败",
  "brandHomeQuery.refetch",
  "savingFeatureKey",
  "featureQuery",
  "运行开关加载失败",
  "运行开关保存失败",
  "featureQuery.refetch",
  "savingWorkflowPolicy",
  "workflowPolicyQuery",
  "Workflow 发布策略加载失败",
  "Workflow 发布策略保存失败",
  "workflowPolicyQuery.refetch",
  "savingCustomer",
  "customerQuery",
  "客服配置加载失败",
  "客服配置保存失败",
  "customerQuery.refetch",
  "savingFaq",
  "faqQuery",
  "FAQ 配置加载失败",
  "FAQ 配置保存失败",
  "faqQuery.refetch",
  "savingLegal",
  "legalQuery",
  "法务主体配置加载失败",
  "法务主体配置保存失败",
  "legalQuery.refetch"
]) {
  assertIncludes(appConfigSource, pattern, `App config feedback flow must include ${pattern}.`);
}

assertIncludes(packageSource, "\"verify:feedback-system\"", "Admin package verify must include feedback system checker.");

console.log(JSON.stringify({
  checked: [
    "admin state component exports",
    "global toast provider",
    "data table loading/error/empty states",
    "dashboard page loading/error/notice states",
    "payment acquiring page loading/error/notice states",
    "login button loading and error feedback",
    "resource page action loading, modals and field errors",
    "gallery page table and action feedback",
    "settings page form and table feedback",
    "app config preview/import feedback",
    "app config brand home loading/error feedback",
    "app config feature switch loading/error feedback",
    "app config workflow policy loading/error feedback",
    "app config customer service loading/error feedback",
    "app config faq loading/error feedback",
    "app config legal operator loading/error feedback",
    "admin verify script registration"
  ]
}, null, 2));
