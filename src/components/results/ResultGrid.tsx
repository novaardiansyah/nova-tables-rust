import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from '@/components/common/Icon'
import CellEditor, { CellEditorController } from '@/components/results/ResultGridCell'
import { formatDateTime, isDateTimeString } from '@/resultFormats'
import { EditSource, isAutoIncrementPrimaryKey } from '@/edits'

const RENDER_LIMIT = 2000
const DATE_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/

function compareValues(left: unknown, right: unknown): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })
}

const FRAME_CURSORS: Record<string, string> = {
  nw: 'nwse-resize',
  n: 'ns-resize',
  ne: 'nesw-resize',
  e: 'ew-resize',
  se: 'nwse-resize',
  s: 'ns-resize',
  sw: 'nesw-resize',
  w: 'ew-resize',
}

const FRAME_HANDLES = [
  { id: 'nw', className: '-left-[4px] -top-[4px] cursor-nwse-resize' },
  { id: 'n', className: '-top-[4px] left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { id: 'ne', className: '-right-[4px] -top-[4px] cursor-nesw-resize' },
  { id: 'e', className: '-right-[4px] top-1/2 -translate-y-1/2 cursor-ew-resize' },
  { id: 'se', className: '-bottom-[4px] -right-[4px] cursor-nwse-resize' },
  { id: 's', className: '-bottom-[4px] left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { id: 'sw', className: '-bottom-[4px] -left-[4px] cursor-nesw-resize' },
  { id: 'w', className: '-left-[4px] top-1/2 -translate-y-1/2 cursor-ew-resize' },
]

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

export interface GridBounds {
  rowStart: number
  rowEnd: number
  colStart: number
  colEnd: number
}

export interface GridSelection {
  anchor: { row: number; col: number }
  focus: { row: number; col: number }
  rows?: number[]
}

function getSelectedRowList(selection: GridSelection | null, lastCol: number): number[] {
  if (!selection) return []
  if (selection.rows && selection.rows.length > 0) return selection.rows
  const colStart = Math.min(selection.anchor.col, selection.focus.col)
  const colEnd = Math.max(selection.anchor.col, selection.focus.col)
  if (colStart !== 0 || colEnd !== lastCol) return []
  const rowStart = Math.min(selection.anchor.row, selection.focus.row)
  const rowEnd = Math.max(selection.anchor.row, selection.focus.row)
  const list: number[] = []
  for (let r = rowStart; r <= rowEnd; r += 1) {
    list.push(r)
  }
  return list
}

export interface FrameDragData {
  corner: string
  base: GridBounds
  startX: number
  startY: number
  rowSize: number
  colSize: number
}

function frameResize(drag: FrameDragData, rowDelta: number, colDelta: number, rowCount: number, colCount: number): GridSelection {
  const { corner, base } = drag
  let { rowStart, rowEnd, colStart, colEnd } = base
  if (corner.includes('n')) rowStart = clamp(base.rowStart + rowDelta, 0, base.rowEnd)
  if (corner.includes('s')) rowEnd = clamp(base.rowEnd + rowDelta, base.rowStart, rowCount - 1)
  if (corner.includes('w')) colStart = clamp(base.colStart + colDelta, 0, base.colEnd)
  if (corner.includes('e')) colEnd = clamp(base.colEnd + colDelta, base.colStart, colCount - 1)
  return { anchor: { row: rowStart, col: colStart }, focus: { row: rowEnd, col: colEnd } }
}

function cellRect(table: HTMLElement | null, row: number, col: number): DOMRect | null {
  const node = table?.querySelector(`[data-cell="${row}:${col}"]`)
  return node ? node.getBoundingClientRect() : null
}

function frameRect(bounds: GridBounds | null, table: HTMLElement | null): { left: number; top: number; width: number; height: number } | null {
  if (!bounds || !table) return null
  const first = cellRect(table, bounds.rowStart, bounds.colStart)
  const last = cellRect(table, bounds.rowEnd, bounds.colEnd)
  if (!first || !last) return null
  const base = table.getBoundingClientRect()
  return {
    left: first.left - base.left,
    top: first.top - base.top,
    width: last.right - first.left,
    height: last.bottom - first.top,
  }
}

function editRange(active: { row: number; col: number }, bounds: GridBounds | null): GridBounds {
  const within =
    bounds &&
    active.row >= bounds.rowStart &&
    active.row <= bounds.rowEnd &&
    active.col >= bounds.colStart &&
    active.col <= bounds.colEnd
  if (!within) {
    return { rowStart: active.row, rowEnd: active.row, colStart: active.col, colEnd: active.col }
  }
  return bounds
}

export interface ResultColumn {
  name: string
  type?: string
  sourceSchema?: string | null
  sourceTable?: string | null
  sourceColumn?: string | null
  [key: string]: unknown
}

export interface ResultRelation {
  column: string
  referencedTable: string
  referencedColumn: string
  sourceSchema?: string | null
  sourceTable?: string | null
  [key: string]: unknown
}

export interface ResultGridProps {
  columns: ResultColumn[]
  rows: unknown[][]
  timezone?: string
  systemTimezone?: string
  relations?: ResultRelation[] | null
  onRelationClick?: (relation: ResultRelation, value: unknown) => void
  driverType?: string | null
  selection?: GridSelection | null
  onSelectionChange?: React.Dispatch<React.SetStateAction<GridSelection | null>>
  onCellContextMenu?: (x: number, y: number, columnIndex: number, origIndex: number) => void
  onHeaderContextMenu?: (x: number, y: number, columnIndex: number) => void
  editable?: boolean
  editableColumns?: Set<string> | null
  editing?: boolean
  edits?: Record<string, { value: unknown; original?: unknown }>
  onCellChange?: (row: number, columnName: string, nextValue: unknown, prevValue: unknown) => void
  onStartEdit?: () => void
  onInspectCell?: (columnIndex: number, origIndex: number) => void
  deleteMode?: boolean
  deletingRows?: number[]
  creatingRows?: number[]
  editSource?: EditSource | null
  onDeleteRows?: (rowsOrStart: number[] | number, maybeEnd?: number) => void
  onNewRow?: () => void
  onDuplicateRow?: (rowIndex: number) => void
  onActivate?: () => void
}

export default function ResultGrid({
  columns,
  rows,
  timezone = 'UTC',
  systemTimezone = 'UTC',
  relations,
  onRelationClick,
  selection = null,
  onSelectionChange,
  onCellContextMenu,
  onHeaderContextMenu,
  editable = false,
  editableColumns = null,
  editing = false,
  edits = {},
  onCellChange,
  onStartEdit,
  onInspectCell,
  deleteMode = false,
  deletingRows = [],
  creatingRows = [],
  editSource = null,
  onDeleteRows,
  onNewRow,
  onDuplicateRow,
  onActivate,
  driverType,
}: ResultGridProps) {
  const [sort, setSort] = useState<{ index: number; direction: 'asc' | 'desc' } | null>(null)
  const [active, setActive] = useState<{ row: number; col: number } | null>(null)
  const [frames, setFrames] = useState<{ left: number; top: number; width: number; height: number }[]>([])
  const [frameDragging, setFrameDragging] = useState(false)
  const draggingRef = useRef(false)
  const draggedRef = useRef(false)
  const preClickBoundsRef = useRef<GridBounds | null>(null)
  const frameDragRef = useRef<FrameDragData | null>(null)
  const tableRef = useRef<HTMLTableElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const gridFocusedRef = useRef(false)
  const editorRef = useRef<CellEditorController | null>(null)

  useEffect(() => {
    const trackFocus = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      const insideGrid = Boolean(containerRef.current?.contains(target))
      gridFocusedRef.current = insideGrid
      if (
        insideGrid &&
        !editorRef.current?.contains(target) &&
        target?.tagName !== 'INPUT' &&
        target?.tagName !== 'TEXTAREA' &&
        target?.tagName !== 'SELECT' &&
        !target?.isContentEditable
      ) {
        containerRef.current?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('mousedown', trackFocus, true)
    return () => window.removeEventListener('mousedown', trackFocus, true)
  }, [])

  useEffect(() => {
    setSort(null)
  }, [rows])

  useEffect(() => {
    if (!active) return undefined
    const commitOutside = (event: MouseEvent) => {
      const editor = editorRef.current
      if (!editor || editor.contains(event.target as Node)) return
      editor.commit()
    }
    window.addEventListener('mousedown', commitOutside, true)
    return () => window.removeEventListener('mousedown', commitOutside, true)
  }, [active])

  useEffect(() => {
    setActive(null)
  }, [editable, rows])

  useEffect(() => {
    if (!editing) setActive(null)
  }, [editing])

  useEffect(() => {
    const stop = () => {
      draggingRef.current = false
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.setTimeout(() => {
        draggedRef.current = false
      }, 0)
    }
    window.addEventListener('mouseup', stop)
    return () => window.removeEventListener('mouseup', stop)
  }, [])

  const orderedRows = useMemo(() => {
    const entries = rows.map((row, origIndex) => ({ row, origIndex }))
    if (!sort || sort.index >= columns.length) return entries

    const factor = sort.direction === 'asc' ? 1 : -1
    const columnIndex = sort.index

    return entries.sort((left, right) => {
      const leftValue = left.row[columnIndex]
      const rightValue = right.row[columnIndex]
      const leftEmpty = leftValue === null || leftValue === undefined
      const rightEmpty = rightValue === null || rightValue === undefined
      if (leftEmpty || rightEmpty) {
        if (leftEmpty && rightEmpty) return 0
        return leftEmpty ? 1 : -1
      }
      return factor * compareValues(leftValue, rightValue)
    })
  }, [columns.length, rows, sort])

  const visibleRows = useMemo(
    () => (orderedRows.length > RENDER_LIMIT ? orderedRows.slice(0, RENDER_LIMIT) : orderedRows),
    [orderedRows],
  )

  const handleSort = (index: number) => {
    setSort((prev) => {
      if (!prev || prev.index !== index) return { index, direction: 'asc' }
      if (prev.direction === 'asc') return { index, direction: 'desc' }
      return null
    })
  }

  const relationMap = useMemo(() => {
    const byName = new Map<string, ResultRelation>()
    const bySource = new Map<string, ResultRelation>()
    const tablesWithRelations = new Set<string>()
    for (const relation of relations ?? []) {
      const colKey = String(relation.column).toLowerCase()
      if (!byName.has(colKey)) {
        byName.set(colKey, relation)
      }
      if (relation.sourceTable) {
        const tableKey = String(relation.sourceTable).toLowerCase()
        tablesWithRelations.add(tableKey)
        if (relation.sourceSchema) {
          bySource.set(`${String(relation.sourceSchema).toLowerCase()}.${tableKey}.${colKey}`, relation)
        }
        bySource.set(`${tableKey}.${colKey}`, relation)
      }
    }
    return { byName, bySource, tablesWithRelations }
  }, [relations])

  const columnRelations = useMemo(
    () =>
      columns.map((column) => {
        const sourceTable = typeof column.sourceTable === 'string' ? column.sourceTable.toLowerCase() : ''
        const sourceSchema = typeof column.sourceSchema === 'string' ? column.sourceSchema.toLowerCase() : ''
        const sourceColumn = typeof column.sourceColumn === 'string' ? column.sourceColumn.toLowerCase() : ''
        if (sourceTable && sourceColumn) {
          if (sourceSchema) {
            const exact = relationMap.bySource.get(`${sourceSchema}.${sourceTable}.${sourceColumn}`)
            if (exact) return exact
          }
          const byTableCol = relationMap.bySource.get(`${sourceTable}.${sourceColumn}`)
          if (byTableCol) return byTableCol
          if (relationMap.tablesWithRelations.has(sourceTable)) return null
        }
        return relationMap.byName.get(String(column.name).toLowerCase()) ?? null
      }),
    [columns, relationMap],
  )

  const columnEditable = (columnIndex: number, origIndex?: number) => {
    if (!editable) return false
    const column = columns[columnIndex]
    if (!column) return false
    if (typeof origIndex === 'number' && creatingRows.includes(origIndex)) {
      if (isAutoIncrementPrimaryKey(column.name, editSource, columns)) {
        return false
      }
    }
    if (!editableColumns) return true
    return editableColumns.has(column.name)
  }

  const prevCreatingRowsLengthRef = useRef(0)
  useEffect(() => {
    if (creatingRows.length > prevCreatingRowsLengthRef.current) {
      const firstCol = columns.findIndex((_, idx) => columnEditable(idx, 0))
      if (firstCol !== -1) {
        onStartEdit?.()
        onActivate?.()
        setActive({ row: 0, col: firstCol })
        if (onSelectionChange) {
          onSelectionChange({ anchor: { row: 0, col: firstCol }, focus: { row: 0, col: firstCol } })
        }
      }
    }
    prevCreatingRowsLengthRef.current = creatingRows.length
  }, [creatingRows.length, columns, onSelectionChange, onStartEdit, onActivate])

  const numericColumns = useMemo(
    () =>
      columns.map((_, index) => {
        let hasNumber = false
        for (const entry of visibleRows) {
          const value = entry.row[index]
          if (value === null || value === undefined) continue
          if (typeof value !== 'number') return false
          hasNumber = true
        }
        return hasNumber
      }),
    [columns, visibleRows],
  )

  const cellValue = (origIndex: number, columnIndex: number) => rows[origIndex]?.[columnIndex]

  const bounds = useMemo<GridBounds | null>(() => {
    if (!selection) return null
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
  }, [selection])

  const selectedRowSet = useMemo(
    () => (selection?.rows && selection.rows.length > 0 ? new Set(selection.rows) : null),
    [selection?.rows],
  )

  const hasNonContiguousRows = Boolean(
    selection?.rows &&
      bounds &&
      (selection.rows.length !== bounds.rowEnd - bounds.rowStart + 1 ||
        selection.rows.some((row, idx) => row !== bounds.rowStart + idx)),
  )

  const inSelection = (origIndex: number, colIndex: number) =>
    Boolean(
      bounds &&
        (selectedRowSet
          ? selectedRowSet.has(origIndex)
          : origIndex >= bounds.rowStart && origIndex <= bounds.rowEnd) &&
        colIndex >= bounds.colStart &&
        colIndex <= bounds.colEnd,
    )

  const rowSelected = (origIndex: number) =>
    Boolean(
      bounds &&
        (selectedRowSet
          ? selectedRowSet.has(origIndex)
          : origIndex >= bounds.rowStart && origIndex <= bounds.rowEnd),
    )

  const handleCellDoubleClick = (event: React.MouseEvent, origIndex: number, columnIndex: number) => {
    if (draggedRef.current || event.shiftKey) return
    if (!onCellChange || !columnEditable(columnIndex, origIndex)) return
    const captured = preClickBoundsRef.current
    preClickBoundsRef.current = null
    const block =
      captured &&
      (captured.rowStart !== captured.rowEnd || captured.colStart !== captured.colEnd) &&
      origIndex >= captured.rowStart &&
      origIndex <= captured.rowEnd &&
      columnIndex >= captured.colStart &&
      columnIndex <= captured.colEnd
    if (block && onSelectionChange) {
      onSelectionChange({
        anchor: { row: captured.rowStart, col: captured.colStart },
        focus: { row: captured.rowEnd, col: captured.colEnd },
      })
    }
    onStartEdit?.()
    setActive({ row: origIndex, col: columnIndex })
  }

  const handleCellContextMenu = (event: React.MouseEvent, origIndex: number, columnIndex: number) => {
    event.preventDefault()
    setActive(null)
    if (!inSelection(origIndex, columnIndex) && onSelectionChange) {
      onSelectionChange({ anchor: { row: origIndex, col: columnIndex }, focus: { row: origIndex, col: columnIndex } })
    }
    onCellContextMenu?.(event.clientX, event.clientY, columnIndex, origIndex)
  }

  const beginDrag = (
    event: React.MouseEvent,
    anchor: { row: number; col: number },
    focus: { row: number; col: number },
  ) => {
    event.preventDefault()
    event.stopPropagation()
    draggingRef.current = true
    document.body.style.userSelect = 'none'
    onActivate?.()
    if (onSelectionChange) onSelectionChange({ anchor, focus })
  }

  const handleCellMouseDown = (event: React.MouseEvent, origIndex: number, columnIndex: number) => {
    if (event.button !== 0 || !onSelectionChange) return
    if (event.detail === 1) preClickBoundsRef.current = bounds
    const cell = { row: origIndex, col: columnIndex }
    beginDrag(event, event.shiftKey && selection ? selection.anchor : cell, cell)
  }

  const handleCellMouseEnter = (origIndex: number, columnIndex: number) => {
    if (!draggingRef.current || !onSelectionChange) return
    draggedRef.current = true
    onSelectionChange((current) =>
      current ? { anchor: current.anchor, focus: { row: origIndex, col: columnIndex } } : current,
    )
  }

  const handleRowHeaderMouseDown = (event: React.MouseEvent, origIndex: number) => {
    if (event.button !== 0 || !onSelectionChange) return
    const last = Math.max(columns.length - 1, 0)

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      event.stopPropagation()
      draggingRef.current = false
      onActivate?.()

      onSelectionChange((current) => {
        const existingRows = getSelectedRowList(current, last)
        if (event.shiftKey && current) {
          const anchorRow = current.anchor.row
          const start = Math.min(anchorRow, origIndex)
          const end = Math.max(anchorRow, origIndex)
          const merged = new Set(existingRows)
          for (let r = start; r <= end; r += 1) {
            merged.add(r)
          }
          const nextRows = Array.from(merged).sort((a, b) => a - b)
          return {
            anchor: { row: anchorRow, col: 0 },
            focus: { row: origIndex, col: last },
            rows: nextRows,
          }
        }

        const exists = existingRows.includes(origIndex)
        const nextRows = exists
          ? existingRows.filter((r) => r !== origIndex)
          : [...existingRows, origIndex].sort((a, b) => a - b)

        if (nextRows.length === 0) return null

        const nextAnchorRow = exists
          ? current && current.anchor.row !== origIndex
            ? current.anchor.row
            : nextRows[nextRows.length - 1]
          : origIndex

        return {
          anchor: { row: nextAnchorRow, col: 0 },
          focus: { row: nextRows[nextRows.length - 1], col: last },
          rows: nextRows,
        }
      })
      return
    }

    const cell = { row: origIndex, col: last }
    beginDrag(
      event,
      event.shiftKey && selection ? { row: selection.anchor.row, col: 0 } : { row: origIndex, col: 0 },
      cell,
    )
  }

  const handleRowHeaderMouseEnter = (origIndex: number) => {
    if (!draggingRef.current || !onSelectionChange) return
    draggedRef.current = true
    const last = Math.max(columns.length - 1, 0)
    onSelectionChange((current) =>
      current ? { anchor: current.anchor, focus: { row: origIndex, col: last } } : current,
    )
  }

  const startFrameDrag = (event: React.MouseEvent, corner: string) => {
    if (event.button !== 0 || !bounds) return
    const table = tableRef.current
    const top = cellRect(table, bounds.rowStart, bounds.colStart)
    const bottom = cellRect(table, bounds.rowEnd, bounds.colEnd)
    if (!top || !bottom) return
    event.preventDefault()
    event.stopPropagation()
    draggingRef.current = false
    document.body.style.userSelect = 'none'
    document.body.style.cursor = FRAME_CURSORS[corner] || 'default'
    frameDragRef.current = {
      corner,
      base: bounds,
      startX: event.clientX,
      startY: event.clientY,
      rowSize: corner.includes('n') ? top.height : bottom.height,
      colSize: corner.includes('w') ? top.width : bottom.width,
    }
    setFrameDragging(true)
  }

  const handleFrameMove = useCallback(
    (event: MouseEvent) => {
      const drag = frameDragRef.current
      if (!drag) return
      const rowDelta = drag.rowSize > 0 ? Math.round((event.clientY - drag.startY) / drag.rowSize) : 0
      const colDelta = drag.colSize > 0 ? Math.round((event.clientX - drag.startX) / drag.colSize) : 0
      onSelectionChange?.(frameResize(drag, rowDelta, colDelta, rows.length, columns.length))
    },
    [columns.length, onSelectionChange, rows.length],
  )

  const endFrameDrag = useCallback(() => {
    frameDragRef.current = null
    setFrameDragging(false)
    document.body.style.cursor = ''
    window.setTimeout(() => {
      draggedRef.current = false
    }, 0)
  }, [])

  useEffect(() => {
    if (!frameDragging) return
    window.addEventListener('mousemove', handleFrameMove)
    window.addEventListener('mouseup', endFrameDrag)
    return () => {
      window.removeEventListener('mousemove', handleFrameMove)
      window.removeEventListener('mouseup', endFrameDrag)
    }
  }, [endFrameDrag, frameDragging, handleFrameMove])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable ||
        target?.closest?.('.monaco-editor')
      ) {
        return
      }

      if (!gridFocusedRef.current) return

      if (event.key === 'Delete') {
        if (!bounds || active || !onDeleteRows) return
        event.preventDefault()
        if (selection?.rows && selection.rows.length > 0) {
          onDeleteRows(selection.rows)
          return
        }
        const rowIndexes: number[] = []
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
          rowIndexes.push(r)
        }
        onDeleteRows(rowIndexes)
        return
      }

      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return

      const key = event.key.toLowerCase()
      if (key === 'a' && !active && onSelectionChange && rows.length > 0 && columns.length > 0) {
        event.preventDefault()
        event.stopPropagation()
        onSelectionChange({
          anchor: { row: 0, col: 0 },
          focus: { row: rows.length - 1, col: columns.length - 1 },
        })
        return
      }
      if (key === 'n' && onNewRow) {
        event.preventDefault()
        event.stopPropagation()
        onStartEdit?.()
        onNewRow()
        return
      }
      if (key === 'd' && onDuplicateRow && bounds && bounds.rowStart < rows.length) {
        event.preventDefault()
        event.stopPropagation()
        onStartEdit?.()
        onDuplicateRow(bounds.rowStart)
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [active, bounds, columns.length, onDeleteRows, onDuplicateRow, onNewRow, onSelectionChange, onStartEdit, rows.length, selection?.rows])

  const commitEdit = (value: unknown) => {
    if (!active || !onCellChange) return
    const unchanged = value === cellValue(active.row, active.col)
    setActive(null)
    if (unchanged) return
    const range = editRange(active, bounds)
    for (let row = range.rowStart; row <= range.rowEnd; row += 1) {
      if (selectedRowSet && !selectedRowSet.has(row)) continue
      for (let col = range.colStart; col <= range.colEnd; col += 1) {
        const column = columns[col]
        if (!column || !columnEditable(col)) continue
        onCellChange(row, column.name, value, cellValue(row, col))
      }
    }
  }

  const cancelEdit = () => setActive(null)

  useLayoutEffect(() => {
    const measure = () => {
      const table = tableRef.current
      let next: { left: number; top: number; width: number; height: number }[] = []
      if (bounds && table) {
        if (selectedRowSet) {
          let runStart: number | null = null
          let runEnd: number | null = null
          const pushRun = () => {
            if (runStart === null || runEnd === null) return
            const rect = frameRect(
              {
                rowStart: runStart,
                rowEnd: runEnd,
                colStart: bounds.colStart,
                colEnd: bounds.colEnd,
              },
              table,
            )
            if (rect) next.push(rect)
            runStart = null
            runEnd = null
          }
          for (let i = 0; i < visibleRows.length; i += 1) {
            const orig = visibleRows[i].origIndex
            if (selectedRowSet.has(orig)) {
              if (runStart === null) runStart = orig
              runEnd = orig
            } else {
              pushRun()
            }
          }
          pushRun()
        } else {
          const rect = frameRect(bounds, table)
          if (rect) next = [rect]
        }
      }

      setFrames((current) => {
        if (
          current.length === next.length &&
          current.every(
            (item, idx) =>
              item.left === next[idx].left &&
              item.top === next[idx].top &&
              item.width === next[idx].width &&
              item.height === next[idx].height,
          )
        ) {
          return current
        }
        return next
      })
    }

    measure()
    const table = tableRef.current
    if (!table) return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(table)
    return () => observer.disconnect()
  }, [bounds, rows, selectedRowSet, sort, visibleRows])

  if (rows.length === 0 && columns.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-[var(--grid-font-size)] text-text-muted">Query returned no rows</p>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="h-full select-none overflow-auto outline-none"
      onContextMenu={(event) => {
        if (visibleRows.length === 0) {
          event.preventDefault()
          onCellContextMenu?.(event.clientX, event.clientY, 0, 0)
        }
      }}
    >
      <div className="relative min-w-full">
        <table
          ref={tableRef}
          className="min-w-full border-separate border-spacing-0"
          style={{ fontFamily: 'var(--grid-font-family)', fontSize: 'var(--grid-font-size)' }}
        >
          <thead
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
          >
            <tr>
              <th className="sticky left-0 top-0 z-30 w-12 border-b border-r border-line bg-elevated px-2 py-1.5 text-right text-[length:calc(var(--grid-font-size)-2px)] font-medium text-text-faint">
                #
              </th>
              {columns.map((column, index) => (
                <th
                  key={`${column.name}-${index}`}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    onHeaderContextMenu?.(event.clientX, event.clientY, index)
                  }}
                  className={`sticky top-0 z-20 whitespace-nowrap border-b border-line bg-elevated text-[length:calc(var(--grid-font-size)-1px)] font-semibold tracking-wide text-text-soft ${
                    numericColumns[index] ? 'text-right' : 'text-left'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSort(index)}
                    className={`group/sort flex w-full items-center gap-1.5 px-3 py-1.5 hover:text-text ${
                      numericColumns[index] ? 'justify-end' : ''
                    }`}
                  >
                    <span>{column.name}</span>
                    <Icon
                      name={
                        sort?.index === index
                          ? sort.direction === 'asc'
                            ? 'sort-asc'
                            : 'sort-desc'
                          : 'sort-idle'
                      }
                      size={11}
                      className={`shrink-0 ${
                        sort?.index === index
                          ? 'text-accent'
                          : 'text-text-faint opacity-0 group-hover/sort:opacity-100'
                      }`}
                    />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={(columns.length || 1) + 1}
                  className="px-4 py-16 text-center text-[length:var(--app-text-12)] text-text-muted"
                  onContextMenu={(event) => {
                    event.preventDefault()
                    onCellContextMenu?.(event.clientX, event.clientY, 0, 0)
                  }}
                >
                  {rows.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line-strong bg-elevated text-text-faint">
                        <Icon name="grid" size={16} />
                      </span>
                      <span className="font-medium text-text-soft">Query succeeded with no rows</span>
                      <span className="text-[length:var(--app-text-11)] text-text-faint">
                        {columns.length} column{columns.length === 1 ? '' : 's'} returned, but the result set is empty.
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line-strong bg-elevated text-text-faint">
                        <Icon name="filter" size={16} />
                      </span>
                      <span className="font-medium text-text-soft">No rows match the filter</span>
                      <span className="text-[length:var(--app-text-11)] text-text-faint">
                        Try modifying your conditions or resetting the filter.
                      </span>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              visibleRows.map(({ row, origIndex }, visibleIdx) => {
                const isCreating = creatingRows.includes(origIndex)
                return (
                  <tr
                    key={origIndex}
                    className={`group ${rowSelected(origIndex) ? 'bg-tint/[0.04]' : ''} ${
                      deleteMode && deletingRows.includes(origIndex)
                        ? 'bg-danger/[0.08]'
                        : isCreating
                          ? 'bg-success/[0.04]'
                          : ''
                    }`}
                  >
                    <td
                      onMouseDown={(event) => handleRowHeaderMouseDown(event, origIndex)}
                      onMouseEnter={() => handleRowHeaderMouseEnter(origIndex)}
                      className={`sticky left-0 z-10 cursor-pointer border-b border-r border-line px-2 py-[5px] text-right font-mono text-[length:calc(var(--grid-font-size)-2px)] text-text-faint group-hover:bg-row-hover ${
                        deleteMode && deletingRows.includes(origIndex)
                          ? 'bg-danger/30'
                          : isCreating
                            ? 'bg-success/20 text-success font-semibold'
                            : rowSelected(origIndex)
                              ? 'bg-elevated'
                              : 'bg-surface'
                      }`}
                    >
                      {isCreating ? '+' : visibleIdx + 1}
                    </td>
                    {columns.map((column, colIndex) => {
                      const cellKey = `${origIndex}:${column.name}`
                      const dirty = cellKey in edits
                      const isAutoIncPk = isCreating && isAutoIncrementPrimaryKey(column.name, editSource, columns)
                      const display = isAutoIncPk ? '' : dirty ? edits[cellKey].value : row[colIndex]
                      const isColEditable = columnEditable(colIndex, origIndex)
                      return (
                        <td
                          key={column.name}
                          data-cell={`${origIndex}:${colIndex}`}
                          onDoubleClick={(event) => handleCellDoubleClick(event, origIndex, colIndex)}
                          onMouseDown={(event) => handleCellMouseDown(event, origIndex, colIndex)}
                          onMouseEnter={() => handleCellMouseEnter(origIndex, colIndex)}
                          onContextMenu={(event) => handleCellContextMenu(event, origIndex, colIndex)}
                          title={isAutoIncPk ? 'Auto-increment' : dirty ? (isCreating ? 'Pending insert' : 'Pending update') : undefined}
                          className={`relative whitespace-nowrap border-b border-line/70 px-3 py-[5px] group-hover:bg-row-hover ${
                            numericColumns[colIndex] ? 'text-right tabular-nums' : ''
                          } ${
                            deleteMode && deletingRows.includes(origIndex)
                              ? 'bg-danger/[0.06]'
                              : inSelection(origIndex, colIndex)
                                ? 'bg-accent/[0.12]'
                                : dirty
                                  ? 'bg-warning/[0.08]'
                                  : isCreating
                                    ? 'bg-success/[0.02]'
                                    : ''
                          } ${
                            editable && isColEditable ? 'cursor-text' : ''
                          }`}
                        >
                          {active?.row === origIndex && active?.col === colIndex && !isAutoIncPk ? (
                            <CellEditor
                              value={isDateTimeString(display) ? formatDateTime(display, timezone, systemTimezone) : display}
                              onCommit={commitEdit}
                              onCancel={cancelEdit}
                              controllerRef={editorRef}
                              driverType={driverType}
                            />
                          ) : columnRelations[colIndex] && display !== null && display !== undefined && display !== '' ? (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation()
                                if (onRelationClick && columnRelations[colIndex]) {
                                  onRelationClick(columnRelations[colIndex]!, display)
                                }
                              }}
                              title={`Navigate to ${columnRelations[colIndex]?.referencedTable} (${columnRelations[colIndex]?.referencedColumn} = ${String(display)})`}
                              className="cursor-pointer border-b border-dashed border-text-muted/50 hover:border-text-soft"
                            >
                              {isDateTimeString(display) ? formatDateTime(display, timezone, systemTimezone) : String(display)}
                            </button>
                          ) : (
                            <Cell value={display} timezone={timezone} systemTimezone={systemTimezone} />
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>

        {frames.map((box, index) => (
          <div
            key={index}
            className="pointer-events-none absolute z-[5] border-2 border-accent"
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          >
            {frames.length === 1 && !hasNonContiguousRows
              ? FRAME_HANDLES.map((handle) => (
                  <span
                    key={handle.id}
                    onMouseDown={(event) => startFrameDrag(event, handle.id)}
                    className={`absolute h-2 w-2 rounded-[2px] border border-accent bg-elevated ${handle.className} ${
                      frameDragging ? 'pointer-events-none' : 'pointer-events-auto'
                    }`}
                  />
                ))
              : null}
          </div>
        ))}
      </div>

      {orderedRows.length > RENDER_LIMIT ? (
        <p className="px-3 py-2 text-[length:calc(var(--grid-font-size)-1px)] text-text-muted">
          Showing the first {RENDER_LIMIT.toLocaleString()} of {orderedRows.length.toLocaleString()} rows.
        </p>
      ) : null}
    </div>
  )
}

function Cell({
  value,
  timezone,
  systemTimezone,
}: {
  value: unknown
  timezone?: string
  systemTimezone?: string
}) {
  if (value === '') {
    return <span className="font-mono text-[length:calc(var(--grid-font-size)-1px)] italic text-text-faint"></span>
  }

  if (value && typeof value === 'object' && 'special' in value) {
    return <span className="font-mono text-[length:calc(var(--grid-font-size)-1px)] text-warning">{String((value as { special: unknown }).special)}</span>
  }

  if (value === null || value === undefined) {
    return <span className="font-mono text-[length:calc(var(--grid-font-size)-1px)] italic text-text-faint">NULL</span>
  }

  if (typeof value === 'number') {
    return <span className="text-text">{String(value)}</span>
  }

  const rawText = String(value)
  const isDate = isDateTimeString(rawText) || DATE_RE.test(rawText)
  const text = isDate ? formatDateTime(rawText, timezone, systemTimezone) : rawText

  return (
    <span
      className={`inline-block max-w-[420px] truncate align-bottom ${
        isDate ? 'text-info' : 'text-text'
      }`}
    >
      {text}
    </span>
  )
}
