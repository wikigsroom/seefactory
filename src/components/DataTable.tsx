import { ArrowDown, ArrowUp, ChevronsUpDown, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";
import { sanitizeAdminText } from "../lib/textSanitizer";

type Column<T> = {
  key: keyof T | string;
  label: string;
  render?: (row: T) => React.ReactNode;
  sortable?: boolean;
};

type DataTableProps<T extends Record<string, unknown>> = {
  title: string;
  rows?: T[];
  columns: Array<Column<T>>;
  loading?: boolean;
  refreshing?: boolean;
  errorText?: string;
  emptyText?: string;
  onRefresh?: () => void | Promise<unknown>;
  actions?: (row: T) => React.ReactNode;
  headerActions?: React.ReactNode;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  rowId?: (row: T, index: number) => string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  onSortChange?: (sortBy: string, sortOrder: "asc" | "desc") => void;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    hasMore?: boolean;
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
  };
};

export function DataTable<T extends Record<string, unknown>>({
  title,
  rows = [],
  columns,
  loading,
  refreshing,
  errorText,
  emptyText = "暂无数据",
  onRefresh,
  actions,
  headerActions,
  selectable,
  selectedIds = [],
  onSelectedIdsChange,
  rowId,
  sortBy,
  sortOrder = "desc",
  onSortChange,
  pagination
}: DataTableProps<T>) {
  const visibleIds = rows.map((row, index) => rowId?.(row, index) || String(row.id || row._id || index));
  const selectedSet = new Set(selectedIds);
  const allVisibleSelected = Boolean(visibleIds.length) && visibleIds.every((id) => selectedSet.has(id));
  const columnCount = columns.length + (actions ? 1 : 0) + (selectable ? 1 : 0);
  const hasError = Boolean(errorText);
  const total = pagination?.total ?? rows.length;
  const page = pagination?.page ?? 1;
  const pageSize = pagination?.pageSize ?? rows.length;
  const firstItem = total ? (page - 1) * pageSize + 1 : 0;
  const lastItem = total ? Math.min(page * pageSize, total) : 0;

  const toggleAll = () => {
    if (!onSelectedIdsChange) return;
    if (allVisibleSelected) {
      onSelectedIdsChange(selectedIds.filter((id) => !visibleIds.includes(id)));
      return;
    }
    onSelectedIdsChange(Array.from(new Set([...selectedIds, ...visibleIds])));
  };

  const toggleOne = (id: string) => {
    if (!onSelectedIdsChange) return;
    onSelectedIdsChange(selectedSet.has(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id]);
  };

  const toggleSort = (key: string) => {
    if (!onSortChange) return;
    const nextOrder = sortBy === key && sortOrder === "desc" ? "asc" : "desc";
    onSortChange(key, nextOrder);
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col justify-between gap-3 border-b border-admin-line p-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {selectable ? <p className="mt-1 text-xs text-admin-muted">已选 {selectedIds.length} 条</p> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {headerActions}
          <Button variant="secondary" size="sm" disabled={loading || refreshing} onClick={onRefresh}>
            <RefreshCw className={refreshing ? "animate-spin" : ""} size={15} />
            {refreshing ? "刷新中" : "刷新"}
          </Button>
        </div>
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead className="bg-white/5 text-xs text-admin-muted">
            <tr>
              {selectable ? (
                <th className="w-10 px-4 py-3">
                  <input aria-label="选择当前页" type="checkbox" checked={allVisibleSelected} onChange={toggleAll} />
                </th>
              ) : null}
              {columns.map((column) => (
                <th key={String(column.key)} className="px-4 py-3 font-medium">
                  {column.sortable ? (
                    <button
                      type="button"
                      className="focus-ring inline-flex items-center gap-1 rounded text-left transition hover:text-admin-text"
                      onClick={() => toggleSort(String(column.key))}
                    >
                      {column.label}
                      {sortBy === String(column.key) ? (
                        sortOrder === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                      ) : (
                        <ChevronsUpDown size={13} className="opacity-60" />
                      )}
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
              {actions ? <th className="px-4 py-3 font-medium">操作</th> : null}
            </tr>
          </thead>
          <tbody>
            {hasError ? (
              <tr>
                <td className="px-4 py-10 text-center text-admin-rose" colSpan={columnCount}>
                  {errorText}
                </td>
              </tr>
            ) : loading ? (
              Array.from({ length: 5 }).map((_, index) => (
                <tr key={index} className="border-t border-admin-line">
                  <td className="px-4 py-3" colSpan={columnCount}>
                    <Skeleton className="h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : rows.length ? (
              rows.map((row, rowIndex) => (
                <tr key={visibleIds[rowIndex]} className="border-t border-admin-line hover:bg-white/[0.03]">
                  {selectable ? (
                    <td className="px-4 py-3">
                      <input
                        aria-label="选择该行"
                        type="checkbox"
                        checked={selectedSet.has(visibleIds[rowIndex])}
                        onChange={() => toggleOne(visibleIds[rowIndex])}
                      />
                    </td>
                  ) : null}
                  {columns.map((column) => (
                    <td key={String(column.key)} className="max-w-[260px] px-4 py-3 text-admin-text">
                      {column.render ? column.render(row) : sanitizeAdminText(row[column.key])}
                    </td>
                  ))}
                  {actions ? (
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">{actions(row)}</div>
                    </td>
                  ) : null}
                </tr>
              ))
            ) : (
              <tr>
                <td className="px-4 py-10 text-center text-admin-muted" colSpan={columnCount}>
                  {emptyText}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 p-3 md:hidden">
        {hasError ? (
          <div className="rounded-md border border-admin-rose/30 bg-admin-rose/10 p-4 text-sm text-admin-rose">{errorText}</div>
        ) : loading ? (
          Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-24" />)
        ) : rows.length ? (
          rows.map((row, rowIndex) => (
            <div key={visibleIds[rowIndex]} className="rounded-md border border-admin-line bg-black/18 p-3">
              {selectable ? (
                <label className="mb-3 flex items-center gap-2 text-xs text-admin-muted">
                  <input
                    type="checkbox"
                    checked={selectedSet.has(visibleIds[rowIndex])}
                    onChange={() => toggleOne(visibleIds[rowIndex])}
                  />
                  选择
                </label>
              ) : null}
              {columns.slice(0, 5).map((column) => (
                <div key={String(column.key)} className="mb-2 flex justify-between gap-4 text-sm">
                  <span className="text-admin-muted">{column.label}</span>
                  <span className="max-w-[62%] truncate text-right text-admin-text">
                    {column.render ? column.render(row) : sanitizeAdminText(row[column.key])}
                  </span>
                </div>
              ))}
              {actions ? <div className="mt-3 flex flex-wrap gap-2">{actions(row)}</div> : null}
            </div>
          ))
        ) : (
          <div className="py-10 text-center text-sm text-admin-muted">{emptyText}</div>
        )}
      </div>

      {pagination ? (
        <div className="flex flex-col gap-3 border-t border-admin-line px-4 py-3 text-sm text-admin-muted sm:flex-row sm:items-center sm:justify-between">
          <div>
            第 {page} 页，显示 {firstItem}-{lastItem} / 共 {total} 条
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pagination.onPageSizeChange ? (
              <select
                className="focus-ring h-8 rounded-md border border-admin-line bg-black/20 px-2 text-xs text-admin-text"
                value={pageSize}
                onChange={(event) => pagination.onPageSizeChange?.(Number(event.target.value))}
              >
                {[10, 20, 50, 100].map((size) => (
                  <option key={size} value={size}>{size} 条/页</option>
                ))}
              </select>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading || refreshing}
              onClick={() => pagination.onPageChange(page - 1)}
            >
              <ChevronLeft size={14} />
              上一页
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={(!pagination.hasMore && page * pageSize >= total) || loading || refreshing}
              onClick={() => pagination.onPageChange(page + 1)}
            >
              下一页
              <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
