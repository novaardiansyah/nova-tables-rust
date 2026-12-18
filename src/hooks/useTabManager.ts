import { useCallback, useState } from 'react'
import { SessionTab, SessionData, IDLE_QUERY, createTab, nextQueryTitle, queryTitle } from '@/utils/sessionHelpers'
import { EditSource } from '@/edits'
import { SavedQueryItem } from '@/api'
import { isDesignDirty } from '@/designSql'

export interface OpenTabOptions {
  allowDuplicateTitle?: boolean
  onOpened?: (tabId: string) => void
}

export interface DuplicateTabRequest {
  connectionId: string
  existingTabId: string
  title: string
  sql: string
  editSource: EditSource | null
  savedQuery: SavedQueryItem | null
  onOpened?: (tabId: string) => void
}

export interface UseTabManagerProps {
  activeSession: () => SessionData | null
  patchSession: (connectionId: string, patch: Partial<SessionData>) => void
  updateTab: (connectionId: string, tabId: string, patch: Partial<SessionTab> | ((tab: SessionTab) => Partial<SessionTab>)) => void
  setSessions: React.Dispatch<React.SetStateAction<Record<string, SessionData>>>
  seedEditor: (sql: string, focus?: boolean) => void
  sqlRef: React.MutableRefObject<string>
  tabIdRef: React.MutableRefObject<number>
  setEditConfirmTarget: React.Dispatch<React.SetStateAction<{ type: string; tabId?: string; sql?: string } | null>>
  setEditConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  setDeleteConfirmTarget: React.Dispatch<React.SetStateAction<{ type: string; tabId?: string; sql?: string } | null>>
  setDeleteConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
}

