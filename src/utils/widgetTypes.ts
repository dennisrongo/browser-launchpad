import {
  Bookmark,
  Calendar,
  CheckSquare,
  Clock,
  CloudSun,
  Columns3,
  FileText,
  ListTodo,
  MessageSquare,
  Timer,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import type { WidgetType } from '../types'

export interface WidgetTypeInfo {
  type: WidgetType
  name: string
  description: string
  icon: LucideIcon
}

export const widgetTypes: WidgetTypeInfo[] = [
  { type: 'bookmark', name: 'Bookmarks', description: 'Links you open every day', icon: Bookmark },
  { type: 'todo', name: 'To-do', description: 'Tasks with priorities and due dates', icon: CheckSquare },
  { type: 'calendar', name: 'Calendar', description: 'Month and week, with Google Calendar', icon: Calendar },
  { type: 'google-tasks', name: 'Google Tasks', description: 'Your Google task lists', icon: ListTodo },
  { type: 'clock', name: 'Clock', description: 'Any time zone, three faces', icon: Clock },
  { type: 'weather', name: 'Weather', description: 'Current conditions and forecast', icon: CloudSun },
  { type: 'pomodoro', name: 'Pomodoro', description: 'Focus timer with session history', icon: Timer },
  { type: 'notes', name: 'Notes', description: 'Markdown notes', icon: FileText },
  { type: 'kanban', name: 'Kanban', description: 'Cards that move across columns', icon: Columns3 },
  { type: 'x-timeline', name: 'X Timeline', description: 'Your X feed, one page at a time', icon: MessageSquare },
]
