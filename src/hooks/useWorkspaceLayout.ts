import { useCallback, useMemo, useRef, useState } from 'react'
import { jsonRecords } from '@/resultFormats'
import { ActiveDataPayload } from '@/components/results/ResultsPanel'
import { EDITOR_DEFAULT_HEIGHT, STARTER_SQL } from '@/utils/sessionHelpers'
import { SIDEBAR_DEFAULT_WIDTH } from '@/components/Sidebar'
import { JSON_PANEL_DEFAULT_WIDTH } from '@/components/results/JsonPanel'
import { WorkspaceState } from '@/workspaceState'

export interface QueryState {
  id: number
  value: string
  focus: boolean
}

export function useWorkspaceLayout() {
  const [query, setQuery] = useState<QueryState>({ id: 0, value: STARTER_SQL, focus: true })
  const [editorHeight, setEditorHeight] = useState(EDITOR_DEFAULT_HEIGHT)
  const [headerCollapsed, setHeaderCollapsed] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [jsonPanelWidth, setJsonPanelWidth] = useState(JSON_PANEL_DEFAULT_WIDTH)
  const [jsonPanelCollapsed, setJsonPanelCollapsed] = useState(true)
  const [activeResultData, setActiveResultData] = useState<ActiveDataPayload | null>(null)
  const [timezone, setTimezone] = useState<string | null>(null)
  const [systemTimezone, setSystemTimezone] = useState<string | null>(null)

  const sqlRef = useRef(STARTER_SQL)
  const selectionRef = useRef('')
  const seedIdRef = useRef(0)
  const splitRef = useRef<HTMLDivElement | null>(null)

  const seedEditor = useCallback((sql: string, focus = true) => {
    seedIdRef.current += 1
    sqlRef.current = sql
    setQuery({ id: seedIdRef.current, value: sql, focus })
  }, [])

  const handleSqlChange = useCallback((value: string) => {
    sqlRef.current = value
  }, [])

  const toggleHeaderCollapsed = useCallback(() => {
    setHeaderCollapsed((collapsed) => !collapsed)
  }, [])

  const hydrateLayout = useCallback((state: WorkspaceState) => {
    setSidebarCollapsed(state.sidebarCollapsed)
    setSidebarWidth(state.sidebarWidth)
    setJsonPanelCollapsed(state.jsonPanelCollapsed)
    setJsonPanelWidth(state.jsonPanelWidth)
    setHeaderCollapsed(state.headerCollapsed)
    setEditorHeight(state.editorHeight)
  }, [])

  const handleSelectionChange = useCallback((text: string) => {
    selectionRef.current = text
  }, [])

  const handleSplitPointerDown = useCallback((event: React.PointerEvent) => {
    if (event.button !== 0) return
    const container = splitRef.current
    if (!container) return
    event.preventDefault()

    const bounds = container.getBoundingClientRect()
    const move = (moveEvent: PointerEvent) => {
      const next = Math.min(Math.max(moveEvent.clientY - bounds.top, 140), bounds.height - 160)
      setEditorHeight(next)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }, [])

  const jsonPanelVisible = !jsonPanelCollapsed
  const jsonText = useMemo(
    () =>
      jsonPanelVisible && activeResultData && activeResultData.rows.length > 0
        ? jsonRecords(
            activeResultData.columnNames,
            activeResultData.rows,
            timezone ?? undefined,
            systemTimezone ?? undefined,
          )
        : '',
    [jsonPanelVisible, activeResultData, timezone, systemTimezone],
  )

  return {
    query,
    editorHeight,
    setEditorHeight,
    headerCollapsed,
    toggleHeaderCollapsed,
    hydrateLayout,
    sidebarWidth,
    setSidebarWidth,
    sidebarCollapsed,
    setSidebarCollapsed,
    jsonPanelWidth,
    setJsonPanelWidth,
    jsonPanelCollapsed,
    setJsonPanelCollapsed,
    activeResultData,
    setActiveResultData,
    timezone,
    setTimezone,
    systemTimezone,
    setSystemTimezone,
    sqlRef,
    selectionRef,
    splitRef,
    seedEditor,
    handleSqlChange,
    handleSelectionChange,
    handleSplitPointerDown,
    jsonPanelVisible,
    jsonText,
  }
}
