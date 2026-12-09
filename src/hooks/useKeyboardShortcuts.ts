import { useEffect, Dispatch, SetStateAction } from 'react'

export interface UseKeyboardShortcutsProps {
  screen: string
  hasDialog: boolean
  shortcutsOpen: boolean
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>
  setSettingsOpen: Dispatch<SetStateAction<boolean>>
  setDialog: Dispatch<SetStateAction<any>>
  handleRun: () => void
  handleCancel?: () => void
  handleSaveQuery: () => void
  openConnectionScreen: () => void
  handleCloseActiveTab: () => void
  handleNewTab: () => void
  handleNewWindow?: () => void
  handleReRun: () => void
  handleCycleTab: (direction: number) => void
  handleSelectTabIndex: (index: number) => void
}

export function useKeyboardShortcuts({
  screen,
  hasDialog,
  shortcutsOpen: _shortcutsOpen,
  setShortcutsOpen,
  setSettingsOpen,
  setDialog,
  handleRun,
  handleSaveQuery,
  openConnectionScreen,
  handleCloseActiveTab,
  handleNewTab,
  handleNewWindow,
  handleReRun,
  handleCycleTab,
  handleSelectTabIndex,
}: UseKeyboardShortcutsProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return

      if (event.key === 'F1') {
        event.preventDefault()
        setShortcutsOpen((value) => !value)
        return
      }

      const target = event.target as HTMLElement | null
      const inEditor = Boolean(target?.closest?.('.monaco-editor'))
      const tagName = target?.tagName
      const isFormField =
        !inEditor &&
        (tagName === 'INPUT' ||
          tagName === 'TEXTAREA' ||
          tagName === 'SELECT' ||
          Boolean((target as any)?.isContentEditable))

      if (!event.ctrlKey && !event.metaKey) {
        if (event.key === 'F5' && !hasDialog && !isFormField) {
          event.preventDefault()
          handleRun()
        }
        return
      }

      if (event.altKey) return

      if (event.key === 'Enter') {
        if (inEditor || hasDialog || isFormField) return
        event.preventDefault()
        handleRun()
        return
      }

      if (hasDialog) return

      const key = event.key.toLowerCase()

      if (key === 's' && !event.shiftKey) {
        event.preventDefault()
        handleSaveQuery()
        return
      }

      if (screen === 'workspace') {
        if (key === 'w') {
          event.preventDefault()
          handleCloseActiveTab()
          return
        }

        if (key === 'r') {
          event.preventDefault()
          handleReRun()
          return
        }
      }

      if (isFormField) return

      if (key === 'n' && event.shiftKey) {
        event.preventDefault()
        handleNewWindow?.()
        return
      }

      if (key === 'n' && !event.shiftKey) {
        if (inEditor) return
        event.preventDefault()
        setDialog({ mode: 'create' })
        return
      }

      if (key === 'o' && !event.shiftKey) {
        event.preventDefault()
        openConnectionScreen()
        return
      }

      if (event.key === ',') {
        event.preventDefault()
        setSettingsOpen(true)
        return
      }

      if (screen !== 'workspace') return

      if (key === 't') {
        event.preventDefault()
        handleNewTab()
        return
      }

      if (event.key === 'Tab') {
        event.preventDefault()
        handleCycleTab(event.shiftKey ? -1 : 1)
        return
      }

      if (/^[1-9]$/.test(event.key)) {
        event.preventDefault()
        handleSelectTabIndex(Number(event.key) - 1)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [
    screen,
    hasDialog,
    setShortcutsOpen,
    setSettingsOpen,
    setDialog,
    handleRun,
    handleSaveQuery,
    openConnectionScreen,
    handleCloseActiveTab,
    handleNewTab,
    handleReRun,
    handleCycleTab,
    handleSelectTabIndex,
  ])
}
