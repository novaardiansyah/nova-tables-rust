import React, { useEffect, useMemo, useState } from 'react'
import ShortcutPanel from '@/components/dialogs/ShortcutPanel'
import SettingsDialog from '@/components/dialogs/SettingsDialog'
import ConnectionSettingsDialog from '@/components/dialogs/ConnectionSettingsDialog'
import ConfigTransferDialog, {
  ConfigTransferMode,
  ConfigTransferExportData,
  ConfigTransferImportData,
} from '@/components/dialogs/ConfigTransferDialog'
import SavedQueriesDialog from '@/components/dialogs/SavedQueriesDialog'
import QueryHistoryDialog from '@/components/dialogs/QueryHistoryDialog'
import SaveQueryDialog from '@/components/dialogs/SaveQueryDialog'
import ConnectionDialog, { ConnectionTestResult } from '@/components/connections/ConnectionDialog'
import PromptDialog from '@/components/common/PromptDialog'
import QueryGuardDialog from '@/components/dialogs/QueryGuardDialog'
import UpdateConfirmDialog from '@/components/results/UpdateConfirmDialog'
import DeleteConfirmDialog from '@/components/results/DeleteConfirmDialog'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import CreateDatabaseDialog from '@/components/dialogs/CreateDatabaseDialog'
import DropDatabaseDialog from '@/components/dialogs/DropDatabaseDialog'
import DatabaseSwitchDialog from '@/components/dialogs/DatabaseSwitchDialog'
import DuplicateTabDialog from '@/components/dialogs/DuplicateTabDialog'
import DatabaseUsersDialog from '@/components/dialogs/DatabaseUsersDialog'
import AutoReconnectDialog from '@/components/dialogs/AutoReconnectDialog'
import { Settings, normalizeSettings } from '@/settings'
import { api } from '@/api'
import { BannerType } from '@/components/common/Banner'
import { SessionData, SessionTab } from '@/utils/sessionHelpers'
import { editSqlHeader, buildUpdateStatements, buildDeleteStatementsForRows } from '@/edits'
import { getDesignSql, getDesignChangeCount } from '@/designSql'

export interface AppDialogsProps {
  session: SessionData | null
  activeTab: SessionTab | null
  shortcutsOpen: boolean
  setShortcutsOpen: (open: boolean) => void
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void
  settings: Settings
  saveSettings: (next: Settings) => Promise<void>
  sessionManager: any
  queryExecution: any
  tableOperations: any
  databaseUsers: any
  savedQueries: any
  queryHistory: any
  duplicateTabRequest?: { title: string } | null
  onResolveDuplicateTab?: (action: 'overwrite' | 'new' | 'cancel') => void
  configTransfer: ConfigTransferMode | null
  setConfigTransfer: (mode: ConfigTransferMode | null) => void
  onNotify?: (type: BannerType, message: string) => void
  testConnection?: (connection: Record<string, unknown>) => Promise<ConnectionTestResult>
}

