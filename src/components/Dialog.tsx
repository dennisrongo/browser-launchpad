import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

interface DialogProps {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
  closeLabel?: string
  role?: 'dialog' | 'alertdialog'
}

interface ConfirmDialogProps {
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const openDialogs: HTMLElement[] = []

export function isDialogOpen(): boolean {
  return openDialogs.length > 0
}

export function Dialog({
  title,
  onClose,
  children,
  footer,
  width = 420,
  closeLabel = 'Close',
  role = 'dialog',
}: DialogProps) {
  const titleId = useId()
  // Read while rendering: an autofocused field takes the focus before effects run.
  const [previousFocus] = useState(() => document.activeElement as HTMLElement | null)
  const panelRef = useRef<HTMLDivElement>(null)
  const pressStartedOnScrim = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    openDialogs.push(panel)
    if (!panel.contains(document.activeElement)) panel.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== panel || event.defaultPrevented) return

      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }

      if (event.key !== 'Tab') return
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.getClientRects().length > 0
      )
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      openDialogs.splice(openDialogs.indexOf(panel), 1)
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [previousFocus])

  // The portal keeps the dialog out of the card's stacking context, but React
  // events still bubble to the card that rendered it, so drags stop here.
  return createPortal(
    <div
      className="dialog-scrim"
      onMouseDown={(event) => {
        pressStartedOnScrim.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget && pressStartedOnScrim.current) onClose()
      }}
      onDragStart={(event) => event.stopPropagation()}
    >
      <div
        ref={panelRef}
        className="dialog"
        style={{ maxWidth: width }}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="dialog-head">
          <h2 id={titleId} className="dialog-title">
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel}>
            <X size={14} />
          </button>
        </div>
        <div className="dialog-body scrollbar-thin">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      title={title}
      onClose={onCancel}
      role="alertdialog"
      width={380}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy} autoFocus>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-sm text-ink-secondary leading-relaxed">{children}</div>
    </Dialog>
  )
}
