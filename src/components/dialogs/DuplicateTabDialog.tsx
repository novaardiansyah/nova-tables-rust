import { useEffect } from 'react'
import Icon from '@/components/common/Icon'

export interface DuplicateTabDialogProps {
  open: boolean
  tabTitle: string
  onCancel: () => void
  onOverwrite: () => void
  onOpenNew: () => void
}

export default function DuplicateTabDialog({
  open,
  tabTitle,
  onCancel,
  onOverwrite,
  onOpenNew,
}: DuplicateTabDialogProps) {
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-6 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md animate-fade-in rounded-xl border border-line-strong bg-surface shadow-2xl shadow-black/70"
      >
        <div className="flex items-start gap-3 p-5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
            <Icon name="info" size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[length:var(--app-text-14)] font-semibold text-text-strong">
              Tab already exists
            </h2>
            <p className="mt-1 whitespace-pre-wrap break-words text-[length:var(--app-text-12)] leading-[calc(var(--app-text-12)+8px)] text-text-soft">
              A query editor tab named “{tabTitle}” is already open. Choose whether to overwrite the existing tab or open it in a new tab.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3.5">
          <button type="button" className="btn-soft" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn-soft" onClick={onOpenNew}>
            Open in New Tab
          </button>
          <button type="button" className="btn-primary" onClick={onOverwrite}>
            Overwrite Tab
          </button>
        </div>
      </div>
    </div>
  )
}