export function useTabManager({
  activeSession,
  patchSession,
  updateTab,
  setSessions,
  seedEditor,
  sqlRef,
  tabIdRef,
  setEditConfirmTarget,
  setEditConfirmOpen,
  setDeleteConfirmTarget,
  setDeleteConfirmOpen,
}: UseTabManagerProps) {
  const [duplicateTabRequest, setDuplicateTabRequest] = useState<DuplicateTabRequest | null>(null)

  const createAndActivateTab = useCallback(
    (
      connectionId: string,
      title: string,
      sql: string,
      editSource: EditSource | null = null,
      savedQuery: SavedQueryItem | null = null,
    ) => {
      tabIdRef.current += 1
      const id = `tab-${tabIdRef.current}`
      const liveSql = sqlRef.current
      setSessions((prev) => {
        const current = prev[connectionId]
        if (!current) return prev
        return {
          ...prev,
          [connectionId]: {
            ...current,
            tabs: [
              ...current.tabs.map((tab) => (tab.id === current.activeTabId ? { ...tab, sql: liveSql } : tab)),
              createTab(id, title, sql, editSource, savedQuery),
            ],
            activeTabId: id,
          },
        }
      })
      seedEditor(sql)
      return id
    },
    [seedEditor, sqlRef, tabIdRef, setSessions],
  )

  const openTab = useCallback(
    (
      connectionId: string,
      title: string,
      sql: string,
      editSource: EditSource | null = null,
      savedQuery: SavedQueryItem | null = null,
      options?: OpenTabOptions,
    ) => {
      const current = activeSession()
      if (!options?.allowDuplicateTitle && current && current.connectionId === connectionId) {
        const normalizedTitle = title.trim().toLowerCase()
        const existing = current.tabs.find(
          (tab) => tab.kind === 'query' && tab.title.trim().toLowerCase() === normalizedTitle,
        )
        if (existing) {
          setDuplicateTabRequest({
            connectionId,
            existingTabId: existing.id,
            title,
            sql,
            editSource,
            savedQuery,
            onOpened: options?.onOpened,
          })
          return ''
        }
      }
      const id = createAndActivateTab(connectionId, title, sql, editSource, savedQuery)
      options?.onOpened?.(id)
      return id
    },
    [activeSession, createAndActivateTab],
  )

  const handleResolveDuplicateTab = useCallback(
    (action: 'overwrite' | 'new' | 'cancel') => {
      const req = duplicateTabRequest
      setDuplicateTabRequest(null)
      if (!req || action === 'cancel') return

      if (action === 'new') {
        const id = createAndActivateTab(req.connectionId, req.title, req.sql, req.editSource, req.savedQuery)
        req.onOpened?.(id)
        return
      }

      const liveSql = sqlRef.current
      setSessions((prev) => {
        const current = prev[req.connectionId]
        if (!current) return prev
        return {
          ...prev,
          [req.connectionId]: {
            ...current,
            tabs: current.tabs.map((tab) => {
              const syncedTab = tab.id === current.activeTabId ? { ...tab, sql: liveSql } : tab
              if (syncedTab.id !== req.existingTabId) return syncedTab
              return {
                ...syncedTab,
                title: req.title,
                sql: req.sql,
                editSource: req.editSource,
                savedQueryId: req.savedQuery?.id ?? null,
                savedQueryName: req.savedQuery?.name ?? null,
                savedQueryDatabase: (req.savedQuery?.databaseName ?? req.savedQuery?.database) ?? null,
                state: IDLE_QUERY,
                activeSet: 0,
                relations: [],
                edits: {},
                deletingRows: [],
                creatingRows: [],
                editMode: false,
                lastExecutedSql: null,
                baseSql: undefined,
                filterConditions: [],
                executionPlan: null,
              }
            }),
            activeTabId: req.existingTabId,
          },
        }
      })
      seedEditor(req.sql)
      req.onOpened?.(req.existingTabId)
    },
    [createAndActivateTab, duplicateTabRequest, seedEditor, setSessions, sqlRef],
  )

  const handleTogglePin = useCallback(
    (tabId: string) => {
      const current = activeSession()
      if (!current) return
      const index = current.tabs.findIndex((tab) => tab.id === tabId)
      if (index === -1) return

      const liveSql = sqlRef.current
      const syncedTabs = current.tabs.map((tab) =>
        tab.id === current.activeTabId ? { ...tab, sql: liveSql } : tab,
      )
      const target = syncedTabs[index]
      const nextPinned = !target.pinned
      const remaining = syncedTabs.filter((tab) => tab.id !== tabId)

      let lastPinnedIndex = -1
      for (let i = 0; i < remaining.length; i += 1) {
        if (remaining[i].pinned) lastPinnedIndex = i
      }

      const insertIndex = lastPinnedIndex + 1
      const nextTabs = [...remaining]
      nextTabs.splice(insertIndex, 0, { ...target, pinned: nextPinned })

      patchSession(current.connectionId, { tabs: nextTabs })
    },
    [activeSession, patchSession, sqlRef],
  )

  const handleCloseTab = useCallback(
    (tabId: string, force = false) => {
      const current = activeSession()
      if (!current) return
      const index = current.tabs.findIndex((tab) => tab.id === tabId)
      if (index === -1) return
      const tab = current.tabs[index]
      if (tab?.pinned && !force) {
        handleTogglePin(tabId)
        return
      }
      if (!force) {
        if (tab && (Object.keys(tab.edits || {}).length > 0 || (tab.creatingRows && tab.creatingRows.length > 0))) {
          setEditConfirmTarget({ type: 'close-tab', tabId })
          setEditConfirmOpen(true)
          return
        }
        if (tab && tab.deletingRows && tab.deletingRows.length > 0) {
          setDeleteConfirmTarget({ type: 'close-tab', tabId })
          setDeleteConfirmOpen(true)
          return
        }
        if (tab && tab.kind === 'design' && isDesignDirty(tab, current.connection?.driverType)) {
          setEditConfirmTarget({ type: 'close-tab', tabId })
          setEditConfirmOpen(true)
          return
        }
      }

      const remaining = current.tabs.filter((tab) => tab.id !== tabId)

      if (remaining.length === 0) {
        tabIdRef.current += 1
        const createdTab = createTab(`tab-${tabIdRef.current}`, queryTitle(1), '')
        patchSession(current.connectionId, { tabs: [createdTab], activeTabId: createdTab.id })
        seedEditor(createdTab.sql)
        return
      }

      if (tabId !== current.activeTabId) {
        patchSession(current.connectionId, { tabs: remaining })
        return
      }

      const neighbour = remaining[Math.min(index, remaining.length - 1)]
      patchSession(current.connectionId, { tabs: remaining, activeTabId: neighbour.id })
      seedEditor(neighbour.sql)
    },
    [activeSession, handleTogglePin, patchSession, seedEditor, tabIdRef, setEditConfirmTarget, setEditConfirmOpen, setDeleteConfirmTarget, setDeleteConfirmOpen],
  )

  const syncLiveSql = useCallback((connectionId: string, tabId: string) => {
    const sql = sqlRef.current
    setSessions((prev) => {
      const current = prev[connectionId]
      if (!current) return prev
      return {
        ...prev,
        [connectionId]: {
          ...current,
          tabs: current.tabs.map((tab) => (tab.id === tabId ? { ...tab, sql } : tab)),
        },
      }
    })
  }, [sqlRef, setSessions])

  const handleSelectTab = useCallback(
    (tabId: string) => {
      const current = activeSession()
      if (!current || tabId === current.activeTabId) return
      const next = current.tabs.find((tab) => tab.id === tabId)
      if (!next) return
      syncLiveSql(current.connectionId, current.activeTabId)
      patchSession(current.connectionId, { activeTabId: tabId })
      seedEditor(next.sql)
    },
    [activeSession, patchSession, seedEditor, syncLiveSql, setEditConfirmTarget, setEditConfirmOpen, setDeleteConfirmTarget, setDeleteConfirmOpen],
  )

  const handleNewTab = useCallback(() => {
    const current = activeSession()
    if (!current) return
    openTab(current.connectionId, nextQueryTitle(current.tabs), '', null, null, { allowDuplicateTitle: true })
  }, [activeSession, openTab])

  const handleCloseActiveTab = useCallback(() => {
    const current = activeSession()
    if (!current) return
    handleCloseTab(current.activeTabId)
  }, [activeSession, handleCloseTab])

  const handleCycleTab = useCallback(
    (direction: number) => {
      const current = activeSession()
      if (!current || current.tabs.length === 0) return
      const index = current.tabs.findIndex((tab) => tab.id === current.activeTabId)
      const next = (index + direction + current.tabs.length) % current.tabs.length
      handleSelectTab(current.tabs[next].id)
    },
    [activeSession, handleSelectTab],
  )

  const handleSelectTabIndex = useCallback(
    (index: number) => {
      const current = activeSession()
      if (!current) return
      const tab = current.tabs[index]
      if (!tab) return
      handleSelectTab(tab.id)
    },
    [activeSession, handleSelectTab],
  )

  const handleSelectSet = useCallback(
    (index: number) => {
      const current = activeSession()
      if (!current) return
      updateTab(current.connectionId, current.activeTabId, { activeSet: index })
    },
    [activeSession, updateTab],
  )

  const handleReorderTabs = useCallback(
    (sourceIndex: number, targetIndex: number) => {
      const current = activeSession()
      if (!current) return
      if (sourceIndex === targetIndex || sourceIndex < 0 || targetIndex < 0) return
      if (sourceIndex >= current.tabs.length || targetIndex >= current.tabs.length) return

      const liveSql = sqlRef.current
      const tabsWithLiveSql = current.tabs.map((tab) =>
        tab.id === current.activeTabId ? { ...tab, sql: liveSql } : tab
      )

      const nextTabs = [...tabsWithLiveSql]
      const [moved] = nextTabs.splice(sourceIndex, 1)
      const firstUnpinned = nextTabs.findIndex((tab) => !tab.pinned)
      const minIndex = moved.pinned ? 0 : firstUnpinned === -1 ? nextTabs.length : firstUnpinned
      const maxIndex = moved.pinned ? (firstUnpinned === -1 ? nextTabs.length : firstUnpinned) : nextTabs.length
      const clampedTarget = Math.min(Math.max(targetIndex, minIndex), maxIndex)
      nextTabs.splice(clampedTarget, 0, moved)

      patchSession(current.connectionId, { tabs: nextTabs })
    },
    [activeSession, patchSession, sqlRef],
  )

  return {
    openTab,
    handleCloseTab,
    handleTogglePin,
    duplicateTabRequest,
    handleResolveDuplicateTab,
    syncLiveSql,
    handleSelectTab,
    handleNewTab,
    handleCloseActiveTab,
    handleCycleTab,
    handleSelectTabIndex,
    handleSelectSet,
    handleReorderTabs,
  }
}