export default function AppDialogs({
  session,
  activeTab,
  shortcutsOpen,
  setShortcutsOpen,
  settingsOpen,
  setSettingsOpen,
  settings,
  saveSettings,
  sessionManager,
  queryExecution,
  tableOperations,
  databaseUsers,
  savedQueries,
  queryHistory,
  duplicateTabRequest,
  onResolveDuplicateTab,
  configTransfer,
  setConfigTransfer,
  onNotify,
  testConnection = api.testConnection,
}: AppDialogsProps) {
  const {
    dialog,
    setDialog,
    connectionSettings,
    setConnectionSettings,
    handleSaveConnectionSettings,
    handleSaveConnection,
    databaseCreate,
    setDatabaseCreate,
    databaseCreateBusy,
    handleCreateDatabaseConfirm,
    databaseDrop,
    setDatabaseDrop,
    databaseDropBusy,
    handleDropDatabaseConfirm,
    databaseSwitch,
    setDatabaseSwitch,
    handleDatabaseSwitchConfirm,
    deleteTarget,
    setDeleteTarget,
    deleting,
    handleDeleteConfirm,
    autoReconnectTarget,
    handleAutoReconnectConfirm,
    handleAutoReconnectCancel,
  } = sessionManager

  const {
    runGuard,
    setRunGuard,
    handleGuardConfirm,
    editConfirmOpen,
    editConfirmTarget,
    handleEditConfirmClose,
    handleEditConfirmApply,
    handleEditConfirmCopy,
    handleEditConfirmDiscard,
    deleteConfirmOpen,
    handleDeleteConfirmClose,
    handleDeleteConfirmApply,
    handleDeleteConfirmCopy,
    handleDeleteConfirmDiscard,
    tabResultSet,
  } = queryExecution

  const {
    tablePrompt,
    setTablePrompt,
    tableBusy,
    handleTablePromptConfirm,
    truncateTarget,
    setTruncateTarget,
    handleTruncateConfirm,
    dropTarget,
    setDropTarget,
    handleDropConfirm,
  } = tableOperations

  const {
    databaseUsersOpen,
    databaseUsers: usersState,
    databaseUsersBusy,
    handleCloseDatabaseUsers,
    handleRefreshDatabaseUsers,
    handleCreateDatabaseUser,
    handleUpdateDatabaseUserRoles,
    handleDropDatabaseUser,
  } = databaseUsers

  const {
    savedQueriesOpen,
    setSavedQueriesOpen,
    savedQueries: queriesList,
    savedQueriesLoading,
    savedQueriesError,
    queryRenameTarget,
    setQueryRenameTarget,
    queryDeleteTarget,
    setQueryDeleteTarget,
    handleOpenSavedQuery,
    handleRenameSavedQuery,
    handleDeleteSavedQuery,
    saveQueryDialog,
    setSaveQueryDialog,
    queryBusy,
    handleSaveQuerySubmit,
  } = savedQueries

  const {
    history,
    handleOpenHistoryItem,
    handleDeleteHistoryItem,
    handleClearHistory,
    handleCloseHistory,
  } = queryHistory

  const confirmSql = useMemo(() => {
    if (!editConfirmOpen) return ''
    const targetTab =
      (editConfirmTarget?.tabId ? session?.tabs.find((t) => t.id === editConfirmTarget.tabId) : null) ??
      activeTab
    if (!targetTab) return ''
    if (targetTab.kind === 'design') {
      return editConfirmTarget?.sql || getDesignSql(targetTab, session?.connection?.driverType)
    }
    try {
      return `${editSqlHeader(targetTab.editSource)}${buildUpdateStatements(targetTab.editSource, tabResultSet(targetTab), targetTab.edits || {}, targetTab.creatingRows || []).join('\n\n')}`
    } catch {
      return ''
    }
  }, [editConfirmOpen, editConfirmTarget, session, activeTab, tabResultSet])

  const confirmChangeCount = useMemo(() => {
    const targetTab =
      (editConfirmTarget?.tabId ? session?.tabs.find((t) => t.id === editConfirmTarget.tabId) : null) ??
      activeTab
    if (!targetTab) return 0
    if (targetTab.kind === 'design') {
      return getDesignChangeCount(targetTab, session?.connection?.driverType)
    }
    const editCount = Object.keys(targetTab.edits || {}).length
    const creatingCount = (targetTab.creatingRows || []).length
    return editCount > 0 ? editCount : creatingCount
  }, [editConfirmTarget, session, activeTab])

  const confirmDeleteSql = useMemo(() => {
    if (!deleteConfirmOpen || !activeTab) return ''
    try {
      return `${editSqlHeader(activeTab.editSource)}${buildDeleteStatementsForRows(activeTab.editSource, tabResultSet(activeTab), activeTab.deletingRows || []).join('\n\n')}\n`
    } catch {
      return ''
    }
  }, [deleteConfirmOpen, activeTab, tabResultSet])

  const [configBusy, setConfigBusy] = useState(false)
  const [configError, setConfigError] = useState<string | null>(null)
  const [configFile, setConfigFile] = useState<{ name: string; content: string } | null>(null)

  useEffect(() => {
    setConfigBusy(false)
    setConfigError(null)
    setConfigFile(null)
  }, [configTransfer])

  const closeConfigTransfer = () => {
    if (configBusy) return
    setConfigTransfer(null)
  }

  const handleChooseConfigFile = async () => {
    try {
      const picked = await api.selectImportFile()
      if (picked.canceled || !picked.content) return
      setConfigFile({ name: picked.fileName ?? '', content: picked.content })
      setConfigError(null)
    } catch (error: any) {
      setConfigError(error.message)
    }
  }

  const handleExportConfig = async ({
    includeSettings,
    selectedConnectionIds,
    password,
  }: ConfigTransferExportData) => {
    setConfigBusy(true)
    setConfigError(null)
    try {
      const result = await api.exportAppConfig(
        {
          settings: includeSettings ? settings : null,
          connectionIds: selectedConnectionIds,
          includeSettings,
          includeConnections: selectedConnectionIds.length > 0,
        },
        password,
      )
      if (result.saved) {
        setConfigTransfer(null)
        const parts: string[] = []
        if (includeSettings) parts.push('preferences')
        if (result.connectionCount > 0) {
          parts.push(`${result.connectionCount} connection${result.connectionCount === 1 ? '' : 's'}`)
        }
        onNotify?.(
          'success',
          `Configuration exported successfully (${parts.join(', ') || '0 items'}).`,
        )
      }
    } catch (error: any) {
      setConfigError(error.message)
    } finally {
      setConfigBusy(false)
    }
  }

  const handleImportConfig = async ({
    includeSettings,
    includeConnections,
    password,
  }: ConfigTransferImportData) => {
    if (!configFile) return
    setConfigBusy(true)
    setConfigError(null)
    try {
      const result = await api.importAppConfig(configFile.content, password, {
        includeSettings,
        includeConnections,
      })
      setConfigTransfer(null)
      setConfigFile(null)
      if (includeConnections) {
        await sessionManager.handleReloadConnections()
      }
      if (includeSettings && result.settings) {
        await saveSettings(normalizeSettings(result.settings))
      }
      const parts: string[] = []
      if (includeSettings && result.settings) parts.push('preferences')
      if (includeConnections) {
        parts.push(`${result.importedCount} connection${result.importedCount === 1 ? '' : 's'}`)
      }
      onNotify?.(
        'success',
        `Configuration imported successfully (${parts.join(', ') || '0 items'}).`,
      )
    } catch (error: any) {
      setConfigError(error.message)
    } finally {
      setConfigBusy(false)
    }
  }

  return (
    <>
      <AutoReconnectDialog
        open={Boolean(autoReconnectTarget)}
        connection={autoReconnectTarget}
        onCancel={handleAutoReconnectCancel}
        onConfirm={handleAutoReconnectConfirm}
      />

      <ShortcutPanel open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} session={session} />

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={saveSettings}
      />

      <ConnectionSettingsDialog
        open={Boolean(connectionSettings)}
        connectionName={connectionSettings?.name ?? ''}
        timezone={connectionSettings?.timezone ?? 'UTC'}
        busy={connectionSettings?.busy ?? false}
        error={connectionSettings?.error ?? null}
        onCancel={() => {
          if (!connectionSettings?.busy) setConnectionSettings(null)
        }}
        onSave={handleSaveConnectionSettings}
      />

      <ConfigTransferDialog
        open={Boolean(configTransfer)}
        mode={configTransfer ?? 'export'}
        connections={sessionManager.connections}
        folders={sessionManager.folders}
        fileName={configFile?.name ?? ''}
        busy={configBusy}
        error={configError}
        onClose={closeConfigTransfer}
        onChooseFile={handleChooseConfigFile}
        onExport={handleExportConfig}
        onImport={handleImportConfig}
      />

      <SavedQueriesDialog
        open={savedQueriesOpen}
        connectionName={session?.name ?? ''}
        database={session?.activeDatabase ?? ''}
        queries={queriesList}
        loading={savedQueriesLoading}
        error={savedQueriesError}
        blocked={Boolean(queryRenameTarget || queryDeleteTarget)}
        onOpen={handleOpenSavedQuery}
        onRename={(item) => setQueryRenameTarget({ ...item, error: null })}
        onDelete={(item) => setQueryDeleteTarget(item)}
        onClose={() => setSavedQueriesOpen(false)}
      />

      <QueryHistoryDialog
        open={history.open}
        connectionName={session?.name ?? ''}
        database={session?.activeDatabase ?? ''}
        items={history.items}
        loading={history.loading}
        error={history.error}
        onOpen={handleOpenHistoryItem}
        onDelete={handleDeleteHistoryItem}
        onClear={handleClearHistory}
        onClose={handleCloseHistory}
      />

      <SaveQueryDialog
        open={Boolean(saveQueryDialog)}
        initialName={saveQueryDialog?.initialName}
        connectionName={session?.name ?? ''}
        database={session?.activeDatabase ?? ''}
        existingNames={saveQueryDialog?.existingNames ?? []}
        error={saveQueryDialog?.error ?? null}
        busy={queryBusy}
        blocked={Boolean(savedQueries.overwriteQueryTarget)}
        onCancel={() => setSaveQueryDialog(null)}
        onSave={handleSaveQuerySubmit}
      />

      {dialog ? (
        <ConnectionDialog
          mode={dialog.mode}
          connection={dialog.connection}
          notice={dialog.notice}
          onClose={() => setDialog(null)}
          onSubmit={handleSaveConnection}
          onTest={testConnection}
          onNotify={onNotify}
        />
      ) : null}

      <PromptDialog
        open={Boolean(tablePrompt)}
        title="Rename Table"
        description={tablePrompt ? `Rename ${tablePrompt.table.name}.` : ''}
        label="New name"
        hint={null}
        confirmLabel={tableBusy ? 'Working…' : 'Rename'}
        initialValue={tablePrompt?.table.name ?? ''}
        placeholder={tablePrompt?.table.name ?? ''}
        busy={tableBusy}
        onCancel={() => setTablePrompt(null)}
        onConfirm={handleTablePromptConfirm}
      />

      <QueryGuardDialog
        open={Boolean(runGuard)}
        sql={runGuard?.sql}
        onCancel={() => setRunGuard(null)}
        onConfirm={handleGuardConfirm}
      />

      <UpdateConfirmDialog
        open={editConfirmOpen}
        changeCount={confirmChangeCount}
        sql={confirmSql}
        onClose={handleEditConfirmClose}
        onApply={handleEditConfirmApply}
        onCopyQuery={handleEditConfirmCopy}
        onDiscard={handleEditConfirmDiscard}
      />

      <DeleteConfirmDialog
        open={deleteConfirmOpen}
        changeCount={activeTab ? (activeTab.deletingRows || []).length : 0}
        sql={confirmDeleteSql}
        onClose={handleDeleteConfirmClose}
        onApply={handleDeleteConfirmApply}
        onCopyQuery={handleDeleteConfirmCopy}
        onDiscard={handleDeleteConfirmDiscard}
      />

      <ConfirmDialog
        open={Boolean(truncateTarget)}
        title="Truncate Table"
        message={
          truncateTarget
            ? `All rows in “${truncateTarget.name}” will be removed. This cannot be undone.`
            : ''
        }
        confirmLabel={tableBusy ? 'Truncating…' : 'Truncate Table'}
        danger
        busy={tableBusy}
        onCancel={() => setTruncateTarget(null)}
        onConfirm={handleTruncateConfirm}
      />

      <ConfirmDialog
        open={Boolean(dropTarget)}
        title="Drop Table"
        message={
          dropTarget
            ? `“${dropTarget.name}” will be permanently dropped. This cannot be undone.`
            : ''
        }
        confirmLabel={tableBusy ? 'Dropping…' : 'Drop Table'}
        danger
        busy={tableBusy}
        onCancel={() => setDropTarget(null)}
        onConfirm={handleDropConfirm}
      />

      <CreateDatabaseDialog
        open={Boolean(databaseCreate)}
        connectionName={session?.name ?? ''}
        server={session ? `${session.host}:${session.port}` : ''}
        driverType={session?.connection?.driverType ?? null}
        error={databaseCreate?.error ?? null}
        busy={databaseCreateBusy}
        onCancel={() => {
          if (!databaseCreateBusy) setDatabaseCreate(null)
        }}
        onConfirm={handleCreateDatabaseConfirm}
      />

      <DropDatabaseDialog
        open={Boolean(databaseDrop)}
        database={databaseDrop?.database ?? ''}
        connectionName={session?.name ?? ''}
        server={session ? `${session.host}:${session.port}` : ''}
        error={databaseDrop?.error ?? null}
        busy={databaseDropBusy}
        onCancel={() => {
          if (!databaseDropBusy) setDatabaseDrop(null)
        }}
        onConfirm={handleDropDatabaseConfirm}
      />

      <DatabaseUsersDialog
        open={databaseUsersOpen}
        database={session?.activeDatabase ?? ''}
        connectionName={session?.name ?? ''}
        state={usersState}
        busy={databaseUsersBusy}
        onClose={handleCloseDatabaseUsers}
        onRefresh={handleRefreshDatabaseUsers}
        onCreate={handleCreateDatabaseUser}
        onUpdateRoles={handleUpdateDatabaseUserRoles}
        onDrop={handleDropDatabaseUser}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete connection"
        message={
          deleteTarget
            ? `“${deleteTarget.name}” will be removed from this device. Saved passwords for it are deleted as well.`
            : ''
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
      />

      <PromptDialog
        open={Boolean(queryRenameTarget)}
        title="Rename saved query"
        description={
          queryRenameTarget
            ? `Rename “${queryRenameTarget.name}” in ${session?.name ?? ''} / ${queryRenameTarget.databaseName || queryRenameTarget.database || session?.activeDatabase || ''}.`
            : ''
        }
        label="Query name"
        hint="Names are unique within this connection and database."
        confirmLabel={queryBusy ? 'Renaming…' : 'Rename'}
        initialValue={queryRenameTarget?.name ?? ''}
        error={queryRenameTarget?.error ?? null}
        busy={queryBusy}
        onCancel={() => setQueryRenameTarget(null)}
        onConfirm={handleRenameSavedQuery}
      />

      <ConfirmDialog
        open={Boolean(queryDeleteTarget)}
        title="Delete saved query"
        message={
          queryDeleteTarget
            ? `“${queryDeleteTarget.name}” will be removed from ${session?.name ?? ''} / ${queryDeleteTarget.databaseName || queryDeleteTarget.database || session?.activeDatabase || ''}. Open tabs keep their SQL.`
            : ''
        }
        confirmLabel={queryBusy ? 'Deleting…' : 'Delete'}
        danger
        busy={queryBusy}
        onCancel={() => setQueryDeleteTarget(null)}
        onConfirm={handleDeleteSavedQuery}
      />

      <ConfirmDialog
        open={Boolean(savedQueries.overwriteQueryTarget)}
        title="Overwrite saved query"
        message={
          savedQueries.overwriteQueryTarget
            ? `A saved query named “${savedQueries.overwriteQueryTarget.name}” already exists in ${session?.name ?? ''} / ${savedQueries.overwriteQueryTarget.databaseName}. Do you want to overwrite it?`
            : ''
        }
        confirmLabel={queryBusy ? 'Overwriting…' : 'Overwrite'}
        danger
        busy={queryBusy}
        onCancel={() => savedQueries.setOverwriteQueryTarget(null)}
        onConfirm={savedQueries.handleConfirmOverwriteQuery}
      />

      <DatabaseSwitchDialog
        open={Boolean(databaseSwitch)}
        fromDatabase={databaseSwitch?.fromDatabase ?? null}
        toDatabase={databaseSwitch?.toDatabase ?? ''}
        onCancel={() => setDatabaseSwitch(null)}
        onOpenInCurrentConnection={() => void handleDatabaseSwitchConfirm('current')}
        onOpenAsNewConnection={() => void handleDatabaseSwitchConfirm('new-connection')}
      />

      <DuplicateTabDialog
        open={Boolean(duplicateTabRequest)}
        tabTitle={duplicateTabRequest?.title ?? ''}
        onCancel={() => onResolveDuplicateTab?.('cancel')}
        onOverwrite={() => onResolveDuplicateTab?.('overwrite')}
        onOpenNew={() => onResolveDuplicateTab?.('new')}
      />
    </>
  )
}
