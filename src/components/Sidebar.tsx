import React, { useCallback, useEffect, useState } from 'react'
import { api } from '@/api'
import ContextMenu, { ContextMenuItem } from '@/components/common/ContextMenu'
import Icon, { BrandMark, Spinner } from '@/components/common/Icon'

export const SIDEBAR_DEFAULT_WIDTH = 288
const SIDEBAR_MIN_WIDTH = 220
const SIDEBAR_MAX_WIDTH = 560

export interface SidebarTable {
  schema: string
  name: string
  [key: string]: unknown
}

export interface SidebarModule {
  schema: string
  name: string
  type?: 'function' | 'procedure' | string
  [key: string]: unknown
}

export interface SidebarSessionItem {
  connectionId: string
  connection: {
    id: string
    name: string
    host: string
    port: number
    driverType?: string
    [key: string]: unknown
  }
  activeDatabase?: string | null
  databases: Array<{ name: string; [key: string]: unknown }>
  tables: {
    status: 'idle' | 'loading' | 'ready' | 'error' | string
    tables: SidebarTable[]
    error?: string | null
  }
  modules: {
    status: 'idle' | 'loading' | 'ready' | 'error' | string
    modules: SidebarModule[]
    error?: string | null
  }
}

export interface SidebarProps {
  sessions: SidebarSessionItem[]
  activeConnectionId?: string | null
  appVersion?: string
  pinnedTables: string[]
  onActivateSession: (connectionId: string) => void
  onCloseSession: (connectionId: string) => void
  onOpenConnectionSettings?: (connectionId: string) => void
  onBrowseTable: (table: SidebarTable) => void
  onNewRecord: (table: SidebarTable) => void
  onCopyObjectName: (object: { schema: string; name: string }) => void
  onScriptTable: (table: SidebarTable) => void
  onGenerateErd?: (table: SidebarTable) => void
  onRefreshDatabases: (connectionId: string) => void
  onOpenStructure: (table: SidebarTable) => void
  onOpenModule: (module: SidebarModule) => void
  onCopyModuleDefinition: (module: SidebarModule) => void
  onNewFunction: (driverType?: string) => void
  onNewTable: (table?: SidebarTable) => void
  onRenameTable: (table: SidebarTable) => void
  onCloneTable: (table: SidebarTable) => void
  onTruncateTable: (table: SidebarTable) => void
  onDropTable: (table: SidebarTable) => void
  onTogglePin: (table: SidebarTable) => void
  selectedTable?: string | null
  onSelectTable: (key: string) => void
  selectedModule?: string | null
  onSelectModule: (key: string) => void
  width?: number
  onWidthChange: (width: number) => void
  collapsed?: boolean
  onToggleCollapsed: (collapsed: boolean) => void
  onOpenCreateDatabase?: (connectionId?: string) => void
  onOpenDropDatabase?: (connectionId?: string) => void
  onManageUsers?: (connectionId?: string) => void
  canCreateDatabase?: boolean
  canDropDatabase?: boolean
  canManageUsers?: boolean
  onReorderSessions?: (fromConnectionId: string, toConnectionId: string, position: 'before' | 'after') => void
}

type MenuState =
  | { x: number; y: number; kind: 'connection'; item: SidebarSessionItem }
  | { x: number; y: number; kind: 'table'; table: SidebarTable }
  | { x: number; y: number; kind: 'module'; module: SidebarModule }
  | { x: number; y: number; kind: 'tables-header'; item: SidebarSessionItem }
  | { x: number; y: number; kind: 'modules-header'; item: SidebarSessionItem }
  | null

function sortMenuItems(items: ContextMenuItem[]): ContextMenuItem[] {
  return [...items].sort((a, b) => a.label.localeCompare(b.label))
}

