import { useCallback, useEffect, useRef, useState } from 'react'

import type { Widget } from '../types'
import { getColumnWidgets } from '../utils/widgetLayout'

export interface DropTarget {
  column: number
  index: number
}

interface UseWidgetDragOptions {
  widgets: Widget[]
  columnCount: number
  onDrop: (widgetId: string, column: number, index: number) => void
}

const COLUMN_HIT_MARGIN = 20

export function useWidgetDrag(options: UseWidgetDragOptions) {
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const draggedIdRef = useRef<string | null>(null)
  const dropTargetRef = useRef<DropTarget | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options

  const endDrag = useCallback(() => {
    draggedIdRef.current = null
    dropTargetRef.current = null
    setDraggedId(null)
    setDropTarget(null)
  }, [])

  const startDrag = useCallback((widgetId: string) => {
    draggedIdRef.current = widgetId
    dropTargetRef.current = null
    // Chrome builds the drag image inside dragstart and aborts the drag if the
    // source changes in the same tick, so the cards collapse a tick later.
    setTimeout(() => {
      if (draggedIdRef.current === widgetId) setDraggedId(widgetId)
    }, 0)
  }, [])

  // Registered once and read through refs, so no dragover is missed between
  // dragstart and the next effect run.
  useEffect(() => {
    const handleDragOver = (event: DragEvent) => {
      const widgetId = draggedIdRef.current
      const container = document.querySelector('.columns-container')
      if (!widgetId || !container) return
      event.preventDefault()

      const { widgets, columnCount } = optionsRef.current
      const columns = Array.from(container.querySelectorAll('.column'))
      let column = -1
      columns.forEach((element, index) => {
        const rect = element.getBoundingClientRect()
        const isInside =
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top - COLUMN_HIT_MARGIN
        if (isInside) column = index
      })
      if (column === -1) {
        const rect = container.getBoundingClientRect()
        const share = (event.clientX - rect.left) / rect.width
        column = Math.max(0, Math.min(columnCount - 1, Math.floor(share * columnCount)))
      }

      const others = getColumnWidgets(widgets, columnCount, column).filter(({ id }) => id !== widgetId)
      const before = others.findIndex(({ id }) => {
        const rect = columns[column]?.querySelector(`[data-widget-id="${id}"]`)?.getBoundingClientRect()
        return rect !== undefined && event.clientY < rect.top + rect.height / 2
      })
      const index = before === -1 ? others.length : before

      const previous = dropTargetRef.current
      if (previous?.column === column && previous.index === index) return
      dropTargetRef.current = { column, index }
      setDropTarget({ column, index })
    }

    const handleDrop = (event: DragEvent) => {
      const widgetId = draggedIdRef.current
      if (!widgetId) return
      event.preventDefault()
      const target = dropTargetRef.current
      endDrag()
      if (target) optionsRef.current.onDrop(widgetId, target.column, target.index)
    }

    document.addEventListener('dragover', handleDragOver)
    document.addEventListener('drop', handleDrop)
    return () => {
      document.removeEventListener('dragover', handleDragOver)
      document.removeEventListener('drop', handleDrop)
    }
  }, [endDrag])

  return { draggedId, dropTarget, startDrag, endDrag }
}
