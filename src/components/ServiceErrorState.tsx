import type { GoogleAuthIssue } from '../services/googleAuth'

interface ServiceErrorStateProps {
  issue: GoogleAuthIssue
  busy?: boolean
  onPrimary: () => void
  onDisconnect: () => void
}

export function ServiceErrorState({ issue, busy = false, onPrimary, onDisconnect }: ServiceErrorStateProps) {
  return (
    <div className="empty" role="alert">
      <h4 className="empty-title">{issue.title}</h4>
      <p className="empty-text">{issue.description}</p>
      <div className="mt-2 flex items-center gap-1.5">
        <button type="button" onClick={onPrimary} disabled={busy} className="btn btn-primary btn-sm">
          {busy ? 'Working...' : issue.needsReconnect ? 'Reconnect' : 'Try again'}
        </button>
        <button type="button" onClick={onDisconnect} disabled={busy} className="btn btn-plain btn-sm">
          Disconnect
        </button>
      </div>
      {issue.raw && (
        <details className="mt-2 max-w-full text-2xs text-ink-muted">
          <summary className="cursor-pointer select-none hover:text-ink-secondary">Details</summary>
          <p className="mt-1 break-words px-2">{issue.raw}</p>
        </details>
      )}
    </div>
  )
}