export default function Sidebar({
  sessions,
  activeConnectionId,
  appVersion,
  pinnedTables,
  onActivateSession,
  onCloseSession,
  onOpenConnectionSettings,
  onBrowseTable,
  onNewRecord,
  onCopyObjectName,
  onScriptTable,
  onRefreshDatabases,
  onOpenStructure,
  onOpenModule,
  onGenerateErd,
  onCopyModuleDefinition,
  onNewFunction,
  onNewTable,
  onRenameTable,
  onCloneTable,
  onTruncateTable,
  onDropTable,
  onTogglePin,
  selectedTable,
  onSelectTable,
  selectedModule,
  onSelectModule,
  width = SIDEBAR_DEFAULT_WIDTH,
  onWidthChange,
  collapsed = false,
  onToggleCollapsed,
  onOpenCreateDatabase,
  onOpenDropDatabase,
  onManageUsers,
  canCreateDatabase = true,
  canDropDatabase = true,
  canManageUsers = true,
  onReorderSessions,
}: SidebarProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [menu, setMenu] = useState<MenuState>(null)
  const [filter, setFilter] = useState('')
  const [dragSessionId, setDragSessionId] = useState<string | null>(null)
  const [dropSessionTarget, setDropSessionTarget] = useState<{ connectionId: string; position: 'before' | 'after' } | null>(null)

  const handleResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()

      const startX = event.clientX
      const startWidth = Math.max(width, SIDEBAR_MIN_WIDTH)
      const move = (moveEvent: PointerEvent) => {
        const next = Math.min(
          Math.max(startWidth + (moveEvent.clientX - startX), SIDEBAR_MIN_WIDTH),
          SIDEBAR_MAX_WIDTH,
        )
        onWidthChange(next)
      }
      const stop = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', stop)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }

      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', stop)
    },
    [onWidthChange, width],
  )

  useEffect(() => {
    setFilter('')
  }, [activeConnectionId])

  const filterText = filter.trim().toLowerCase()

  const matchesFilter = (schema: string, name: string) =>
    filterText === '' || `${schema}.${name}`.toLowerCase().includes(filterText)

  const shouldShowSchemaPrefix = (
    item: SidebarSessionItem,
    schema: string | undefined | null,
  ) => {
    if (!schema || schema === 'dbo') return false
    if (item.connection.driverType === 'mysql' && schema === item.activeDatabase) return false
    return true
  }

  const handleConnectionContextMenu = (event: React.MouseEvent, item: SidebarSessionItem) => {
    event.preventDefault()
    event.stopPropagation()
    if (item.connectionId !== activeConnectionId) {
      onActivateSession(item.connectionId)
    }
    setMenu({ x: event.clientX, y: event.clientY, kind: 'connection', item })
  }

  const handleTableContextMenu = (event: React.MouseEvent, table: SidebarTable) => {
    event.preventDefault()
    onSelectTable(`${table.schema}.${table.name}`)
    setMenu({ x: event.clientX, y: event.clientY, kind: 'table', table })
  }

  const handleModuleContextMenu = (event: React.MouseEvent, module: SidebarModule) => {
    event.preventDefault()
    onSelectModule(`${module.schema}.${module.name}`)
    setMenu({ x: event.clientX, y: event.clientY, kind: 'module', module })
  }

  const pinned = new Set(pinnedTables)

  const renderTable = (item: SidebarSessionItem, table: SidebarTable) => {
    const key = `${table.schema}.${table.name}`
    const showSchema = shouldShowSchemaPrefix(item, table.schema)
    return (
      <div
        key={key}
        onDoubleClick={() => onBrowseTable(table)}
        onContextMenu={(event) => handleTableContextMenu(event, table)}
        className="group/table flex items-center gap-1.5 rounded px-2 py-[3px] text-[length:var(--app-text-12)] text-text hover:bg-tint/[0.04]"
      >
        <Icon name="table" size={11} className="shrink-0 text-text-faint" />
        <button
          type="button"
          onClick={() => onSelectTable(key)}
          className={`flex min-w-0 flex-1 items-center truncate text-left ${
            selectedTable === key ? 'text-accent' : ''
          }`}
        >
          {showSchema ? <span className="text-text-faint">{table.schema}.</span> : null}
          <span className="truncate">{table.name}</span>
        </button>
        <button
          type="button"
          className={`icon-btn h-5 w-5 shrink-0 ${
            pinned.has(key) ? 'text-accent' : 'opacity-0 group-hover/table:opacity-100'
          }`}
          title={pinned.has(key) ? 'Unpin from Top' : 'Pin to Top'}
          onClick={() => onTogglePin(table)}
        >
          <Icon name="pin" size={10} />
        </button>
      </div>
    )
  }

  const renderModule = (item: SidebarSessionItem, module: SidebarModule) => {
    const key = `${module.schema}.${module.name}`
    const showSchema = shouldShowSchemaPrefix(item, module.schema)
    return (
      <div
        key={key}
        onDoubleClick={() => onOpenModule(module)}
        onContextMenu={(event) => handleModuleContextMenu(event, module)}
        className="group/module flex items-center gap-1.5 rounded px-2 py-[3px] text-[length:var(--app-text-12)] text-text hover:bg-tint/[0.04]"
      >
        <Icon
          name={module.type === 'function' ? 'function' : 'procedure'}
          size={11}
          className="shrink-0 text-text-faint"
        />
        <button
          type="button"
          onClick={() => onSelectModule(key)}
          className={`flex min-w-0 flex-1 items-center truncate text-left ${
            selectedModule === key ? 'text-accent' : ''
          }`}
        >
          {showSchema ? <span className="text-text-faint">{module.schema}.</span> : null}
          <span className="truncate">{module.name}</span>
        </button>
        <span className="shrink-0 text-[length:var(--app-text-9)] uppercase tracking-wider text-text-faint">
          {module.type === 'function' ? 'fn' : 'sp'}
        </span>
      </div>
    )
  }

  const orderedTablesFor = (tables: SidebarTable[]) =>
    tables
      .map((table, index) => ({ table, index }))
      .sort((left, right) => {
        const leftRank = pinned.has(`${left.table.schema}.${left.table.name}`) ? 0 : 1
        const rightRank = pinned.has(`${right.table.schema}.${right.table.name}`) ? 0 : 1
        return leftRank - rightRank || left.index - right.index
      })
      .map((entry) => entry.table)

  const renderGroup = (item: SidebarSessionItem, group: 'tables' | 'modules') => {
    const key = `${item.connectionId}:${group}`
    const isOpen = !collapsedGroups[key] || filterText !== ''
    const state = group === 'tables' ? item.tables : item.modules
    const items = (group === 'tables' ? (state as any).tables : (state as any).modules) || []
    const visible = items.filter((entry: SidebarTable | SidebarModule) => matchesFilter(entry.schema, entry.name))
    const count = state.status === 'ready' ? (filterText === '' ? items.length : visible.length) : null

    return (
      <div key={group}>
        <button
          type="button"
          onClick={() => setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))}
          onContextMenu={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setMenu({
              x: event.clientX,
              y: event.clientY,
              kind: group === 'tables' ? 'tables-header' : 'modules-header',
              item,
            })
          }}
          className="tree-row"
        >
          <Icon
            name="chevron-right"
            size={11}
            className={`shrink-0 text-text-faint transition-transform ${isOpen ? 'rotate-90' : ''}`}
          />
          <Icon
            name={group === 'tables' ? 'table' : 'code'}
            size={12}
            className="shrink-0 text-text-muted"
          />
          <span className="truncate">{group === 'tables' ? 'Tables' : 'Functions'}</span>
          {count !== null ? (
            <span className="ml-auto tabular-nums text-[length:var(--app-text-10)] text-text-faint">{count}</span>
          ) : null}
        </button>

        {isOpen ? (
          <div className="ml-3 space-y-px border-l border-line pl-1.5">
            {state.status === 'loading' ? (
              <div className="flex items-center gap-2 px-2 py-1 text-[length:var(--app-text-11)] text-text-muted">
                <Spinner size={11} />
                {group === 'tables' ? 'Loading tables…' : 'Loading functions…'}
              </div>
            ) : null}

            {state.status === 'error' ? (
              <p className="px-2 py-1 text-[length:var(--app-text-11)] leading-[calc(var(--app-text-12)+4px)] text-text-danger">
                {state.error}
              </p>
            ) : null}

            {state.status === 'ready' && visible.length === 0 ? (
              <p className="px-2 py-1 text-[length:var(--app-text-11)] text-text-faint">
                {filterText === ''
                  ? `No ${group === 'tables' ? 'tables' : 'functions'}`
                  : 'No matches'}
              </p>
            ) : null}

            {state.status === 'ready' ? (
              group === 'tables' ? (
                orderedTablesFor(visible as SidebarTable[]).map((table) => renderTable(item, table))
              ) : (
                (visible as SidebarModule[]).map((module) => renderModule(item, module))
              )
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  const renderConnectionItem = (item: SidebarSessionItem, index: number) => {
    const isActive = item.connectionId === activeConnectionId

    const isDragging = dragSessionId === item.connectionId
    const dropIndicator = (position: 'before' | 'after') =>
      dropSessionTarget?.connectionId === item.connectionId && dropSessionTarget.position === position

    const handleSessionDragStart = (event: React.DragEvent<HTMLDivElement>) => {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', item.connectionId)
      const icon = document.createElement('div')
      icon.style.width = '24px'
      icon.style.height = '24px'
      icon.style.display = 'flex'
      icon.style.alignItems = 'center'
      icon.style.justifyContent = 'center'
      icon.style.position = 'fixed'
      icon.style.top = '-9999px'
      icon.style.left = '-9999px'
      icon.style.borderRadius = '4px'
      icon.style.backgroundColor = 'rgba(22, 28, 38, 0.95)'
      icon.style.color = '#94a3b8'
      icon.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.4" fill="currentColor" stroke="none"/></svg>`
      document.body.appendChild(icon)
      event.dataTransfer.setDragImage(icon, 12, 12)
      requestAnimationFrame(() => icon.remove())
      setDragSessionId(item.connectionId)
    }

    const handleSessionDragOver = (event: React.DragEvent<HTMLDivElement>) => {
      if (!dragSessionId || dragSessionId === item.connectionId) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'
      const rect = event.currentTarget.getBoundingClientRect()
      const mid = rect.top + rect.height / 2
      setDropSessionTarget({ connectionId: item.connectionId, position: event.clientY < mid ? 'before' : 'after' })
    }

    const handleSessionDrop = (event: React.DragEvent<HTMLDivElement>) => {
      if (!dragSessionId || dragSessionId === item.connectionId) return
      event.preventDefault()
      event.stopPropagation()
      if (dropSessionTarget?.connectionId === item.connectionId) {
        onReorderSessions?.(dragSessionId, item.connectionId, dropSessionTarget.position)
      } else {
        onReorderSessions?.(dragSessionId, item.connectionId, 'after')
      }
      setDragSessionId(null)
      setDropSessionTarget(null)
    }

    const handleSessionDragEnd = () => {
      setDragSessionId(null)
      setDropSessionTarget(null)
    }

    return (
      <div
        key={item.connectionId}
        draggable
        onContextMenu={(event) => handleConnectionContextMenu(event, item)}
        onDragStart={handleSessionDragStart}
        onDragOver={handleSessionDragOver}
        onDrop={handleSessionDrop}
        onDragEnd={handleSessionDragEnd}
        className={`relative flex justify-center ${
          isDragging ? 'cursor-grabbing opacity-40' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        {dropIndicator('before') ? <span className="pointer-events-none absolute -top-1 left-0.5 right-0.5 h-[2px] rounded-full bg-accent" /> : null}
        {dropIndicator('after') ? <span className="pointer-events-none absolute -bottom-1 left-0.5 right-0.5 h-[2px] rounded-full bg-accent" /> : null}
        <button
          type="button"
          onClick={() => {
            if (!isActive) onActivateSession(item.connectionId)
          }}
          aria-label={item.connection.name}
          className={`relative flex h-8 w-8 items-center justify-center rounded-md border text-[length:var(--app-text-12)] font-semibold tabular-nums transition-colors ${
            isActive
              ? 'border-accent/50 bg-accent-soft text-text-strong'
              : 'border-line bg-elevated/40 text-text-muted hover:border-line-strong hover:bg-tint/[0.06] hover:text-text'
          }`}
        >
          <span>{index + 1}</span>
          <span
            className={`absolute top-1 right-1 h-[5px] w-[5px] rounded-full ${
              isActive ? 'bg-success shadow-[0_0_5px_rgba(52,211,153,0.7)]' : 'bg-line-strong'
            }`}
          />
        </button>
      </div>
    )
  }

  const activeSession =
    sessions.find((item) => item.connectionId === activeConnectionId) ?? sessions[0] ?? null

  const renderPanel = (toggleAction: { icon: string; title: string; onClick: () => void }) => (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <BrandMark size={20} />
        <span className="min-w-0 truncate text-[length:var(--app-text-13)] font-semibold tracking-tight text-text-strong">Nova Tables</span>
        <button
          type="button"
          className="icon-btn ml-auto h-6 w-6 shrink-0"
          title={toggleAction.title}
          aria-label={toggleAction.title}
          onClick={toggleAction.onClick}
        >
          <Icon name={toggleAction.icon} size={13} />
        </button>
      </div>

      {sessions.length === 0 ? (
        <div className="flex-1 overflow-y-auto px-2 pb-3">
          <div className="mx-1 mt-2 rounded-lg border border-dashed border-line-strong px-3 py-6 text-center">
            <Icon name="server" size={18} className="mx-auto mb-2 text-text-faint" />
            <p className="text-[length:var(--app-text-12)] text-text-muted">No connection open</p>
            <p className="mt-1 text-[length:var(--app-text-11)] text-text-faint">Pick one to browse its databases.</p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {sessions.length > 1 ? (
            <div className="flex w-11 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-line bg-base/40 px-1.5 py-2">
              {sessions.map(renderConnectionItem)}
            </div>
          ) : null}

          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {activeSession ? (
              <>
                <div className={`shrink-0 pt-2.5 pb-1.5 ${sessions.length <= 1 ? 'px-4' : 'px-2.5'}`}>
                  <div
                    onContextMenu={(event) => handleConnectionContextMenu(event, activeSession)}
                    className="mb-2"
                  >
                    <div className="truncate text-[length:var(--app-text-11)] font-semibold text-text-strong">
                      {activeSession.connection.name}
                    </div>
                    <div className="truncate text-[length:var(--app-text-10)] text-text-muted">
                      {activeSession.connection.host}:{activeSession.connection.port}
                      {activeSession.activeDatabase ? ` · ${activeSession.activeDatabase}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-md border border-line bg-base px-2 py-[5px] focus-within:border-accent/70 focus-within:ring-2 focus-within:ring-accent/20">
                    <Icon name="search" size={12} className="shrink-0 text-text-faint" />
                    <input
                      type="text"
                      value={filter}
                      onChange={(event) => setFilter(event.target.value)}
                      placeholder="Search here.."
                      aria-label="Search here.."
                      className="w-full min-w-0 bg-transparent text-[length:var(--app-text-12)] text-text placeholder:text-text-muted"
                    />
                    {filter ? (
                      <button
                        type="button"
                        className="icon-btn h-4 w-4 text-text-faint hover:text-text"
                        title="Clear Filter"
                        aria-label="Clear Filter"
                        onClick={() => setFilter('')}
                      >
                        <Icon name="x" size={11} />
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className={`min-h-0 flex-1 overflow-y-auto pb-3 ${sessions.length <= 1 ? 'px-3' : 'px-2'}`}>
                  {renderGroup(activeSession, 'tables')}
                  {renderGroup(activeSession, 'modules')}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      <div className="flex h-8 shrink-0 items-center justify-between border-t border-line px-4 text-[length:var(--app-text-10)] text-text-faint">
        <a
          href="https://novaardiansyah.id"
          onClick={(e) => {
            e.preventDefault()
            void api.openExternal('https://novaardiansyah.id')
          }}
          className="transition-colors hover:text-text hover:underline"
        >
          by Nova Ardiansyah
        </a>
        {appVersion ? (
          <a
            href="https://nova-tables.novaardiansyah.id"
            onClick={(e) => {
              e.preventDefault()
              void api.openExternal('https://nova-tables.novaardiansyah.id')
            }}
            className="transition-colors hover:text-text hover:underline"
          >
            v{appVersion}
          </a>
        ) : null}
      </div>
    </>
  )

  const menuNode = menu ? (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      items={sortMenuItems(
        menu.kind === 'connection'
          ? ([
              {
                id: 'close-connection',
                label: 'Close Connection',
                onSelect: () => onCloseSession(menu.item.connectionId),
              },
              {
                id: 'delete-database',
                label: 'Delete Database',
                disabled: !canDropDatabase,
                onSelect: () => onOpenDropDatabase?.(menu.item.connectionId),
              },
              {
                id: 'new-database',
                label: 'New Database',
                disabled: !canCreateDatabase,
                onSelect: () => onOpenCreateDatabase?.(menu.item.connectionId),
              },
              {
                id: 'refresh-connection',
                label: 'Refresh',
                onSelect: () => onRefreshDatabases(menu.item.connectionId),
              },
              {
                id: 'connection-settings',
                label: 'Settings',
                onSelect: () => onOpenConnectionSettings?.(menu.item.connectionId),
              },
              {
                id: 'users-permissions',
                label: 'User & Permission',
                disabled: !canManageUsers,
                onSelect: () => onManageUsers?.(menu.item.connectionId),
              },
            ] as ContextMenuItem[])
          : menu.kind === 'module'
          ? ([
              {
                id: 'open-new-tab',
                label: 'Open New Tab',
                onSelect: () => onOpenModule(menu.module),
              },
              {
                id: 'copy-object-name',
                label: 'Copy Object Name',
                onSelect: () => onCopyObjectName(menu.module),
              },
              {
                id: 'copy-module-definition',
                label: 'Copy Definition',
                onSelect: () => onCopyModuleDefinition(menu.module),
              },
              {
                id: 'new-function',
                label: 'New Function',
                onSelect: () => onNewFunction(),
              },
            ] as ContextMenuItem[])
          : menu.kind === 'tables-header'
          ? ([
              {
                id: 'new-table',
                label: 'New Table',
                onSelect: () =>
                  onNewTable({
                    schema:
                      menu.item.connection.driverType === 'mysql'
                        ? (menu.item.activeDatabase || '')
                        : 'dbo',
                    name: '',
                  }),
              },
            ] as ContextMenuItem[])
          : menu.kind === 'modules-header'
          ? ([
              {
                id: 'new-functions',
                label: 'New Functions',
                onSelect: () => onNewFunction(menu.item.connection.driverType),
              },
            ] as ContextMenuItem[])
          : ([
              {
                id: 'open-new-tab',
                label: 'Open New Tab',
                onSelect: () => onBrowseTable(menu.table),
              },
              {
                id: 'new-record',
                label: 'New Record',
                onSelect: () => onNewRecord(menu.table),
              },
              {
                id: 'copy-object-name',
                label: 'Copy Object Name',
                onSelect: () => onCopyObjectName(menu.table),
              },
              {
                id: 'script-table',
                label: 'Script as CREATE',
                onSelect: () => onScriptTable(menu.table),
              },
              {
                id: 'open-structure',
                label: 'Design Table',
                onSelect: () => onOpenStructure(menu.table),
              },
              {
                id: 'generate-erd',
                label: 'Generate ERD',
                onSelect: () => onGenerateErd?.(menu.table),
              },
              {
                id: 'new-table',
                label: 'New Table',
                onSelect: () => onNewTable(menu.table),
              },
              {
                id: 'rename',
                label: 'Rename Table',
                onSelect: () => onRenameTable(menu.table),
              },
              {
                id: 'clone',
                label: 'Clone',
                onSelect: () => onCloneTable(menu.table),
              },
              {
                id: 'pin-to-top',
                label: pinnedTables.includes(`${menu.table.schema}.${menu.table.name}`)
                  ? 'Unpin from Top'
                  : 'Pin to Top',
                onSelect: () => onTogglePin(menu.table),
              },
              {
                id: 'truncate',
                label: 'Truncate Table',
                onSelect: () => onTruncateTable(menu.table),
              },
              {
                id: 'drop-table',
                label: 'Drop Table',
                onSelect: () => onDropTable(menu.table),
              },
            ] as ContextMenuItem[])
      )}
      onClose={() => setMenu(null)}
    />
  ) : null

  if (collapsed) {
    return (
      <>
        <aside className="flex w-11 shrink-0 flex-col items-center gap-2 border-r border-line bg-panel py-3">
          <button
            type="button"
            className="icon-btn h-7 w-7"
            title="Show Sidebar"
            aria-label="Show Sidebar"
            onClick={() => onToggleCollapsed(false)}
          >
            <Icon name="chevron-right" size={13} />
          </button>
          <BrandMark size={18} className="mt-1 opacity-70" />
        </aside>

        {menuNode}
      </>
    )
  }

  const effectiveWidth = Math.max(width, SIDEBAR_MIN_WIDTH)

  return (
    <aside style={{ width: effectiveWidth }} className="relative flex shrink-0 flex-col border-r border-line bg-panel">
      {renderPanel({
        icon: 'panel-left',
        title: 'Collapse Sidebar',
        onClick: () => onToggleCollapsed(true),
      })}

      <div
        onPointerDown={handleResizePointerDown}
        onDoubleClick={() => onWidthChange(SIDEBAR_DEFAULT_WIDTH)}
        className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-accent/40"
        title="Drag to resize"
      />

      {menuNode}
    </aside>
  )
}
