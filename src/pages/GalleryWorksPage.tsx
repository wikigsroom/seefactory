import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Eye, EyeOff, Star } from "lucide-react";
import { apiRequest, downloadExportTask, type ExportTask, type Paged } from "../lib/api";
import { formatDate } from "../lib/utils";
import { DataTable } from "../components/DataTable";
import { DetailModal } from "../components/DetailModal";
import { useFeedback } from "../components/FeedbackProvider";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";

type GalleryWork = {
  id: string;
  _id?: string;
  galleryTitle?: string;
  title?: string;
  toolKey?: string;
  galleryStatus?: string;
  galleryFeatured?: boolean;
  downloadEnabled?: boolean;
  viewCount?: number;
  galleryPublishedAt?: string;
};

function rowId(row: GalleryWork) {
  return String(row.id || row._id || "");
}

function errorMessage(error: unknown, fallback = "操作失败，请稍后再试") {
  return error instanceof Error ? error.message : fallback;
}

export function GalleryWorksPage() {
  const { notify } = useFeedback();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [galleryStatus, setGalleryStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortBy, setSortBy] = useState("galleryPublishedAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exportingKey, setExportingKey] = useState("");
  const [actionKey, setActionKey] = useState("");
  const [detailRow, setDetailRow] = useState<Record<string, unknown> | null>(null);
  const [detailLoadingId, setDetailLoadingId] = useState("");

  const buildListParams = () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      includeDeleted: "false",
      sortBy,
      sortOrder
    });
    if (galleryStatus) params.set("galleryStatus", galleryStatus);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    return params;
  };

  const query = useQuery({
    queryKey: ["gallery-works", page, pageSize, galleryStatus, dateFrom, dateTo, sortBy, sortOrder],
    queryFn: () => apiRequest<Paged<GalleryWork>>(`/gallery-works?${buildListParams().toString()}`)
  });

  const runAction = async (id: string, action: "feature" | "unfeature" | "hide" | "restore") => {
    const key = `${id}:${action}`;
    const actionCopy = {
      feature: "已设为精选",
      unfeature: "已取消精选",
      hide: "已隐藏作品",
      restore: "已恢复作品"
    };
    setActionKey(key);
    try {
      await apiRequest(`/gallery-works/${id}/${action}`, { method: "POST" });
      await query.refetch();
      notify({ title: actionCopy[action], variant: "success" });
    } catch (error) {
      notify({ title: "操作失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setActionKey("");
    }
  };

  const openDetail = async (row: GalleryWork) => {
    const id = rowId(row);
    setDetailLoadingId(id);
    try {
      const detail = await apiRequest<Record<string, unknown>>(`/gallery-works/${id}`);
      setDetailRow(detail || row);
    } catch (error) {
      setDetailRow(row as Record<string, unknown>);
      notify({ title: "详情加载失败", description: `${errorMessage(error)}，已使用列表数据展示。`, variant: "warning" });
    } finally {
      setDetailLoadingId("");
    }
  };

  const exportRows = async (mode: "filtered" | "selected" | "all", ids?: string[]) => {
    setExportingKey(mode);
    try {
      const task = await apiRequest<ExportTask>("/export-tasks", {
        method: "POST",
        body: JSON.stringify({
          module: "gallery-works",
          filters: mode === "filtered" ? {
            includeDeleted: "false",
            galleryStatus: galleryStatus || undefined,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
            sortBy,
            sortOrder
          } : {},
          ids: mode === "selected" && ids?.length ? ids : undefined
        })
      });
      const readyTask = await downloadExportTask(task, "seefactory-gallery-works.csv");
      task.totalRows = readyTask.totalRows;
      notify({ title: "CSV 已导出", description: `共 ${task.totalRows || 0} 行。`, variant: "success" });
    } catch (error) {
      notify({ title: "导出失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setExportingKey("");
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <h1 className="text-2xl font-semibold">作品广场</h1>
            <p className="mt-1 text-sm text-admin-muted">精选、排序、隐藏和下载权限控制。</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
            <select
              className="focus-ring h-10 rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
              value={galleryStatus}
              onChange={(event) => {
                setGalleryStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">全部状态</option>
              <option value="published">已公开</option>
              <option value="hidden">已隐藏</option>
            </select>
            <input
              className="focus-ring h-10 rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
              type="date"
              value={dateFrom}
              aria-label="开始日期"
              onChange={(event) => {
                setDateFrom(event.target.value);
                setPage(1);
              }}
            />
            <input
              className="focus-ring h-10 rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
              type="date"
              value={dateTo}
              aria-label="结束日期"
              onChange={(event) => {
                setDateTo(event.target.value);
                setPage(1);
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setGalleryStatus("");
                setDateFrom("");
                setDateTo("");
                setSortBy("galleryPublishedAt");
                setSortOrder("desc");
                setPage(1);
              }}
            >
              清空筛选
            </Button>
          </div>
        </div>
      </div>
      <DataTable
        title="公开作品"
        rows={query.data?.list}
        loading={query.isLoading}
        refreshing={query.isFetching && !query.isLoading}
        errorText={query.isError ? errorMessage(query.error, "作品广场加载失败") : ""}
        onRefresh={() => query.refetch()}
        selectable
        selectedIds={selectedIds}
        onSelectedIdsChange={setSelectedIds}
        rowId={rowId}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(nextSortBy, nextSortOrder) => {
          setSortBy(nextSortBy);
          setSortOrder(nextSortOrder);
          setPage(1);
        }}
        pagination={{
          page: query.data?.page || page,
          pageSize: query.data?.pageSize || pageSize,
          total: query.data?.total || 0,
          hasMore: query.data?.hasMore,
          onPageChange: setPage,
          onPageSizeChange: setPageSize
        }}
        headerActions={
          <>
            <Button variant="secondary" size="sm" disabled={Boolean(exportingKey)} onClick={() => exportRows("filtered")}>
              {exportingKey === "filtered" ? "导出中" : "导出筛选"}
            </Button>
            <Button variant="ghost" size="sm" disabled={!selectedIds.length || Boolean(exportingKey)} onClick={() => exportRows("selected", selectedIds)}>
              {exportingKey === "selected" ? "导出中" : "导出已选"}
            </Button>
            <Button variant="ghost" size="sm" disabled={Boolean(exportingKey)} onClick={() => exportRows("all")}>
              {exportingKey === "all" ? "导出中" : "导出全量"}
            </Button>
          </>
        }
        columns={[
          { key: "galleryTitle", label: "标题", sortable: true, render: (row) => row.galleryTitle || row.title || "-" },
          { key: "toolKey", label: "工具", sortable: true },
          { key: "galleryStatus", label: "状态", sortable: true, render: (row) => <Badge variant={row.galleryStatus === "hidden" ? "danger" : "success"}>{row.galleryStatus || "-"}</Badge> },
          { key: "galleryFeatured", label: "精选", sortable: true, render: (row) => <Badge variant={row.galleryFeatured ? "info" : "warning"}>{row.galleryFeatured ? "是" : "否"}</Badge> },
          { key: "downloadEnabled", label: "下载", sortable: true, render: (row) => <Badge variant={row.downloadEnabled ? "success" : "warning"}>{row.downloadEnabled ? "允许" : "关闭"}</Badge> },
          { key: "viewCount", label: "浏览", sortable: true },
          { key: "galleryPublishedAt", label: "发布时间", sortable: true, render: (row) => formatDate(row.galleryPublishedAt) }
        ]}
        actions={(row) => (
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={detailLoadingId === rowId(row)}
              onClick={() => openDetail(row)}
            >
              <Eye size={14} />
              {detailLoadingId === rowId(row) ? "加载" : "详情"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={actionKey === `${rowId(row)}:${row.galleryFeatured ? "unfeature" : "feature"}`}
              onClick={() => runAction(rowId(row), row.galleryFeatured ? "unfeature" : "feature")}
            >
              <Star size={14} />
              {actionKey === `${rowId(row)}:${row.galleryFeatured ? "unfeature" : "feature"}` ? "处理中" : row.galleryFeatured ? "取消精选" : "设为精选"}
            </Button>
            <Button
              variant={row.galleryStatus === "hidden" ? "secondary" : "ghost"}
              size="sm"
              disabled={actionKey === `${rowId(row)}:${row.galleryStatus === "hidden" ? "restore" : "hide"}`}
              onClick={() => runAction(rowId(row), row.galleryStatus === "hidden" ? "restore" : "hide")}
            >
              {row.galleryStatus === "hidden" ? <Eye size={14} /> : <EyeOff size={14} />}
              {actionKey === `${rowId(row)}:${row.galleryStatus === "hidden" ? "restore" : "hide"}` ? "处理中" : row.galleryStatus === "hidden" ? "恢复" : "隐藏"}
            </Button>
          </>
        )}
      />
      {detailRow ? (
        <DetailModal
          title="作品广场详情"
          subtitle={rowId(detailRow as GalleryWork) ? `ID：${rowId(detailRow as GalleryWork)}` : undefined}
          data={detailRow}
          onClose={() => setDetailRow(null)}
        />
      ) : null}
    </div>
  );
}
