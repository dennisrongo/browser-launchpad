import { format, isBefore, isThisYear, isToday, isTomorrow, parseISO, startOfToday } from 'date-fns'

import type { TodoItem, TodoWidgetConfig } from '../../types'

type Priority = TodoItem['priority']
type Filter = TodoWidgetConfig['filter']
type SortBy = TodoWidgetConfig['sortBy']

export const PRIORITIES: { value: Priority; label: string; chip: string }[] = [
  { value: 'low', label: 'Low', chip: 'chip-low' },
  { value: 'medium', label: 'Medium', chip: 'chip-med' },
  { value: 'high', label: 'High', chip: 'chip-high' },
]

export const SORT_LABELS: Record<SortBy, string> = {
  manual: 'Manual order',
  priority: 'By priority',
  dueDate: 'By due date',
}

export const FILTERS: Record<Filter, { label: string; empty: string; matches: (item: TodoItem) => boolean }> = {
  all: { label: 'All', empty: 'No tasks yet', matches: (item) => !item.archived },
  active: { label: 'Active', empty: 'Nothing left to do', matches: (item) => !item.archived && !item.completed },
  completed: { label: 'Completed', empty: 'No completed tasks', matches: (item) => !item.archived && item.completed },
  archived: { label: 'Archived', empty: 'No archived tasks', matches: (item) => item.archived },
}

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
const NO_DUE_DATE = '9999'

export const byOrder = (a: TodoItem, b: TodoItem) => a.order - b.order

const COMPARE: Record<SortBy, (a: TodoItem, b: TodoItem) => number> = {
  manual: byOrder,
  priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byOrder(a, b),
  dueDate: (a, b) => (a.dueDate ?? NO_DUE_DATE).localeCompare(b.dueDate ?? NO_DUE_DATE) || byOrder(a, b),
}

export function getVisibleTasks({ items, filter, sortBy }: TodoWidgetConfig): TodoItem[] {
  return items.filter(FILTERS[filter].matches).sort(COMPARE[sortBy])
}

// parseISO reads a plain yyyy-mm-dd as local midnight, new Date() as UTC.
export function formatDueDate(dueDate: string): string {
  const date = parseISO(dueDate)
  if (isToday(date)) return 'Today'
  if (isTomorrow(date)) return 'Tomorrow'
  return format(date, isThisYear(date) ? 'MMM d' : 'MMM d, yyyy')
}

export const isPastDue = (dueDate: string) => isBefore(parseISO(dueDate), startOfToday())
