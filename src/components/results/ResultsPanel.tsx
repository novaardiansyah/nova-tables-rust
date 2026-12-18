import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/api'
import Icon, { Spinner } from '@/components/common/Icon'
import { ResultGridSkeleton } from '@/components/common/Skeletons'
import ContextMenu, { ContextMenuItem } from '@/components/common/ContextMenu'
import FilterDialog from '@/components/results/FilterDialog'
import ResultGrid, { GridSelection, ResultColumn, ResultRelation } from '@/components/results/ResultGrid'
import { MAX_PREVIEW_RECORDS } from '@/components/results/JsonPanel'
import ValueInspectorDialog, { InspectorTarget } from '@/components/results/ValueInspectorDialog'
import ExecutionPlanView from '@/components/results/ExecutionPlanView'
import { CompletedState, ErrorState, IdleState, MessageList } from '@/components/results/ResultPanelStates'
import { cleanText, formatDuration, formatNumber, jsonRecords, sqlInsertRows } from '@/resultFormats'
import { editEditableColumns, editHasKeys, EditSource } from '@/edits'
import { FilterCondition, filterOperatorById } from '@/filters'
import { ParsedPlan } from '@/planParser'

export function specialOptionsForDriver(driverType?: string | null): { id: string; label: string; value: unknown }[] {
  const now = driverType === 'mysql' ? 'NOW()' : 'GETDATE()'
  return [
    { id: 'null', label: 'NULL', value: null },
    { id: 'default', label: 'Default', value: { special: 'DEFAULT' } },
    { id: 'now', label: now, value: { special: now } },
  ]
}

export interface ResultSetItem {
  columns: ResultColumn[]
  rows: unknown[][]
  rowCount: number
}

export interface QueryResultMessage {
  type?: 'rows' | 'text' | string
  count?: number
  text?: string
}

export interface QueryResultData {
  resultSets: ResultSetItem[]
  messages: QueryResultMessage[]
  rowsAffected: number[]
  elapsedMs: number
  truncated?: boolean
  maxRows?: number
  [key: string]: unknown
}

export interface QueryErrorData {
  message?: string
  code?: string
  number?: number | string
  severity?: number | string
  lineNumber?: number | string
  state?: number | string
}

export interface ResultsPanelState {
  status: 'idle' | 'running' | 'success' | 'error'
  result?: QueryResultData | null
  error?: QueryErrorData | null
  [key: string]: unknown
}

export interface ExportDataPayload {
  format: 'csv' | 'json'
  filename: string
  columnNames: string[]
  rows: unknown[][]
}

export interface ActiveDataPayload {
  columnNames: string[]
  rows: unknown[][]
  label: string
  rowIndexes?: number[]
  columnTypes?: (string | null)[]
  selectedRowCount?: number
}

export interface ResultsPanelProps {
  state: ResultsPanelState
  activeSet?: number
  onSelectSet: (index: number) => void
  onCancel?: () => void
  relations?: ResultRelation[] | null
  onRelationClick?: (relation: ResultRelation, value: unknown) => void
  onCopyText?: (payload: string, message?: string) => void
  timezone?: string
  systemTimezone?: string
  driverType?: string | null
  editSource?: EditSource | null
  edits?: Record<string, { value: unknown; original?: unknown }>
  deletingRows?: number[]
  creatingRows?: number[]
  onCellChange?: (row: number, columnName: string, nextValue: unknown, prevValue: unknown) => void
  onSetCellValue?: (row: number, columnName: string, value: unknown) => void
  onDeleteRows?: (rowsOrStart: number[] | number, maybeEnd?: number) => void
  onNewRow?: () => void
  onDuplicateRow?: (rowIndex: number) => void
  onConfirmOpen?: () => void
  onDeleteConfirmOpen?: () => void
  onApplyFilter?: (conditions: FilterCondition[]) => void
  onResetFilter?: () => void
  filterConditions?: FilterCondition[]
  onActiveDataChange?: (data: ActiveDataPayload | null) => void
  onExport?: (data: ExportDataPayload) => void
  tabTitle?: string
  executionPlan?: ParsedPlan | null
  onCopyPlan?: ((raw: string) => void) | null
  onOpenStructure?: (table: { schema: string; name: string }) => void
  onGenerateErd?: () => void
  editMode?: boolean
  onEditModeChange?: (editing: boolean) => void
  onGridActivate?: () => void
}

