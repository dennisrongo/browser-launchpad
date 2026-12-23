import type { Page, Widget } from '../types'

// A widget's stored `column` can exceed the current grid_columns setting (the
// grid was shrunk after the widget was placed). It shows in the last visible
// column, so every column-aware calculation has to go through these helpers.
export function getEffectiveColumn(column: number | undefined, columnCount: number): number {
  return Math.min(Math.max(column ?? 0, 0), columnCount - 1)
}

export function getColumnWidgets(widgets: Widget[], columnCount: number, column: number): Widget[] {
  return widgets
    .filter((widget) => getEffectiveColumn(widget.column, columnCount) === column)
    .sort((a, b) => (a.column ?? 0) - (b.column ?? 0) || (a.order ?? 0) - (b.order ?? 0))
}

export function getColumns(widgets: Widget[], columnCount: number): Widget[][] {
  return Array.from({ length: columnCount }, (_, column) => getColumnWidgets(widgets, columnCount, column))
}

/** Puts a widget at an index of a column and renumbers that column. */
export function insertWidget(
  widgets: Widget[],
  widget: Widget,
  columnCount: number,
  column: number,
  index: number
): Widget[] {
  const others = widgets.filter(({ id }) => id !== widget.id)
  const columnWidgets = getColumnWidgets(others, columnCount, column)
  columnWidgets.splice(Math.min(index, columnWidgets.length), 0, widget)

  const orderById = new Map(columnWidgets.map(({ id }, order) => [id, order]))
  return [...others, widget].map((item) => {
    const order = orderById.get(item.id)
    return order === undefined ? item : { ...item, column, order }
  })
}

export function appendToShortestColumn(widgets: Widget[], widget: Widget, columnCount: number): Widget[] {
  const lengths = getColumns(widgets, columnCount).map((column) => column.length)
  const shortest = lengths.indexOf(Math.min(...lengths))
  return insertWidget(widgets, widget, columnCount, shortest, lengths[shortest])
}

/** Fills in fields that older versions did not store. */
export function normalizePages(pages: Page[]): Page[] {
  return pages.map((page) => ({
    ...page,
    widgets: (page.widgets ?? []).map((widget, index) => ({
      ...widget,
      column: widget.column ?? 0,
      order: widget.order ?? index,
      updated_at: widget.updated_at ?? page.updated_at ?? widget.created_at ?? new Date().toISOString(),
    })),
  }))
}

export function findWidget(pages: Page[], widgetId: string): { page: Page; widget: Widget } | null {
  for (const page of pages) {
    const widget = page.widgets.find(({ id }) => id === widgetId)
    if (widget) return { page, widget }
  }
  return null
}
