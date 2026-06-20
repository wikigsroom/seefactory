import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");

function readSource(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function readWorkspaceSource(relativePath: string) {
  return readFileSync(resolve(workspaceRoot, relativePath), "utf8");
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

function assertNotIncludes(source: string, pattern: string, message: string) {
  assert.ok(!source.includes(pattern), message);
}

const adminRoutesSource = readSource("src/routes/admin.routes.ts");
const adminApiSource = readWorkspaceSource("admin/src/lib/api.ts");
const resourcePageSource = readWorkspaceSource("admin/src/pages/ResourcePage.tsx");
const galleryPageSource = readWorkspaceSource("admin/src/pages/GalleryWorksPage.tsx");
const dashboardPageSource = readWorkspaceSource("admin/src/pages/DashboardPage.tsx");

assertIncludes(adminRoutesSource, "async function createQueuedAdminExportTask", "CSV export tasks must be created as queued tasks.");
assertIncludes(adminRoutesSource, "scheduleAdminExportTaskProcessing", "CSV export tasks must schedule background processing.");
assertIncludes(adminRoutesSource, "async function processAdminExportTask", "CSV export tasks must have a background processor.");
assertIncludes(adminRoutesSource, "async function createQueuedDashboardChartExportTask", "Dashboard PNG export must be queued.");
assertIncludes(adminRoutesSource, "scheduleDashboardChartExportTaskProcessing", "Dashboard PNG export must schedule background processing.");
assertIncludes(adminRoutesSource, "async function processDashboardChartExportTask", "Dashboard PNG export must have a background processor.");
assertIncludes(adminRoutesSource, 'status: "queued"', "Export task creation must return queued status.");
assertIncludes(adminRoutesSource, 'task.status = "processing"', "Export processors must mark tasks processing.");
assertIncludes(adminRoutesSource, 'task.status = "success"', "Export processors must mark tasks success.");
assertIncludes(adminRoutesSource, 'task.status = "failed"', "Export processors must preserve failed status.");
assertIncludes(adminRoutesSource, "EXPORT_TASK_NOT_READY", "Download route must reject unfinished export tasks.");
assertIncludes(adminRoutesSource, "EXPORT_TASK_FAILED", "Download route must expose failed export tasks.");
assertIncludes(adminRoutesSource, "resolveDownloadUrl({", "Download route must resolve OSS export files through signed download URLs.");
assertIncludes(adminRoutesSource, "ossKey: task.ossKey", "Download route must pass ExportTask.ossKey into signed download URL resolution.");
assertNotIncludes(adminRoutesSource, "res.redirect(task.fileUrl)", "Download route must not redirect raw stored OSS fileUrl.");
assertIncludes(adminRoutesSource, "created(res, await createQueuedAdminExportTask", "CSV routes must use queued export task creation.");
assertIncludes(adminRoutesSource, "created(res, await createQueuedDashboardChartExportTask", "Dashboard route must use queued PNG export creation.");
assertNotIncludes(adminRoutesSource, "created(res, await createAdminExportTask", "CSV routes must not call synchronous export creation.");
assertNotIncludes(adminRoutesSource, "created(res, await createDashboardChartExportTask", "Dashboard route must not call synchronous PNG export creation.");

assertIncludes(adminApiSource, "export async function waitForExportTask", "Admin API must expose export polling.");
assertIncludes(adminApiSource, "current.status === \"success\"", "Admin API polling must wait for success.");
assertIncludes(adminApiSource, "current.status === \"failed\"", "Admin API polling must stop on failure.");
assertIncludes(adminApiSource, "`/export-tasks/${id}`", "Admin API polling must refresh export task status.");
assertIncludes(adminApiSource, "export async function downloadExportTask", "Admin API must expose a shared export download helper.");
assertIncludes(adminApiSource, "downloadAdminFile(`/export-tasks/${id}/download`, filename)", "Admin API must download export tasks through the authenticated backend download route.");
assertNotIncludes(adminApiSource, "readyTask.fileUrl || `/export-tasks/${id}/download`", "Admin API must not bypass backend signed export downloads with raw fileUrl.");

for (const [label, source] of [
  ["ResourcePage", resourcePageSource],
  ["GalleryWorksPage", galleryPageSource],
  ["DashboardPage", dashboardPageSource]
] as const) {
  assertIncludes(source, "downloadExportTask(task", `${label} must use the shared export task downloader.`);
  assertNotIncludes(source, "downloadAdminFile(task.fileUrl", `${label} must not download a task before polling success.`);
}

assertIncludes(resourcePageSource, '{ label: "排队中", value: "queued" }', "Export task status filters must include queued.");

console.log(JSON.stringify({
  checked: [
    "queued CSV export task creation",
    "queued dashboard PNG export task creation",
    "background export processors",
    "download route unfinished-task guard",
    "download route signed OSS redirect",
    "admin export polling helper",
    "admin export authenticated download route",
    "resource, gallery and dashboard export polling usage",
    "export task queued status filter"
  ]
}, null, 2));
