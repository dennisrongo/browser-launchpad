import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'

export interface MenuItem {
  label: string
  icon?: ReactNode
  danger?: boolean
  separatorBefore?: boolean
  onSelect: () => void
}

interface MenuProps {
  anchorRef: RefObject<HTMLElement>
  items: MenuItem[]
  label: string
  onClose: () => void
}

const VIEWPORT_PADDING = 8
const GAP = 4

export function Menu({ anchorRef, items, label, onClose }: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    const menu = menuRef.current
    if (!anchor || !menu) return
    const rect = anchor.getBoundingClientRect()
    const { offsetWidth, offsetHeight } = menu
    const left = Math.min(
      Math.max(rect.right - offsetWidth, VIEWPORT_PADDING),
      window.innerWidth - offsetWidth - VIEWPORT_PADDING
    )
    const below = rect.bottom + GAP
    const fitsBelow = below + offsetHeight <= window.innerHeight - VIEWPORT_PADDING
    const top = fitsBelow ? below : Math.max(VIEWPORT_PADDING, rect.top - GAP - offsetHeight)
    setPosition({ top, left })
  }, [anchorRef])

  useEffect(() => {
    const anchor = anchorRef.current
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!menuRef.current?.contains(target) && !anchor?.contains(target)) onCloseRef.current()
    }
    const close = () => onCloseRef.current()
    const handleScroll = (event: Event) => {
      if (anchor && (event.target as Node).contains(anchor)) close()
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [anchorRef])

  const handleKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      onClose()
      anchorRef.current?.focus()
      return
    }
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const current = buttons.indexOf(document.activeElement as HTMLElement)
    let next = -1
    if (event.key === 'ArrowDown') next = (current + 1) % buttons.length
    else if (event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = buttons.length - 1
    if (next < 0) return
    event.preventDefault()
    buttons[next]?.focus()
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      className="menu"
      style={position ?? { top: 0, left: 0, opacity: 0 }}
      onKeyDown={handleKeyDown}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDragStart={(event) => event.stopPropagation()}
    >
      {items.map((item, index) => (
        <div key={index} role="none">
          {item.separatorBefore && <div className="menu-sep" role="separator" />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`menu-item ${item.danger ? 'danger' : ''}`}
            onClick={() => {
              onClose()
              anchorRef.current?.focus({ preventScroll: true })
              item.onSelect()
            }}
          >
            {item.icon}
            {item.label}
          </button>
        </div>
      ))}
    </div>,
    document.body
  )
}
