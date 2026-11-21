import { createColumnHelper, createSortedRowModel, rowSortingFeature, sortFn_alphanumeric, sortFn_text, tableFeatures, useTable, type ColumnDef } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/misc'
import { cn } from '@/lib/utils'

// One feature set for every table in the app: client-side sorting. Tables
// whose data is paged by the server simply disable sorting on their columns.
export const tableFeatureSet = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
})

export type Features = typeof tableFeatureSet
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Column<T extends object> = ColumnDef<Features, T, any>
export const columnHelper = <T extends object>() => createColumnHelper<Features, T>()

export function DataTable<T extends object>({
  columns,
  data,
  loading,
  empty,
  onRowClick,
  rowId,
  className,
  dense,
  rowClassName,
}: {
  columns: Column<T>[]
  data: T[]
  loading?: boolean
  empty?: ReactNode
  onRowClick?: (row: T) => void
  rowId: (row: T) => string
  className?: string
  dense?: boolean
  rowClassName?: (row: T) => string | undefined
}) {
  const table = useTable({ features: tableFeatureSet, columns, data, getRowId: (r: T) => rowId(r) })
  const pad = dense ? 'px-3 py-1.5' : 'px-3 py-2.5'
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          {table.getHeaderGroups().map((g) => (
            <tr key={g.id} className="border-b border-border">
              {g.headers.map((h) => {
                const sortable = h.column.getCanSort()
                const dir = h.column.getIsSorted()
                const meta = h.column.columnDef.meta as { className?: string } | undefined
                return (
                  <th key={h.id} className={cn('px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-fg-muted', meta?.className)} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}>
                    {h.isPlaceholder ? null : sortable ? (
                      <button className="inline-flex cursor-pointer items-center gap-1 hover:text-fg" onClick={h.column.getToggleSortingHandler()}>
                        <table.FlexRender header={h} />
                        {dir === 'asc' ? <ArrowUp className="size-3" /> : dir === 'desc' ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40" />}
                      </button>
                    ) : (
                      <table.FlexRender header={h} />
                    )}
                  </th>
                )
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 5 }, (_, i) => (
                <tr key={i} className="border-b border-border">
                  {columns.map((_, j) => (
                    <td key={j} className={pad}>
                      <Skeleton className="h-4 w-full max-w-40" />
                    </td>
                  ))}
                </tr>
              ))
            : table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row.original) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  className={cn('border-b border-border last:border-0', onRowClick && 'cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2', rowClassName?.(row.original))}
                >
                  {row.getAllCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as { className?: string } | undefined
                    return (
                      <td key={cell.id} className={cn(pad, 'align-middle', meta?.className)}>
                        <table.FlexRender cell={cell} />
                      </td>
                    )
                  })}
                </tr>
              ))}
        </tbody>
      </table>
      {!loading && data.length === 0 && empty}
    </div>
  )
}
