import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface WidgetSlotElements {
  subtitle: HTMLElement | null
  actions: HTMLElement | null
}

export const WidgetSlotsContext = createContext<WidgetSlotElements>({ subtitle: null, actions: null })

/** Grey text next to the widget title in the card header. */
export function WidgetSubtitle({ children }: { children: ReactNode }) {
  const { subtitle } = useContext(WidgetSlotsContext)
  return subtitle && createPortal(children, subtitle)
}

/** Icon buttons in the card header, left of the options menu. */
export function WidgetActions({ children }: { children: ReactNode }) {
  const { actions } = useContext(WidgetSlotsContext)
  return actions && createPortal(children, actions)
}
