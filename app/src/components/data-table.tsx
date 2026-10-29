import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_equals,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from "lucide-react";
import { Fragment, useId, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns: { basic: sortFn_basic, text: sortFn_text },
  filterFns: { includesString: filterFn_includesString, equals: filterFn_equals },
});

type Value = string | number | undefined;

export type Col<T extends RowData> = {
  id: string;
  header: string;
  /** Raw value used for sorting and filtering (never JSX). */
  value: (row: T) => Value;
  cell?: (row: T) => ReactNode;
  /** number: right-aligned, bold; date: a timestamp value, sorted like a number. */
  kind?: "text" | "number" | "date";
  /** Desktop-only column; on phones its value belongs in `meta`. */
  wide?: boolean;
  /** Offer a "Show only" select for this column's distinct values. */
  facet?: boolean;
  /** Label for the phone sort menu, e.g. ["Smallest first", "Largest first"]. */
  sortLabels?: [string, string];
};

export function DataTable<T extends RowData>({
  rows,
  columns,
  label,
  rowId,
  meta,
  initialSort,
  noun = "rows",
  expanded,
}: {
  rows: T[];
  columns: Col<T>[];
  label: string;
  rowId: (row: T, index: number) => string;
  /** Second line under the first column on phones (the wide columns' values). */
  meta?: (row: T) => ReactNode;
  initialSort?: { id: string; desc: boolean };
  noun?: string;
  expanded?: { open: string | null; render: (row: T) => ReactNode };
}) {
  const inputId = useId();
  const [sorting, setSorting] = useState<SortingState>(initialSort ? [initialSort] : []);
  const [globalFilter, setGlobalFilter] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

  const defs = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((col) => ({
        id: col.id,
        header: col.header,
        accessorFn: (row: T) => col.value(row),
        sortFn: col.kind === "text" || !col.kind ? "text" : "basic",
        sortUndefined: "last",
        sortDescFirst: col.kind === "number" || col.kind === "date",
        filterFn: col.facet ? "equals" : "includesString",
      })),
    [columns],
  );
  const textIds = useMemo(() => new Set(columns.filter((col) => !col.kind || col.kind === "text").map((col) => col.id)), [columns]);

  const table = useTable({
    features,
    columns: defs,
    data: rows,
    getRowId: (row: T, index: number) => rowId(row, index),
    state: { sorting, globalFilter, columnFilters },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: (column) => textIds.has(column.id),
    enableSortingRemoval: false,
  });

  const shown = table.getRowModel().rows;
  const byId = new Map(columns.map((col) => [col.id, col]));
  const facets = columns.filter((col) => col.facet);
  const current = sorting[0];
  const sortable = columns.filter((col) => col.sortLabels);

  if (!rows.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={inputId} className="relative min-w-0 flex-1 basis-48">
          <span className="sr-only">Filter {label}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            id={inputId}
            type="search"
            value={globalFilter}
            onChange={(event) => setGlobalFilter(event.target.value)}
            placeholder={`Filter ${noun}`}
            className="min-h-11 w-full rounded-lg border border-line bg-bg pr-3 pl-9 text-base text-fg sm:text-sm"
          />
        </label>
        {facets.map((col) => {
          const values = [...new Set(rows.map((row) => col.value(row)).filter((value): value is string => typeof value === "string"))].sort();
          const active = (columnFilters.find((filter) => filter.id === col.id)?.value as string | undefined) ?? "";
          return (
            <label key={col.id} className="flex min-w-0 flex-col gap-1 text-xs text-muted">
              {col.header}
              <select
                value={active}
                onChange={(event) =>
                  setColumnFilters((filters) => [
                    ...filters.filter((filter) => filter.id !== col.id),
                    ...(event.target.value ? [{ id: col.id, value: event.target.value }] : []),
                  ])
                }
                className="min-h-11 rounded-lg border border-line bg-bg px-2 text-sm text-fg"
              >
                <option value="">All</option>
                {values.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
        {sortable.length ? (
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted sm:hidden">
            Sort
            <select
              value={current ? `${current.id}:${current.desc ? "desc" : "asc"}` : ""}
              onChange={(event) => {
                const [id, dir] = event.target.value.split(":");
                setSorting([{ id, desc: dir === "desc" }]);
              }}
              className="min-h-11 rounded-lg border border-line bg-bg px-2 text-sm text-fg"
            >
              {sortable.flatMap((col) => [
                <option key={`${col.id}:asc`} value={`${col.id}:asc`}>
                  {col.header}: {col.sortLabels![0]}
                </option>,
                <option key={`${col.id}:desc`} value={`${col.id}:desc`}>
                  {col.header}: {col.sortLabels![1]}
                </option>,
              ])}
            </select>
          </label>
        ) : null}
      </div>
      <p className="text-xs tabular-nums text-faint" aria-live="polite">
        {shown.length === rows.length ? `${rows.length} ${noun}` : `${shown.length} of ${rows.length} ${noun}`}
      </p>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{label}</caption>
          <thead className="hidden border-b border-line sm:table-header-group">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header, index) => {
                  const col = byId.get(header.column.id)!;
                  const dir = header.column.getIsSorted();
                  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}
                      className={cn("px-2 py-1 text-xs font-medium text-muted", col.kind === "number" && "text-right", index === 0 && "pl-4")}
                    >
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn("inline-flex min-h-11 items-center gap-1 rounded-md px-1", dir && "text-fg", col.kind === "number" && "flex-row-reverse")}
                      >
                        {col.header}
                        <Icon className={cn("size-3.5 shrink-0", !dir && "opacity-50")} aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {shown.map((row) => {
              const open = expanded?.open === row.id;
              return (
                <Fragment key={row.id}>
                  <tr className={cn("flex items-center gap-4 border-b border-line px-4 py-3 last:border-b-0 sm:table-row sm:px-0 sm:py-0", open && "border-b-0")}>
                    {row.getAllCells().map((cell, index) => {
                      const col = byId.get(cell.column.id)!;
                      const body = col.cell ? col.cell(row.original) : (cell.getValue() as ReactNode);
                      return (
                        <td
                          key={cell.id}
                          className={cn(
                            "align-middle sm:border-b sm:border-line sm:px-3 sm:py-3",
                            index === 0 ? "min-w-0 flex-1 sm:pl-4" : "shrink-0",
                            col.kind === "number" && "text-right font-semibold tabular-nums text-fg",
                            col.wide && "hidden sm:table-cell",
                            col.kind === "date" && "whitespace-nowrap tabular-nums",
                            col.kind !== "number" && index > 0 && "text-muted",
                          )}
                        >
                          {body ?? <span className="text-faint">—</span>}
                          {index === 0 && meta ? <div className="mt-1 text-xs leading-relaxed text-muted sm:hidden">{meta(row.original)}</div> : null}
                        </td>
                      );
                    })}
                  </tr>
                  {open && expanded ? (
                    <tr className="block border-b border-line last:border-b-0 sm:table-row">
                      <td colSpan={columns.length} className="block sm:table-cell sm:border-b sm:border-line">
                        {expanded.render(row.original)}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 ? <p className="px-4 py-4 text-sm text-muted">No {noun} match “{globalFilter}”.</p> : null}
      </div>
    </div>
  );
}