export default function ResultsPanel({
  state,
  activeSet = 0,
  onSelectSet,
  onCancel,
  relations,
  onRelationClick,
  onCopyText,
  timezone = 'UTC',
  systemTimezone = 'UTC',
  driverType = null,
  editSource,
  edits = {},
  deletingRows = [],
  creatingRows = [],
  onCellChange,
  onSetCellValue,
  onDeleteRows,
  onNewRow,
  onDuplicateRow,
  onConfirmOpen,
  onDeleteConfirmOpen,
  onApplyFilter,
  onResetFilter,
  filterConditions,
  onActiveDataChange,
  onExport,
  tabTitle,
  executionPlan = null,
  onCopyPlan = null,
  onOpenStructure,
  onGenerateErd,
  editMode: editModeProp = false,
  onEditModeChange,
  onGridActivate,
}: ResultsPanelProps) {
  const { status, result, error } = state
  const resultSets = result?.resultSets ?? []
  const messages = result?.messages ?? []
  const activeIndex = Math.min(activeSet ?? 0, Math.max(resultSets.length - 1, 0))
  const activeResultSet = resultSets[activeIndex]
  const rowsAffected = (result?.rowsAffected ?? []).reduce((total, count) => total + count, 0)
  const [selection, setSelection] = useState<GridSelection | null>(null)
  const [editMode, setEditModeState] = useState(editModeProp || creatingRows.length > 0)
  const setEditMode = useCallback(
    (editing: boolean) => {
      setEditModeState(editing)
      onEditModeChange?.(editing)
    },
    [onEditModeChange],
  )
  const [view, setView] = useState<'results' | 'messages' | 'plan'>('results')
  const [menu, setMenu] = useState<{ x: number; y: number; column: ResultColumn | null; columnIndex: number; row: number } | null>(null)
  const [headerMenu, setHeaderMenu] = useState<{ x: number; y: number; column: ResultColumn } | null>(null)
  const [filterDialogOpen, setFilterDialogOpen] = useState(false)
  const [savedConditions, setSavedConditions] = useState<FilterCondition[] | null>(null)
  const [actionsMenu, setActionsMenu] = useState<{ x: number; y: number } | null>(null)
  const [inspectTarget, setInspectTarget] = useState<InspectorTarget | null>(null)

  const columnNames = useMemo(
    () => (activeResultSet?.columns ?? []).map((column) => column.name),
    [activeResultSet],
  )

  const cachedColumnsRef = useRef<ResultColumn[]>([])
  useEffect(() => {
    if (activeResultSet?.columns && activeResultSet.columns.length > 0) {
      cachedColumnsRef.current = activeResultSet.columns
    }
  }, [activeResultSet?.columns])

  const effectiveColumns = useMemo(() => {
    if (activeResultSet?.columns && activeResultSet.columns.length > 0) {
      return activeResultSet.columns
    }
    return cachedColumnsRef.current
  }, [activeResultSet?.columns])

  const activeConditions = useMemo(() => {
    const list = filterConditions ?? savedConditions ?? []
    return list.filter((c) => {
      const op = filterOperatorById(c.operator)
      if (!op) return false
      if (op.needsValue && String(c.value ?? '').trim() === '') return false
      return Boolean(c.column)
    })
  }, [filterConditions, savedConditions])

  const hasActiveFilter = activeConditions.length > 0
  const activeFilterCount = activeConditions.length

  const canFilter =
    (status === 'success' || hasActiveFilter) &&
    (effectiveColumns.length > 0 || hasActiveFilter)

  const hasKey = editHasKeys(editSource)
  const editableColumns = useMemo(() => editEditableColumns(editSource), [editSource])
  const keyInResult =
    hasKey &&
    Boolean(
      editSource?.tables.some((source) =>
        (source.keyColumns ?? source.primaryKey).every((name) =>
          name && columnNames.some((column) => column.toLowerCase() === name.toLowerCase()),
        ),
      ),
    )
  const editable = keyInResult && Boolean(activeResultSet) && resultSets.length === 1
  const deletable = editable && editSource?.tables.length === 1
  const changeCount = Object.keys(edits).length > 0 ? Object.keys(edits).length : (creatingRows?.length ?? 0)
  const previousChangeCountRef = useRef(changeCount)

  useEffect(() => {
    setEditModeState(editModeProp || creatingRows.length > 0)
  }, [editModeProp, creatingRows.length])

  useEffect(() => {
    const previous = previousChangeCountRef.current
    previousChangeCountRef.current = changeCount
    if (previous > 0 && changeCount === 0) setEditMode(false)
  }, [changeCount])

  useEffect(() => {
    setSelection(null)
  }, [result])

  useEffect(() => {
    const sets = result?.resultSets ?? []
    const lines = result?.messages ?? []
    setView(sets.length === 0 && lines.length > 0 ? 'messages' : 'results')
  }, [result])

  useEffect(() => {
    if (executionPlan) setView('plan')
  }, [executionPlan])

  const initialResultRef = useRef(result)
  const initialEditSourceRef = useRef(editSource)
  useEffect(() => {
    if (initialResultRef.current === result && initialEditSourceRef.current === editSource) return
    initialResultRef.current = result
    initialEditSourceRef.current = editSource
    if (creatingRows.length > 0) return
    setEditMode(false)
  }, [result, editSource, creatingRows.length])

  const selectionBounds = useMemo(() => {
    if (!selection || !activeResultSet) return null
    if (selection.rows && selection.rows.length > 0) {
      let rowStart = selection.rows[0]
      let rowEnd = selection.rows[0]
      for (let i = 1; i < selection.rows.length; i += 1) {
        if (selection.rows[i] < rowStart) rowStart = selection.rows[i]
        if (selection.rows[i] > rowEnd) rowEnd = selection.rows[i]
      }
      return {
        rowStart,
        rowEnd,
        colStart: Math.min(selection.anchor.col, selection.focus.col),
        colEnd: Math.max(selection.anchor.col, selection.focus.col),
      }
    }
    return {
      rowStart: Math.min(selection.anchor.row, selection.focus.row),
      rowEnd: Math.max(selection.anchor.row, selection.focus.row),
      colStart: Math.min(selection.anchor.col, selection.focus.col),
      colEnd: Math.max(selection.anchor.col, selection.focus.col),
    }
  }, [activeResultSet, selection])

  const selectedRowIndices = useMemo(() => {
    if (!selectionBounds || !activeResultSet) return []
    if (selection?.rows && selection.rows.length > 0) {
      return selection.rows.filter((row) => row >= 0 && row < activeResultSet.rows.length)
    }
    const indices: number[] = []
    for (let row = selectionBounds.rowStart; row <= selectionBounds.rowEnd; row += 1) {
      if (row >= 0 && row < activeResultSet.rows.length) {
        indices.push(row)
      }
    }
    return indices
  }, [activeResultSet, selection?.rows, selectionBounds])

  const selectionCells = useMemo(() => {
    if (!selectionBounds || !activeResultSet) return []
    const cells: unknown[][] = []
    for (const row of selectedRowIndices) {
      const values = activeResultSet.rows[row]
      if (!values) continue
      const cellsInRow: unknown[] = []
      for (let col = selectionBounds.colStart; col <= selectionBounds.colEnd; col += 1) {
        const column = activeResultSet.columns[col]
        if (!column) continue
        const edit = edits[`${row}:${column.name}`]
        cellsInRow.push(edit ? edit.value : values[col])
      }
      cells.push(cellsInRow)
    }
    return cells
  }, [activeResultSet, edits, selectedRowIndices, selectionBounds])

  const selectionRows = useMemo(() => {
    if (!selectionBounds || !activeResultSet) return []
    const rows: unknown[][] = []
    for (const row of selectedRowIndices) {
      const values = activeResultSet.rows[row]
      if (!values) continue
      rows.push(
        activeResultSet.columns.map((column, col) => {
          const edit = edits[`${row}:${column.name}`]
          return edit ? edit.value : values[col]
        }),
      )
    }
    return rows
  }, [activeResultSet, edits, selectedRowIndices, selectionBounds])

  const selectedColumns = useMemo(
    () =>
      !selectionBounds
        ? []
        : (activeResultSet?.columns ?? [])
            .slice(selectionBounds.colStart, selectionBounds.colEnd + 1)
            .map((column) => column.name),
    [activeResultSet, selectionBounds],
  )

  const allRows = useMemo(() => {
    if (!activeResultSet?.rows) return []
    return activeResultSet.rows.map((values, row) =>
      activeResultSet.columns.map((column, col) => {
        const edit = edits[`${row}:${column.name}`]
        return edit ? edit.value : values[col]
      }),
    )
  }, [activeResultSet, edits])

  const handleExportAll = useCallback(
    (format: 'csv' | 'json') => {
      if (!activeResultSet || !onExport) return
      setActionsMenu(null)
      onExport({
        format,
        filename: tabTitle || 'query_results',
        columnNames,
        rows: allRows,
      })
    },
    [activeResultSet, allRows, columnNames, onExport, tabTitle],
  )

  const wholeRowSelection = Boolean(
    selectionBounds &&
      activeResultSet &&
      selectionBounds.colStart === 0 &&
      selectionBounds.colEnd === activeResultSet.columns.length - 1,
  )
  const selectionMatrix = wholeRowSelection ? selectionRows : selectionCells
  const selectionColumnNames = wholeRowSelection ? columnNames : selectedColumns
  const selectionLabel = wholeRowSelection ? 'rows' : 'cells'

  const selectedColumnTypes = useMemo(() => {
    if (!activeResultSet) return []
    const cols = wholeRowSelection
      ? (activeResultSet.columns ?? [])
      : !selectionBounds
        ? []
        : (activeResultSet.columns ?? []).slice(selectionBounds.colStart, selectionBounds.colEnd + 1)
    return cols.map((col) => (col.type ? String(col.type) : null))
  }, [activeResultSet, selectionBounds, wholeRowSelection])

  useEffect(() => {
    if (!activeResultSet || !selectionBounds || selectedRowIndices.length === 0) {
      onActiveDataChange?.(null)
      return
    }
    const isContiguous =
      selectedRowIndices.length === selectionBounds.rowEnd - selectionBounds.rowStart + 1 &&
      selectedRowIndices.every((row, idx) => row === selectionBounds.rowStart + idx)

    const label =
      selectedRowIndices.length === 1
        ? `Row ${selectedRowIndices[0] + 1}`
        : isContiguous
          ? `Rows ${selectionBounds.rowStart + 1}–${selectionBounds.rowEnd + 1}`
          : `${selectedRowIndices.length} rows`

    const exceedsPreviewLimit = selectedRowIndices.length > MAX_PREVIEW_RECORDS

    onActiveDataChange?.({
      columnNames: selectionColumnNames,
      rows: exceedsPreviewLimit ? [] : selectionMatrix,
      label,
      rowIndexes: exceedsPreviewLimit ? [] : selectedRowIndices,
      columnTypes: selectedColumnTypes,
      selectedRowCount: selectedRowIndices.length,
    })
  }, [
    activeResultSet,
    onActiveDataChange,
    selectedColumnTypes,
    selectedRowIndices,
    selectionBounds,
    selectionColumnNames,
    selectionMatrix,
  ])

  const copy = useCallback(
    (payload: string, message?: string) => {
      onCopyText?.(payload, message)
    },
    [onCopyText],
  )

  const handleCellContextMenu = useCallback(
    (x: number, y: number, columnIndex: number, origIndex: number) => {
      const column = activeResultSet?.columns[columnIndex] ?? null
      setMenu({ x, y, column, columnIndex, row: origIndex })
    },
    [activeResultSet],
  )

  const handleHeaderContextMenu = useCallback(
    (x: number, y: number, columnIndex: number) => {
      const column = activeResultSet?.columns[columnIndex] ?? null
      if (!column) return
      setHeaderMenu({ x, y, column })
    },
    [activeResultSet],
  )

  const table = useMemo(() => {
    const source = editSource?.tables[0]
    return source ? { schema: source.schema, name: source.table } : null
  }, [editSource])

  const openInspector = useCallback((columnIndex: number, row: number) => {
    const col = activeResultSet?.columns?.[columnIndex] ?? undefined
    const val = activeResultSet?.rows?.[row]?.[columnIndex] ?? null
    setInspectTarget({
      type: 'cell',
      columnIndex,
      rowIndex: row,
      column: col,
      value: val,
    })
  }, [activeResultSet])

  const menuItems = useMemo<ContextMenuItem[]>(() => {
    if (!menu) return []

    const items: ContextMenuItem[] = [
      {
        id: 'copy-json',
        label: 'Copy JSON',
        onSelect: () =>
          copy(
            jsonRecords(selectionColumnNames, selectionMatrix, timezone, systemTimezone),
            `Copied selected ${selectionLabel} as JSON.`,
          ),
      },
      {
        id: 'copy-sql-insert',
        label: 'Copy SQL Insert',
        onSelect: () => {
          if (!table) return
          copy(
            sqlInsertRows(table, selectionColumnNames, selectionMatrix),
            `Copied selected ${selectionLabel} as INSERT statements.`,
          )
        },
      },
      {
        id: 'copy-text',
        label: 'Copy Text',
        onSelect: () =>
          copy(
              cleanText(selectionMatrix, timezone, systemTimezone),
              `Copied selected ${selectionLabel} as clean text.`,
            ),
      },
    ]

    if (deletable && onDeleteRows && selectedRowIndices.length > 0) {
      items.push({
        id: 'delete-rows',
        label: 'Delete Row',
        onSelect: () => {
          onDeleteRows(selectedRowIndices)
        },
      })
    }

    items.push({
      id: 'export-selected',
      label: 'Export Selection',
      children: [
        {
          id: 'export-selected-csv',
          label: 'CSV File (.csv)',
          onSelect: () =>
            onExport?.({
              format: 'csv',
              filename: `${tabTitle || 'selection'}_selected`,
              columnNames: selectionColumnNames,
              rows: selectionMatrix,
            }),
        },
        {
          id: 'export-selected-json',
          label: 'JSON File (.json)',
          onSelect: () =>
            onExport?.({
              format: 'json',
              filename: `${tabTitle || 'selection'}_selected`,
              columnNames: selectionColumnNames,
              rows: selectionMatrix,
            }),
        },
      ],
    })

    if (editable && onDuplicateRow && activeResultSet?.rows && activeResultSet.rows.length > 0) {
      const targetRow =
        menu.row !== undefined && menu.row !== null && menu.row >= 0 && menu.row < activeResultSet.rows.length
          ? menu.row
          : selectionBounds && selectionBounds.rowStart >= 0 && selectionBounds.rowStart < activeResultSet.rows.length
            ? selectionBounds.rowStart
            : null
      if (targetRow !== null) {
        items.push({
          id: 'duplicate-row',
          label: 'Duplicate Row',
          onSelect: () => {
            setEditMode(true)
            onDuplicateRow(targetRow)
          },
        })
      }
    }

    if (editable && onNewRow) {
      items.push({
        id: 'new-row',
        label: 'New Row',
        onSelect: () => {
          setEditMode(true)
          onNewRow()
        },
      })
    }

    items.sort((a, b) => a.label.localeCompare(b.label))

    return items
  }, [
    copy,
    deletable,
    editable,
    menu,
    onDeleteRows,
    onDuplicateRow,
    onExport,
    onNewRow,
    selectedRowIndices,
    selectionBounds,
    selectionColumnNames,
    selectionLabel,
    selectionMatrix,
    tabTitle,
    table,
    timezone,
    systemTimezone,
  ])

  const actionMenuItems = useMemo<ContextMenuItem[]>(() => {
    const items: ContextMenuItem[] = []

    const canExport =
      status === 'success' &&
      Boolean(activeResultSet?.rows && activeResultSet.rows.length > 0) &&
      view !== 'messages'
    if (canExport) {
      items.push({
        id: 'export',
        label: 'Export',
        children: [
          {
            id: 'export-csv',
            label: 'Export CSV (.csv)',
            onSelect: () => handleExportAll('csv'),
          },
          {
            id: 'export-json',
            label: 'Export JSON (.json)',
            onSelect: () => handleExportAll('json'),
          },
        ],
      })
    }

    if (canFilter) {
      items.push({
        id: 'filter',
        label: 'Filter',
        onSelect: () => setFilterDialogOpen(true),
      })
    }

    if (onGenerateErd) {
      items.push({
        id: 'generate-erd',
        label: 'Generate ERD',
        onSelect: onGenerateErd,
      })
    }

    const canStructure =
      status === 'success' &&
      resultSets.length <= 1 &&
      editSource?.tables?.length === 1 &&
      Boolean(onOpenStructure)
    if (canStructure) {
      items.push({
        id: 'structure',
        label: 'Design Table',
        onSelect: () => {
          const source = editSource?.tables[0]
          if (source && onOpenStructure) {
            onOpenStructure({ schema: source.schema, name: source.table })
          }
        },
      })
    }

    if (editable && onNewRow) {
      items.push({
        id: 'new-record',
        label: 'New Record',
        onSelect: () => {
          setView('results')
          setEditMode(true)
          onNewRow()
        },
      })
    }

    items.sort((a, b) => a.label.localeCompare(b.label))
    return items
  }, [
    activeResultSet?.rows,
    canFilter,
    editSource?.tables,
    editable,
    handleExportAll,
    onGenerateErd,
    onNewRow,
    onOpenStructure,
    resultSets.length,
    setEditMode,
    status,
    view,
  ])

  return (
    <section className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_minmax(0,1fr)] bg-surface">
      {status === 'running' ? (
        <div className="progress-track col-span-2 row-start-1 shrink-0" />
      ) : (
        <div className="col-span-2 row-start-1 h-px shrink-0 bg-line" />
      )}

      <div className="col-start-1 row-start-2 flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel px-2">
        {status === 'error' ? (
          <span className="flex items-center gap-1.5 px-2 text-[length:var(--app-text-11)] font-medium text-danger">
            <Icon name="alert-triangle" size={12} />
            Error
          </span>
        ) : null}

        {status === 'running' ? (
          <span className="flex items-center gap-1.5 px-2 text-[length:var(--app-text-11)] text-text-soft">
            <div className="skeleton-shimmer h-3 w-3 shrink-0 rounded-full" />
            Running query…
          </span>
        ) : null}

        {status !== 'error' && status !== 'running' && resultSets.length === 0 && view !== 'messages' ? (
          <span className="px-2 text-[length:var(--app-text-11)] font-medium text-text-soft">Results</span>
        ) : null}

        {status !== 'error' && resultSets.length > 0
          ? resultSets.map((set, index) => (
              <button
                key={index}
                type="button"
                onClick={() => {
                  onSelectSet(index)
                  setSelection(null)
                  setView('results')
                }}
                className={`flex h-6 shrink-0 items-center gap-1.5 rounded px-2 text-[length:var(--app-text-11)] transition-colors ${
                  index === activeIndex
                    ? 'bg-tint/[0.06] text-text-strong'
                    : 'text-text-muted hover:bg-tint/[0.03] hover:text-text'
                }`}
              >
                Result {index + 1}
                <span className="rounded bg-tint/[0.06] px-1 text-[length:var(--app-text-10)] tabular-nums text-text-muted">
                  {formatNumber(set.rowCount)}
                </span>
              </button>
            ))
          : null}

        {status !== 'error' && status !== 'running' ? (
          <button
            type="button"
            onClick={() => setView(view === 'messages' ? 'results' : 'messages')}
            className={`flex h-6 shrink-0 items-center gap-1.5 rounded px-2 text-[length:var(--app-text-11)] transition-colors ${
              view === 'messages'
                ? 'bg-tint/[0.06] text-text-strong'
                : 'text-text-muted hover:bg-tint/[0.03] hover:text-text'
            }`}
          >
            Messages
            <span className="rounded bg-tint/[0.06] px-1 text-[length:var(--app-text-10)] tabular-nums text-text-muted">
              {formatNumber(messages.length)}
            </span>
          </button>
        ) : null}

        {executionPlan ? (
          <button
            type="button"
            onClick={() => setView('plan')}
            className={`flex h-6 shrink-0 items-center gap-1.5 rounded px-2 text-[length:var(--app-text-11)] transition-colors ${
              view === 'plan'
                ? 'bg-tint/[0.06] text-text-strong'
                : 'text-text-muted hover:bg-tint/[0.03] hover:text-text'
            }`}
          >
            <Icon name="plan" size={12} className="text-accent" />
            Execution Plan
          </button>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-3 pl-3 text-[length:var(--app-text-11)] text-text-muted">
          {status === 'success' && editSource && !hasKey ? (
            <span
              title="Editing needs a primary key so each row can be identified in the UPDATE WHERE clause."
              className="flex items-center gap-1 rounded bg-tint/[0.05] px-1.5 text-[length:var(--app-text-10)] text-text-faint"
            >
              <Icon name="lock" size={10} />
              Read-only · no primary key
            </span>
          ) : null}
          {status === 'success' && editMode ? (
            changeCount === 0 ? (
              <button
                type="button"
                onClick={() => setEditMode(false)}
                title="Stop editing"
                className="flex h-6 items-center gap-1 rounded bg-accent/15 px-1.5 text-[length:var(--app-text-10)] font-medium text-accent transition-colors hover:bg-accent/25"
              >
                <Icon name="x" size={10} />
                Cancel
              </button>
            ) : (
              <span className="flex items-center gap-1 rounded bg-accent/15 px-1.5 text-[length:var(--app-text-10)] font-medium text-accent">
                <Icon name="pencil" size={10} />
                Editing
              </span>
            )
          ) : null}
          {status === 'success' && changeCount > 0 ? (
            <button
              type="button"
              onClick={() => onConfirmOpen?.()}
              title="Apply pending changes"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-[length:var(--app-text-11)] text-text-soft hover:bg-tint/[0.05] hover:text-text"
            >
              <Icon name="pencil" size={11} />
              {changeCount} change{changeCount === 1 ? '' : 's'}
            </button>
          ) : null}
          {status === 'success' && deletingRows.length > 0 ? (
            <button
              type="button"
              onClick={() => onDeleteConfirmOpen?.()}
              title="Apply pending deletes"
              className="flex h-6 items-center gap-1 rounded bg-danger/15 px-1.5 text-[length:var(--app-text-10)] font-medium text-danger transition-colors hover:bg-danger/25"
            >
              <Icon name="trash" size={10} />
              {deletingRows.length} deleting
            </button>
          ) : null}
          {status === 'error' && error?.code ? (
            <span className="font-mono text-[length:var(--app-text-10)] text-text-faint">{error.code}</span>
          ) : null}
          {actionMenuItems.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect()
                  setActionsMenu({ x: rect.right - 188, y: rect.bottom + 4 })
                }}
                className={`flex h-6 shrink-0 items-center gap-1.5 rounded px-2 text-[length:var(--app-text-11)] transition-colors ${
                  actionsMenu
                    ? 'bg-tint/[0.06] text-text-strong'
                    : hasActiveFilter
                    ? 'bg-accent/15 font-medium text-accent hover:bg-accent/25'
                    : 'text-text-muted hover:bg-tint/[0.03] hover:text-text'
                }`}
              >
                <span>Actions</span>
                {hasActiveFilter ? (
                  <span className="rounded-full bg-accent/20 px-1.5 text-[length:var(--app-text-9)] font-semibold text-accent">
                    {activeFilterCount}
                  </span>
                ) : null}
              </button>
              {hasActiveFilter && onResetFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setSavedConditions(null)
                    onResetFilter()
                  }}
                  title="Reset Filter"
                  className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[length:var(--app-text-11)] text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                >
                  <Icon name="x" size={10} />
                  <span>Reset Filter</span>
                </button>
              ) : null}
            </div>
          ) : null}
          {status === 'running' && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="flex h-5 shrink-0 items-center gap-1 rounded bg-danger/15 px-1.5 text-[length:var(--app-text-10)] font-medium text-danger transition-colors hover:bg-danger/25"
              title="Cancel running query"
            >
              <Icon name="x" size={10} />
              Cancel
            </button>
          ) : null}
        </div>
      </div>

      <div className="col-start-1 row-start-3 min-h-0 overflow-hidden">
        {view === 'plan' && executionPlan ? (
          <ExecutionPlanView plan={executionPlan} onCopyPlan={onCopyPlan ?? undefined} />
        ) : null}
        {view !== 'plan' && status === 'idle' ? <IdleState /> : null}
        {view !== 'plan' && status === 'running' ? (
          /* Targeted for SQL Server & MySQL: show the active database driver during query execution. */
          <ResultGridSkeleton />
        ) : null}
        {view !== 'plan' && status === 'error' ? <ErrorState error={error} /> : null}
        {view !== 'plan' && status === 'success' && result ? (
          view === 'messages' && resultSets.length === 0 && !hasActiveFilter ? (
            <MessageList messages={messages} />
          ) : resultSets.length === 0 && !hasActiveFilter ? (
            <CompletedState rowsAffected={rowsAffected} elapsedMs={result.elapsedMs} />
          ) : (
            <div className="flex h-full flex-col">
              {result.truncated ? (
                <p className="border-b border-line bg-warning/[0.06] px-3 py-1.5 text-[length:var(--app-text-11)] text-warning/90">
                  Result set was larger than the transfer limit. Only the first{' '}
                  {formatNumber(result.maxRows ?? 0)} rows of each set were loaded.
                </p>
              ) : null}
              <div className="min-h-0 flex-1">
                <ResultGrid
                  key={activeIndex}
                  columns={activeResultSet?.columns ?? effectiveColumns}
                  rows={activeResultSet?.rows ?? []}
                  relations={relations}
                  timezone={timezone}
                  systemTimezone={systemTimezone}
                  onRelationClick={onRelationClick}
                  selection={selection}
                  onSelectionChange={setSelection}
                  onCellContextMenu={handleCellContextMenu}
                  onHeaderContextMenu={handleHeaderContextMenu}
                  editable={editable}
                  editableColumns={editableColumns}
                  editing={editMode}
                  edits={edits}
                  onCellChange={onCellChange}
                  onStartEdit={() => setEditMode(true)}
                  onInspectCell={openInspector}
                  driverType={driverType}
                  deleteMode={deletingRows.length > 0}
                  deletingRows={deletingRows}
                  creatingRows={creatingRows}
                  editSource={editSource}
                  onDeleteRows={deletable ? onDeleteRows : undefined}
                  onNewRow={editable ? onNewRow : undefined}
                  onDuplicateRow={editable ? onDuplicateRow : undefined}
                  onActivate={onGridActivate}
                />
              </div>
            </div>
          )
        ) : null}
      </div>

      {menu ? (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      ) : null}

      {actionsMenu ? (
        <ContextMenu
          x={actionsMenu.x}
          y={actionsMenu.y}
          items={actionMenuItems}
          onClose={() => setActionsMenu(null)}
        />
      ) : null}

      {headerMenu ? (
        <ContextMenu
          x={headerMenu.x}
          y={headerMenu.y}
          items={[
            {
              id: 'copy-object-name',
              label: 'Copy Object Name',
              onSelect: () => copy(headerMenu.column.name, `Copied column name ${headerMenu.column.name}.`),
            },
          ]}
          onClose={() => setHeaderMenu(null)}
        />
      ) : null}

      <FilterDialog
        open={filterDialogOpen}
        columns={effectiveColumns}
        initialColumn={effectiveColumns[0]?.name ?? ''}
        initialConditions={filterConditions ?? savedConditions ?? undefined}
        driverType={driverType}
        onCancel={() => setFilterDialogOpen(false)}
        onApply={(conditions) => {
          setSavedConditions(conditions)
          setFilterDialogOpen(false)
          onApplyFilter?.(conditions)
        }}
        onReset={
          hasActiveFilter && onResetFilter
            ? () => {
                setSavedConditions(null)
                onResetFilter()
              }
            : undefined
        }
        onCopy={onCopyText}
      />

      <ValueInspectorDialog
        open={Boolean(inspectTarget)}
        target={inspectTarget}
        timezone={timezone}
        systemTimezone={systemTimezone}
        edits={edits}
        editable={
          editable &&
          inspectTarget?.type === 'cell' &&
          typeof inspectTarget?.columnIndex === 'number' &&
          Boolean(activeResultSet?.columns?.[inspectTarget.columnIndex]) &&
          (!editableColumns ||
            editableColumns.has(activeResultSet.columns[inspectTarget.columnIndex].name))
        }
        onSave={(newValue) => {
          if (
            !inspectTarget ||
            inspectTarget.type !== 'cell' ||
            typeof inspectTarget.columnIndex !== 'number' ||
            typeof inspectTarget.rowIndex !== 'number' ||
            inspectTarget.rowIndex < 0 ||
            !activeResultSet?.columns?.[inspectTarget.columnIndex]
          ) {
            return
          }
          const colIndex = inspectTarget.columnIndex
          const rowIndex = inspectTarget.rowIndex
          const colName = activeResultSet.columns[colIndex].name
          const origValue = activeResultSet.rows?.[rowIndex]?.[colIndex]
          setEditMode(true)
          onCellChange?.(rowIndex, colName, newValue, origValue)
        }}
        onClose={() => setInspectTarget(null)}
        onCopy={onCopyText}
      />
    </section>
  )
}
