import type { GoogleTask, GoogleTaskList } from '../types'
import { authorizeGoogle, reconnectGoogle } from './googleAuth'
import { fetchAllItems, googleFetch } from './googleCalendar'

const TASKS_SCOPES = ['https://www.googleapis.com/auth/tasks']

const TASKS_API_BASE = 'https://tasks.googleapis.com/tasks/v1'

export type GoogleTaskChanges = Partial<Pick<GoogleTask, 'title' | 'status' | 'completed'>>

export function initiateGoogleTasksAuth(): Promise<string> {
  return authorizeGoogle(TASKS_SCOPES)
}

export function reconnectGoogleTasks(): Promise<string> {
  return reconnectGoogle(TASKS_SCOPES)
}

const tasksUrl = (taskListId: string) => `${TASKS_API_BASE}/lists/${encodeURIComponent(taskListId)}/tasks`
const taskUrl = (taskListId: string, taskId: string) => `${tasksUrl(taskListId)}/${encodeURIComponent(taskId)}`

const jsonBody = (method: string, body: GoogleTaskChanges): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export function fetchGoogleTaskLists(): Promise<GoogleTaskList[]> {
  return fetchAllItems(TASKS_SCOPES, `${TASKS_API_BASE}/users/@me/lists`, {}, 'Failed to fetch task lists')
}

export function fetchGoogleTasks(taskListId: string, showCompleted: boolean): Promise<GoogleTask[]> {
  return fetchAllItems(
    TASKS_SCOPES,
    tasksUrl(taskListId),
    { showCompleted: String(showCompleted), showDeleted: 'false', showHidden: 'true', maxResults: '100' },
    'Failed to fetch tasks'
  )
}

export async function createGoogleTask(taskListId: string, title: string): Promise<GoogleTask> {
  const response = await googleFetch(
    TASKS_SCOPES,
    tasksUrl(taskListId),
    'Failed to create task',
    jsonBody('POST', { title })
  )
  return response.json()
}

/** PATCH keeps the fields that are not sent; PUT would erase the task's notes and due date. */
export async function updateGoogleTask(taskListId: string, taskId: string, changes: GoogleTaskChanges): Promise<void> {
  await googleFetch(TASKS_SCOPES, taskUrl(taskListId, taskId), 'Failed to update task', jsonBody('PATCH', changes))
}

export async function deleteGoogleTask(taskListId: string, taskId: string): Promise<void> {
  await googleFetch(TASKS_SCOPES, taskUrl(taskListId, taskId), 'Failed to delete task', { method: 'DELETE' })
}
