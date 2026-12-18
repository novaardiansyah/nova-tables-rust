import React, { useCallback, useEffect, useRef, useState } from 'react'
import { api, AuthUser, getAuthToken, getStoredSession, onUnauthenticated } from '@/api'
import { DEFAULT_SETTINGS, applySettings, Settings } from '@/settings'
import {
  DEFAULT_WORKSPACE_STATE,
  PersistedSessionTabs,
  WorkspaceState,
  normalizeWorkspaceState,
  workspaceTabsFromSession,
} from '@/workspaceState'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { useDatabaseUsers } from '@/hooks/useDatabaseUsers'
import { useQueryHistory } from '@/hooks/useQueryHistory'
import { useSavedQueries } from '@/hooks/useSavedQueries'
import { useTableOperations } from '@/hooks/useTableOperations'
import { useSessionManager } from '@/hooks/useSessionManager'
import { useWorkspaceLayout } from '@/hooks/useWorkspaceLayout'
import { useQueryExecution } from '@/hooks/useQueryExecution'
import { useTableBrowser } from '@/hooks/useTableBrowser'
import { useTabManager } from '@/hooks/useTabManager'
import Banner, { BannerType } from '@/components/common/Banner'
import MenuBar, { MenuBarMenu } from '@/components/common/MenuBar'
import { ConfigTransferMode } from '@/components/dialogs/ConfigTransferDialog'
import ConnectionsScreen from '@/components/connections/ConnectionsScreen'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import WorkspaceView from '@/components/WorkspaceView'
import AppDialogs from '@/components/dialogs/AppDialogs'
import MaintenanceDialog from '@/components/dialogs/MaintenanceDialog'
import AuthScreen from '@/components/auth/AuthScreen'
import { isDesignDirty } from '@/designSql'

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    if (!getAuthToken()) return null
    return getStoredSession()?.user ?? null
  })
  const [authChecking, setAuthChecking] = useState<boolean>(() => {
    if (!getAuthToken()) return false
    return !getStoredSession()?.user
  })
  const [banner, setBanner] = useState<{ type: BannerType; message: string } | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [configTransfer, setConfigTransfer] = useState<ConfigTransferMode | null>(null)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [apiUnavailable, setApiUnavailable] = useState(false)
  const [apiChecking, setApiChecking] = useState(false)
  const [apiCheckFailedAt, setApiCheckFailedAt] = useState<string | null>(null)

  const runApiHealthCheck = useCallback(async () => {
    setApiChecking(true)
    try {
      const result = await api.checkApiHealth()
      if (result.ok) {
        setApiUnavailable(false)
        setApiCheckFailedAt(null)
      } else {
        setApiUnavailable(true)
        setApiCheckFailedAt(
          new Date().toLocaleTimeString([], {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        )
      }
    } finally {
      setApiChecking(false)
    }
  }, [])

  useEffect(() => {
    void runApiHealthCheck()
  }, [runApiHealthCheck])

  const showBanner = useCallback((type: BannerType, message: string) => {
    if (
      type === 'error' &&
      (message === 'Unauthenticated' ||
        message === 'Unauthenticated.' ||
        message.toLowerCase().includes('unauthenticated') ||
        message.toLowerCase().includes('status 401'))
    ) {
      return
    }
    setBanner({ type, message })
  }, [])

  useEffect(() => {
    if (!banner || banner.type !== 'success') return undefined
    const timer = setTimeout(() => setBanner(null), 2500)
    return () => clearTimeout(timer)
  }, [banner])

  useEffect(() => {
    if (!getAuthToken()) {
      setAuthChecking(false)
      return undefined
    }

    let cancelled = false
    void api
      .getCurrentSession()
      .then((sess) => {
        if (!cancelled) {
          setCurrentUser(sess?.user ?? null)
          setAuthChecking(false)
        }
      })
      .catch(() => {
        if (!cancelled) setAuthChecking(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const layout = useWorkspaceLayout()
  const { sqlRef, selectionRef, seedEditor } = layout

  const workspaceRef = useRef<WorkspaceState>(DEFAULT_WORKSPACE_STATE)
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false)
  const [workspaceReloadKey, setWorkspaceReloadKey] = useState(0)

  const getPersistedTabs = useCallback(
    (connectionId: string, database?: string | null): PersistedSessionTabs | null => {
      if (database) {
        return workspaceRef.current.databaseTabs[connectionId]?.[database] ?? null
      }
      return workspaceRef.current.connections[connectionId] ?? null
    },
    [],
  )

  const savePersistedTabs = useCallback(
    (connectionId: string, database: string, tabs: PersistedSessionTabs | null) => {
      if (!connectionId || !database) return
      const nextDatabaseTabs = { ...workspaceRef.current.databaseTabs }
      const connMap = { ...(nextDatabaseTabs[connectionId] || {}) }
      if (tabs) {
        connMap[database] = tabs
        nextDatabaseTabs[connectionId] = connMap
      } else {
        delete connMap[database]
        if (Object.keys(connMap).length > 0) nextDatabaseTabs[connectionId] = connMap
        else delete nextDatabaseTabs[connectionId]
      }
      workspaceRef.current = {
        ...workspaceRef.current,
        databaseTabs: nextDatabaseTabs,
      }
    },
    [],
  )

  const sessionManager = useSessionManager({
    showBanner,
    onDismissBanner: () => setBanner(null),
    seedEditor,
    setSettings,
    setSettingsOpen,
    getPersistedTabs,
    savePersistedTabs,
    sqlRef,
  })

  const { activeSession, patchSession, updateTab, setSessions, tabIdRef, activeConnectionId, screen, sessions } = sessionManager
  const scopeDatabase = activeConnectionId ? sessions[activeConnectionId]?.activeDatabase ?? null : null

  useEffect(() => {
    const unsubscribe = onUnauthenticated(() => {
      setBanner(null)
      setCurrentUser(null)
      for (const id of Object.keys(sessions)) {
        sessionManager.closeSession(id)
      }
      sessionManager.setScreen('connections')
    })
    return () => {
      unsubscribe()
    }
  }, [sessions, sessionManager])

  const hasAuthenticatedUser = Boolean(currentUser)

  useEffect(() => {
    if (!hasAuthenticatedUser) {
      setWorkspaceLoaded(false)
      return undefined
    }

    let cancelled = false

    api
      .loadWorkspaceState()
      .then((stored) => {
        if (cancelled) return
        const state = normalizeWorkspaceState(stored)
        workspaceRef.current = state
        layout.hydrateLayout(state)
        setWorkspaceLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setWorkspaceLoaded(false)
      })

    return () => {
      cancelled = true
    }
  }, [hasAuthenticatedUser, layout.hydrateLayout, workspaceReloadKey])

  useEffect(() => {
    if (!workspaceLoaded) return undefined

    const connections: Record<string, PersistedSessionTabs> = { ...workspaceRef.current.connections }
    const databaseTabs: Record<string, Record<string, PersistedSessionTabs>> = {}
    const known = new Set<string>(sessionManager.connections.map((connection: any) => String(connection.id)))

    Object.keys(connections).forEach((connectionId) => {
      if (known.size > 0 && !known.has(connectionId)) delete connections[connectionId]
    })

    Object.entries(workspaceRef.current.databaseTabs).forEach(([connectionId, dbMap]) => {
      if (known.size > 0 && !known.has(connectionId)) return
      databaseTabs[connectionId] = { ...dbMap }
    })

    Object.values(sessions).forEach((session) => {
      const persisted = workspaceTabsFromSession(
        session,
        session.connectionId === activeConnectionId ? sqlRef.current : null,
      )
      const savedConnectionId = session.connection?.id ?? null
      const activeDb = session.activeDatabase ?? null
      if (persisted && savedConnectionId && activeDb) {
        databaseTabs[savedConnectionId] = {
          ...(databaseTabs[savedConnectionId] || {}),
          [activeDb]: persisted,
        }
      }
    })

    const snapshot: WorkspaceState = {
      sidebarCollapsed: layout.sidebarCollapsed,
      sidebarWidth: layout.sidebarWidth,
      jsonPanelCollapsed: layout.jsonPanelCollapsed,
      jsonPanelWidth: layout.jsonPanelWidth,
      headerCollapsed: layout.headerCollapsed,
      editorHeight: layout.editorHeight,
      activeConnectionId,
      connections,
      databaseTabs,
    }

    workspaceRef.current = snapshot
    const timer = setTimeout(() => {
      api.saveWorkspaceState(snapshot).catch(() => {})
    }, 400)

    return () => clearTimeout(timer)
  }, [
    workspaceLoaded,
    layout.sidebarCollapsed,
    layout.sidebarWidth,
    layout.jsonPanelCollapsed,
    layout.jsonPanelWidth,
    layout.headerCollapsed,
    layout.editorHeight,
    activeConnectionId,
    sessions,
    sessionManager.connections,
    sqlRef,
  ])

  const reloadDesignRef = useRef<((tabId: string, schema: string, table: string) => Promise<any>) | null>(null)

  const queryExecution = useQueryExecution({
    activeSession,
    showBanner,
    updateTab,
    sqlRef,
    selectionRef,
    settings,
    setSettings,
    openTab: (connId, title, sql, src, saved) => tabManager.openTab(connId, title, sql, src, saved),
    patchSession,
    seedEditor,
    handleCloseTab: (tabId, force) => tabManager.handleCloseTab(tabId, force),
    reloadDesign: async (tabId, schema, table) => {
      await reloadDesignRef.current?.(tabId, schema, table)
    },
    loadTables: sessionManager.loadTables,
    loadColumns: sessionManager.loadColumns,
  })

  const tabManager = useTabManager({
    activeSession,
    patchSession,
    updateTab,
    setSessions,
    seedEditor,
    sqlRef,
    tabIdRef,
    setEditConfirmTarget: queryExecution.setEditConfirmTarget,
    setEditConfirmOpen: queryExecution.setEditConfirmOpen,
    setDeleteConfirmTarget: queryExecution.setDeleteConfirmTarget,
    setDeleteConfirmOpen: queryExecution.setDeleteConfirmOpen,
  })

  const tableBrowser = useTableBrowser({
    activeSession,
    patchSession,
    updateTab,
    openTab: tabManager.openTab,
    execute: queryExecution.execute,
    loadTables: sessionManager.loadTables,
    loadColumns: sessionManager.loadColumns,
    showBanner,
    sqlRef,
    selectionRef,
    setSessions,
    tabIdRef,
    onNewRow: queryExecution.handleNewRow,
  })

  reloadDesignRef.current = tableBrowser.reloadDesign

  const databaseUsers = useDatabaseUsers({ activeSession, showBanner })

  const savedQueries = useSavedQueries({
    activeConnectionId,
    scopeDatabase,
    screen,
    activeSession,
    sessionsRef: sessionManager.sessionsRef,
    showBanner,
    openTab: tabManager.openTab,
    updateTab,
    patchSession,
    seedEditor,
    sqlRef,
  })

  const queryHistory = useQueryHistory({
    activeSession,
    showBanner,
    openTab: tabManager.openTab,
  })

  const tableOperations = useTableOperations({
    activeSession,
    openTab: tabManager.openTab,
    patchSession,
    showBanner,
    loadTables: sessionManager.loadTables,
    loadColumns: sessionManager.loadColumns,
  })

  useEffect(() => {
    if (screen !== 'connections') return
    savedQueries.setSavedQueriesOpen(false)
    savedQueries.setSaveQueryDialog(null)
    savedQueries.setOverwriteQueryTarget(null)
    savedQueries.setQueryRenameTarget(null)
    savedQueries.setQueryDeleteTarget(null)
    queryHistory.handleCloseHistory()
  }, [screen, queryHistory, savedQueries])

  const saveSettings = useCallback(
    async (next: Settings) => {
      try {
        const saved = await api.saveSettings(next)
        setSettings(applySettings(saved))
        setSettingsOpen(false)
      } catch (error: any) {
        applySettings(settings)
        showBanner('error', error.message)
        throw error
      }
    },
    [settings, showBanner],
  )

  const hasDialog =
    Boolean(sessionManager.autoReconnectTarget) ||
    Boolean(sessionManager.dialog) ||
    Boolean(sessionManager.connectionSettings) ||
    Boolean(tableOperations.tablePrompt) ||
    Boolean(tableOperations.truncateTarget) ||
    Boolean(tableOperations.dropTarget) ||
    Boolean(sessionManager.deleteTarget) ||
    Boolean(sessionManager.databaseDrop) ||
    databaseUsers.databaseUsersOpen ||
    Boolean(queryExecution.runGuard) ||
    Boolean(savedQueries.saveQueryDialog) ||
    Boolean(savedQueries.overwriteQueryTarget) ||
    Boolean(savedQueries.queryRenameTarget) ||
    Boolean(savedQueries.queryDeleteTarget) ||
    savedQueries.savedQueriesOpen ||
    queryHistory.history.open ||
    shortcutsOpen ||
    settingsOpen ||
    Boolean(configTransfer) ||
    queryExecution.editConfirmOpen ||
    queryExecution.deleteConfirmOpen

  const session = activeConnectionId ? sessions[activeConnectionId] || null : null
  const activeTab = session ? session.tabs.find((tab) => tab.id === session.activeTabId) || null : null

  useEffect(() => {
    layout.setTimezone(session?.timezone ?? null)
    layout.setSystemTimezone(session?.systemTimezone ?? null)
  }, [layout.setTimezone, layout.setSystemTimezone, session?.timezone, session?.systemTimezone])
  const workspaceReady = screen === 'workspace' && Boolean(session)

  useKeyboardShortcuts({
    screen,
    hasDialog,
    shortcutsOpen,
    setShortcutsOpen,
    setSettingsOpen,
    setDialog: sessionManager.setDialog,
    handleRun: queryExecution.handleRun,
    handleCancel: queryExecution.handleCancel,
    handleSaveQuery: () => {
      if (activeTab && activeTab.kind === 'design') {
        if (isDesignDirty(activeTab, session?.connection?.driverType)) {
          queryExecution.setEditConfirmTarget({ type: 'save', tabId: activeTab.id })
          queryExecution.setEditConfirmOpen(true)
        }
        return
      } else if (
        activeTab &&
        (
          activeTab.editMode ||
          Object.keys(activeTab.edits || {}).length > 0 ||
          (activeTab.creatingRows && activeTab.creatingRows.length > 0)
        )
      ) {
        queryExecution.setEditConfirmTarget({ type: 'save', tabId: activeTab.id })
        queryExecution.setEditConfirmOpen(true)
      } else if (activeTab && activeTab.deletingRows && activeTab.deletingRows.length > 0) {
        queryExecution.setDeleteConfirmTarget({ type: 'save', tabId: activeTab.id })
        queryExecution.setDeleteConfirmOpen(true)
      } else {
        savedQueries.handleSaveQuery()
      }
    },
    openConnectionScreen: sessionManager.openConnectionScreen,
    handleCloseActiveTab: tabManager.handleCloseActiveTab,
    handleNewTab: tabManager.handleNewTab,
    handleNewWindow: () => {
      void api.openNewWindow().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        showBanner('error', message)
      })
    },
    handleReRun: () => {
      if (session?.connectionId) {
        void sessionManager.handleRefreshDatabases(session.connectionId)
      }
      queryExecution.handleReRun()
    },
    handleCycleTab: tabManager.handleCycleTab,
    handleSelectTabIndex: tabManager.handleSelectTabIndex,
  })

  const handleLogout = useCallback(async () => {
    setLogoutConfirmOpen(false)
    try {
      await api.logout()
    } catch {
    }
    for (const id of Object.keys(sessions)) {
      sessionManager.closeSession(id)
    }
    setCurrentUser(null)
    showBanner('info', 'Signed out successfully.')
  }, [sessions, sessionManager, showBanner])

  const requestLogout = useCallback(() => {
    setLogoutConfirmOpen(true)
  }, [])

  const menus: MenuBarMenu[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          id: 'new-connection',
          label: 'New Connection',
          shortcut: 'Ctrl+N',
          onSelect: () => sessionManager.setDialog({ mode: 'new' }),
        },
        {
          id: 'new-window',
          label: 'New Window',
          shortcut: 'Ctrl+Shift+N',
          onSelect: () => {
            void api.openNewWindow().catch((error: unknown) => {
              const message = error instanceof Error ? error.message : String(error)
              showBanner('error', message)
            })
          },
        },
        {
          id: 'add-connection',
          label: 'Add Connection',
          shortcut: 'Ctrl+O',
          onSelect: sessionManager.openConnectionScreen,
        },
        {
          id: 'new-query-tab',
          label: 'New Query Tab',
          shortcut: 'Ctrl+T',
          disabled: !workspaceReady,
          onSelect: tabManager.handleNewTab,
        },
        {
          id: 'save-query',
          label: 'Save Query',
          shortcut: 'Ctrl+S',
          disabled: !workspaceReady,
          onSelect: savedQueries.handleSaveQuery,
        },
        {
          id: 'close-tab',
          label: 'Close Tab',
          shortcut: 'Ctrl+W',
          disabled: !workspaceReady,
          onSelect: tabManager.handleCloseActiveTab,
        },
        {
          id: 'close-connection',
          label: 'Close Connection',
          disabled: !activeConnectionId,
          onSelect: () => {
            if (activeConnectionId) sessionManager.closeSession(activeConnectionId)
          },
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          id: 'saved-queries',
          label: 'Saved Queries',
          onSelect: savedQueries.handleOpenSavedQueries,
        },
        {
          id: 'query-history',
          label: 'Query History',
          onSelect: queryHistory.handleOpenQueryHistory,
        },
        {
          id: 'toggle-sidebar',
          label: layout.sidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar',
          disabled: !workspaceReady,
          onSelect: () => layout.setSidebarCollapsed((collapsed) => !collapsed),
        },
        {
          id: 'toggle-json-panel',
          label: layout.jsonPanelCollapsed ? 'Show JSON Panel' : 'Hide JSON Panel',
          disabled: !workspaceReady,
          onSelect: () => layout.setJsonPanelCollapsed((collapsed) => !collapsed),
        },
        {
          id: 'toggle-header',
          label: layout.headerCollapsed ? 'Show Toolbar' : 'Hide Toolbar',
          disabled: !workspaceReady,
          onSelect: layout.toggleHeaderCollapsed,
        },
      ],
    },
    {
      id: 'settings',
      label: 'Settings',
      items: [
        {
          id: 'preferences',
          label: 'Preferences',
          shortcut: 'Ctrl+,',
          onSelect: () => setSettingsOpen(true),
        },
        {
          id: 'export-config',
          label: 'Export Configuration',
          separatorBefore: true,
          onSelect: () => setConfigTransfer('export'),
        },
        {
          id: 'import-config',
          label: 'Import Configuration',
          onSelect: () => setConfigTransfer('import'),
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          id: 'shortcuts',
          label: 'Keyboard Shortcuts',
          shortcut: 'F1',
          onSelect: () => setShortcutsOpen(true),
        },
        ...(currentUser
          ? [
              {
                id: 'sign-out',
                label: 'Sign Out',
                separatorBefore: true,
                onSelect: requestLogout,
              },
            ]
          : []),
      ],
    },
  ]

  const maintenanceOverlay = (
    <MaintenanceDialog
      open={apiUnavailable}
      checking={apiChecking}
      lastFailedAt={apiCheckFailedAt}
      onRetry={runApiHealthCheck}
    />
  )

  if (authChecking) {
    const hasToken = typeof window !== 'undefined' && Boolean(localStorage.getItem('nova_tables_sanctum_token'))
    if (hasToken) {
      return (
        <div className="flex h-full flex-col overflow-hidden">
          <MenuBar menus={menus} />
          <ConnectionsScreen
            connections={[]}
            folders={[]}
            openIds={[]}
            loading={true}
            appVersion={sessionManager.appVersion}
            currentUser={null}
            onOpen={() => {}}
            onNewConnection={() => {}}
            onEditConnection={() => {}}
            onDeleteConnection={() => {}}
            onDuplicateConnection={() => {}}
            onCreateFolder={() => {}}
            onRenameFolder={() => {}}
            onDeleteSelection={() => {}}
            onMoveConnection={() => {}}
            onReorderTree={() => {}}
          />
          {maintenanceOverlay}
        </div>
      )
    }
    return maintenanceOverlay
  }

  if (!currentUser) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        {banner ? <Banner type={banner.type} message={banner.message} onDismiss={() => setBanner(null)} /> : null}
        <AuthScreen
          appVersion={sessionManager.appVersion}
          onLoginSuccess={(user) => {
            setCurrentUser(user)
            setWorkspaceReloadKey((key) => key + 1)
            void sessionManager.handleReloadConnections()
          }}
        />
        {maintenanceOverlay}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <MenuBar menus={menus} />
      {banner ? <Banner type={banner.type} message={banner.message} onDismiss={() => setBanner(null)} /> : null}

      {session && screen === 'workspace' ? (
        <WorkspaceView
          session={session}
          sessions={sessions}
          activeConnectionId={activeConnectionId}
          appVersion={sessionManager.appVersion}
          settings={settings}
          layout={layout}
          tabManager={tabManager}
          queryExecution={queryExecution}
          tableBrowser={tableBrowser}
          tableOperations={tableOperations}
          sessionManager={sessionManager}
          databaseUsers={databaseUsers}
          onShowShortcuts={() => setShortcutsOpen(true)}
          savedQueries={savedQueries}
          history={queryHistory}
        />
      ) : (
        <ConnectionsScreen
          connections={sessionManager.connections}
          folders={sessionManager.folders}
          openIds={Object.values(sessions)
            .map((session) => session.connection?.id)
            .filter((id): id is string => typeof id === 'string')}
          connectingId={sessionManager.connectingId}
          appVersion={sessionManager.appVersion}
          lastConnectedId={sessionManager.lastConnectedId}
          currentUser={currentUser}
          loading={sessionManager.loadingConnections}
          onLogout={requestLogout}
          onOpen={sessionManager.handleConnect}
          onNewConnection={() => sessionManager.setDialog({ mode: 'new' })}
          onNewConnectionInFolder={sessionManager.handleNewConnectionInFolder}
          onEditConnection={(connection) => sessionManager.setDialog({ mode: 'edit', connection })}
          onDuplicateConnection={sessionManager.handleDuplicateConnection}
          onDeleteConnection={(connection) => sessionManager.setDeleteTarget(connection)}
          onCreateFolder={sessionManager.handleCreateFolder}
          onRenameFolder={sessionManager.handleRenameFolder}
          onDeleteSelection={sessionManager.handleDeleteSelection}
          onMoveConnection={sessionManager.handleMoveConnection}
          onReorderTree={sessionManager.handleReorderTree}
          onReloadConnections={sessionManager.handleReloadConnections}
          onNotify={showBanner}
          onTestConnection={api.testConnection}
          onOpenConnectionSettings={(connection) => sessionManager.handleOpenConnectionSettings(connection.id)}
          onCancelConnection={(connection) => sessionManager.handleCancelConnection(connection.id)}
        />
      )}

      <AppDialogs
        session={session}
        activeTab={activeTab}
        shortcutsOpen={shortcutsOpen}
        setShortcutsOpen={setShortcutsOpen}
        settingsOpen={settingsOpen}
        setSettingsOpen={setSettingsOpen}
        settings={settings}
        saveSettings={saveSettings}
        sessionManager={sessionManager}
        queryExecution={queryExecution}
        tableOperations={tableOperations}
        databaseUsers={databaseUsers}
        savedQueries={savedQueries}
        queryHistory={queryHistory}
        duplicateTabRequest={tabManager.duplicateTabRequest}
        onResolveDuplicateTab={tabManager.handleResolveDuplicateTab}
        configTransfer={configTransfer}
        setConfigTransfer={setConfigTransfer}
        onNotify={showBanner}
      />

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Sign Out"
        message="Are you sure you want to sign out of Nova Tables?"
        confirmLabel="Sign Out"
        danger
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={handleLogout}
      />

      {maintenanceOverlay}
    </div>
  )
}
