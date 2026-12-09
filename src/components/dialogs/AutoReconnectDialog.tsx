import { useEffect, useRef, useState } from 'react'
import Icon from '@/components/common/Icon'
import { ConnectionModel } from '@/api/types'

export interface AutoReconnectDialogProps {
  open: boolean
  connection: ConnectionModel | null
  countdownSeconds?: number
  onCancel: () => void
  onConfirm: () => void
}

export default function AutoReconnectDialog({
  open,
  connection,
  countdownSeconds = 7,
  onCancel,
  onConfirm,
}: AutoReconnectDialogProps) {
  const [secondsLeft, setSecondsLeft] = useState(countdownSeconds)
  const triggeredRef = useRef(false)

  useEffect(() => {
    if (!open || !connection) {
      setSecondsLeft(countdownSeconds)
      triggeredRef.current = false
      return
    }

    setSecondsLeft(countdownSeconds)
    triggeredRef.current = false

    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval)
          if (!triggeredRef.current) {
            triggeredRef.current = true
            onConfirm()
          }
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => window.clearInterval(interval)
  }, [open, connection, countdownSeconds, onConfirm])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onCancel])

  if (!open || !connection) return null

  const databaseLabel = connection.databaseName || connection.database || null
  const driverLabel = connection.driverType === 'mysql' ? 'MySQL' : 'SQL Server'
  const progressPercent = Math.max(0, Math.min(100, (secondsLeft / countdownSeconds) * 100))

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
            <Icon name="server" size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[length:var(--app-text-14)] font-semibold text-text-strong">
              Restore Last Session
            </h2>
            <p className="mt-1 text-[length:var(--app-text-12)] leading-[calc(var(--app-text-12)+6px)] text-text-soft">
              Would you like to reconnect to your most recent connection?
            </p>

            <div className="mt-3 rounded-lg border border-line bg-base/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[length:var(--app-text-13)] font-semibold text-text-strong">
                  {connection.name}
                </span>
                <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[length:var(--app-text-10)] font-medium text-accent">
                  {driverLabel}
                </span>
              </div>
              <div className="mt-1 truncate text-[length:var(--app-text-11)] text-text-muted">
                {connection.host}:{connection.port}
                {databaseLabel ? ` · ${databaseLabel}` : ''}
              </div>
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between text-[length:var(--app-text-11)] text-text-muted">
                <span>Connecting automatically in {secondsLeft}s…</span>
                <span className="tabular-nums">{secondsLeft}s</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
          <button type="button" className="btn-soft" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={onConfirm}>
            Connect Now ({secondsLeft}s)
          </button>
        </div>
      </div>
    </div>
  )
}
