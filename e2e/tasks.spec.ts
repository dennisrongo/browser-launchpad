import type { Locator, Page } from '@playwright/test'

import type { KanbanCard, KanbanWidgetConfig, TodoItem, TodoWidgetConfig } from '../src/types'
import { expect, test } from './fixtures'
import { makePage, makeWidget, notesStorageKey } from './seed'

const TODO_ID = 'todo-1'
const TODO_KEY = `todo-list-todo-widget-${TODO_ID}`
const NOTES_ID = 'notes-1'
const NOTES_KEY = notesStorageKey(NOTES_ID)

const widget = (page: Page, id: string) => page.locator(`[data-widget-id="${id}"]`)

const blob = (data: unknown, updatedAt = '2026-01-15T12:00:00.000Z') => ({ v: 1, updatedAt, data })

const task = (text: string, order: number, rest: Partial<TodoItem> = {}): TodoItem => ({
  id: text,
  text,
  completed: false,
  priority: 'medium',
  tagIds: [],
  archived: false,
  order,
  createdAt: '2026-01-15T12:00:00.000Z',
  updatedAt: '2026-01-15T12:00:00.000Z',
  ...rest,
})

const todoConfig = (items: TodoItem[], rest: Partial<TodoWidgetConfig> = {}): TodoWidgetConfig => ({
  items,
  tags: [],
  sortBy: 'manual',
  filter: 'all',
  ...rest,
})

const seedTodo = (config: TodoWidgetConfig) => ({
  pages: [makePage([makeWidget('todo', config, { id: TODO_ID, title: 'Tasks' })])],
  [TODO_KEY]: blob(config),
})

const seedNote = (content: string, configContent = content) => ({
  pages: [makePage([makeWidget('notes', { content: configContent }, { id: NOTES_ID, title: 'My note' })])],
  [NOTES_KEY]: blob({ content }),
})

const readStorage = (page: Page, key: string) =>
  page.evaluate(async (name) => (await chrome.storage.local.get(name))[name], key)

const storedTasks = async (page: Page): Promise<TodoItem[]> => (await readStorage(page, TODO_KEY)).data.items

const storedBoard = async (page: Page, index = 0): Promise<KanbanWidgetConfig> =>
  (await readStorage(page, 'pages'))[0].widgets[index].config

const inOrder = <T extends { order: number }>(entries: T[]) => [...entries].sort((a, b) => a.order - b.order)

/** The given texts in the order they are shown. */
const shownOrder = async (scope: Locator, texts: string[]) => {
  const shown = await scope.innerText()
  return [...texts].sort((a, b) => shown.indexOf(a) - shown.indexOf(b))
}

const addTask = async (page: Page, text: string) => {
  const input = widget(page, TODO_ID).getByPlaceholder('Add a task')
  await input.fill(text)
  await input.press('Enter')
}

test.describe('to-do', () => {
  test('keeps tasks another tab added when this tab saves', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([task('First', 0)])))
    const page = await openNewTab()
    await expect(widget(page, TODO_ID).getByText('First')).toBeVisible()

    await seedStorage({ [TODO_KEY]: blob(todoConfig([task('First', 0), task('From another tab', 1)])) })
    await addTask(page, 'Third')

    await expect
      .poll(async () => (await storedTasks(page)).map(({ text }) => text))
      .toEqual(['First', 'From another tab', 'Third'])
    await expect(widget(page, TODO_ID).getByText('From another tab')).toBeVisible()
  })

  test('quick changes in a row are all kept', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([])))
    const page = await openNewTab()
    const texts = Array.from({ length: 8 }, (_, index) => `Task ${index}`)
    for (const text of texts) await addTask(page, text)

    await expect.poll(async () => (await storedTasks(page)).map(({ text }) => text)).toEqual(texts)
    expect(await shownOrder(widget(page, TODO_ID), texts)).toEqual(texts)
    await expect(widget(page, TODO_ID).getByText(/^Task \d$/)).toHaveCount(8)
  })

  test('due dates are read in the local time zone', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage(
      seedTodo(
        todoConfig([
          task('Past', 0, { dueDate: '2026-01-14' }),
          task('Now', 1, { dueDate: '2026-01-15' }),
          task('Next', 2, { dueDate: '2026-01-16' }),
          task('Later', 3, { dueDate: '2026-01-20' }),
        ])
      )
    )
    const page = await openNewTab({ time: new Date('2026-01-15T18:00:00Z') })
    const session = await context.newCDPSession(page)
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' })
    await page.reload()

    const due = widget(page, TODO_ID).getByText(/^(Overdue, )?(Today|Tomorrow|Jan \d+)$/)
    await expect(due).toHaveText([/Jan 14/, 'Today', 'Tomorrow', 'Jan 20'])
  })

  test('only a task due before today is overdue', async ({ seedStorage, openNewTab }) => {
    await seedStorage(
      seedTodo(
        todoConfig([
          task('Past', 0, { dueDate: '2026-01-14' }),
          task('Now', 1, { dueDate: '2026-01-15' }),
          task('Finished', 2, { dueDate: '2026-01-14', completed: true }),
        ])
      )
    )
    const page = await openNewTab({ time: new Date('2026-01-15T18:00:00') })
    const rows = widget(page, TODO_ID).getByRole('listitem')

    await expect(rows.filter({ hasText: 'Overdue' })).toHaveCount(1)
    await expect(rows.filter({ hasText: 'Overdue' })).toContainText('Past')
  })

  test('tasks can be dragged in manual order only', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([task('A', 0), task('B', 1), task('C', 2, { priority: 'high' })])))
    const page = await openNewTab()
    const card = widget(page, TODO_ID)
    const rows = card.getByRole('listitem')

    await rows.nth(0).hover()
    const from = await card.getByLabel('Reorder A').boundingBox()
    const to = await rows.nth(2).boundingBox()
    if (!from || !to) throw new Error('rows are not visible')
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + 10, to.y + to.height / 2, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => inOrder(await storedTasks(page)).map(({ text }) => text)).toEqual(['B', 'C', 'A'])

    await card.getByRole('button', { name: 'Sort and tags' }).click()
    await page.getByRole('menuitem', { name: 'By priority' }).click()
    await expect.poll(() => shownOrder(rows.locator('..'), ['A', 'B', 'C'])).toEqual(['C', 'B', 'A'])
    await expect(card.locator('[aria-roledescription="sortable"]')).toHaveCount(0)
  })

  test('a task added under the Completed filter is shown', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([task('Done', 0, { completed: true })], { filter: 'completed' })))
    const page = await openNewTab()
    await addTask(page, 'Brand new')

    await expect(widget(page, TODO_ID).getByText('Brand new')).toBeVisible()
  })

  test('a new task goes last after earlier tasks were deleted', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([task('Third', 2), task('Fourth', 3)])))
    const page = await openNewTab()
    await addTask(page, 'Newest')

    await expect(widget(page, TODO_ID).getByText('Newest')).toBeVisible()
    const texts = ['Third', 'Fourth', 'Newest']
    expect(await shownOrder(widget(page, TODO_ID), texts)).toEqual(texts)
  })

  test('Enter that confirms an IME word does not add the task', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([])))
    const page = await openNewTab()
    const input = widget(page, TODO_ID).getByPlaceholder('Add a task')
    await input.focus()
    const session = await context.newCDPSession(page)
    await session.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 })
    await session.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 229,
    })
    await session.send('Input.insertText', { text: '日本' })

    await expect(input).toHaveValue('日本')
    expect(await storedTasks(page)).toEqual([])
  })

  test('edits every field of a task and refuses a blank title', async ({ seedStorage, openNewTab }) => {
    const tags = [{ id: 'work', name: 'Work', color: '#3b82f6' }]
    await seedStorage(seedTodo(todoConfig([task('Draft', 0)], { tags })))
    const page = await openNewTab({ time: new Date('2026-01-15T12:00:00') })
    const card = widget(page, TODO_ID)

    await card.getByText('Draft').dblclick()
    const dialog = page.getByRole('dialog', { name: 'Edit task' })
    await dialog.getByLabel('Task').fill('  ')
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
    await dialog.getByLabel('Task').fill('Final')
    await dialog.getByRole('button', { name: 'High' }).click()
    await dialog.getByLabel('Due date').fill('2026-01-16')
    await dialog.getByRole('button', { name: 'Work' }).click()
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(dialog).toHaveCount(0)
    await expect(card.getByRole('listitem')).toHaveText(/Final.*High.*Work.*Tomorrow/)
    await expect
      .poll(async () => (await storedTasks(page))[0])
      .toMatchObject({ text: 'Final', priority: 'high', dueDate: '2026-01-16', tagIds: ['work'] })
  })

  test('archives and deletes from the row menu with the keyboard', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedTodo(todoConfig([task('Keep', 0), task('Drop', 1)])))
    const page = await openNewTab()
    const card = widget(page, TODO_ID)

    await card.getByLabel('Options for Keep').press('Enter')
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(card.getByText('Keep')).toHaveCount(0)

    await card.getByLabel('Options for Drop').press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(card.getByText('No tasks yet')).toBeVisible()

    await card.getByRole('button', { name: 'Archived' }).click()
    await expect(card.getByText('Keep')).toBeVisible()
  })

  test('deleting a tag takes it off its tasks', async ({ seedStorage, openNewTab }) => {
    const tags = [
      { id: 'work', name: 'Work', color: '#3b82f6' },
      { id: 'home', name: 'Home', color: '#22c55e' },
    ]
    await seedStorage(seedTodo(todoConfig([task('Tagged', 0, { tagIds: ['work', 'home'] })], { tags })))
    const page = await openNewTab()

    await widget(page, TODO_ID).getByText('Tagged').dblclick()
    await page.getByRole('button', { name: 'Manage tags' }).click()
    await page.getByRole('button', { name: 'Delete tag Work' }).click()
    await page.getByRole('dialog', { name: 'Tags' }).getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Save' }).click()

    await expect.poll(async () => (await storedTasks(page))[0].tagIds).toEqual(['home'])
    await expect(widget(page, TODO_ID).getByText('Work')).toHaveCount(0)
  })

  test('moves a list saved under the old title key', async ({ seedStorage, openNewTab }) => {
    const legacyKey = 'todo-list-todo-widget-Tasks'
    await seedStorage({
      pages: [makePage([makeWidget('todo', todoConfig([]), { id: TODO_ID, title: 'Tasks' })])],
      [legacyKey]: todoConfig([task('From an old version', 0)]),
    })
    const page = await openNewTab()

    await expect(widget(page, TODO_ID).getByText('From an old version')).toBeVisible()
    await expect.poll(() => readStorage(page, legacyKey)).toBeUndefined()
    await addTask(page, 'New')
    await expect.poll(async () => (await storedTasks(page)).length).toBe(2)
  })

  test('fits a narrow card with a very long task', async ({ seedStorage, openNewTab }) => {
    const long = 'averyveryverylongwordwithoutanyspaces'.repeat(6)
    const tags = [{ id: 'long', name: 'A tag name that is much longer than its chip', color: '#3b82f6' }]
    await seedStorage(
      seedTodo(todoConfig([task(long, 0, { tagIds: ['long'], dueDate: '2026-01-20', priority: 'high' })], { tags }))
    )
    const page = await openNewTab()
    await page.setViewportSize({ width: 308, height: 700 })
    const card = widget(page, TODO_ID)
    await expect(card.getByText(long)).toBeVisible()

    expect(await card.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
  })
})

test.describe('notes', () => {
  test('cancel goes back to the stored note', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedNote('The stored note', ''))
    const page = await openNewTab()
    const card = widget(page, NOTES_ID)

    await card.getByTitle('Edit note').click()
    await card.getByPlaceholder('Write your note in Markdown...').fill('changed')
    await card.getByRole('button', { name: 'Cancel' }).click()

    await expect(card.getByText('The stored note')).toBeVisible()
  })

  test('shows a note changed in another tab', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedNote('Old text'))
    const page = await openNewTab()
    await expect(widget(page, NOTES_ID).getByText('Old text')).toBeVisible()

    await seedStorage({ [NOTES_KEY]: blob({ content: 'New text' }) })
    await expect(widget(page, NOTES_ID).getByText('New text')).toBeVisible()
  })

  test('a draft is still there after switching pages', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([makeWidget('notes', { content: '' })]), makePage([], { id: 'page-2', name: 'Work', order: 1 })] })
    const page = await openNewTab()
    await page.getByTitle('Edit note').click()
    await page.getByPlaceholder('Write your note in Markdown...').fill('Half a thought')
    await page.getByRole('button', { name: 'Work', exact: true }).click()
    await expect(page.getByText('No widgets yet')).toBeVisible()
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(page.getByPlaceholder('Write your note in Markdown...')).toHaveValue('Half a thought')
  })

  test('a change from another tab does not replace the draft', async ({ seedStorage, openNewTab }) => {
    await seedStorage(seedNote('Original'))
    const page = await openNewTab()
    const card = widget(page, NOTES_ID)
    const editor = card.getByPlaceholder('Write your note in Markdown...')

    await card.getByTitle('Edit note').click()
    await editor.fill('My draft')
    await seedStorage({ [NOTES_KEY]: blob({ content: 'Theirs' }) })

    await expect(card.getByText('changed in another tab')).toBeVisible()
    await expect(editor).toHaveValue('My draft')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(card.getByText('My draft')).toBeVisible()
    await expect.poll(async () => (await readStorage(page, NOTES_KEY)).data.content).toBe('My draft')
  })
})

test.describe('kanban', () => {
  const columns = [
    { id: 'todo', title: 'To Do', order: 0 },
    { id: 'done', title: 'Done', order: 1 },
  ]
  const card = (title: string, columnId: string, order: number): KanbanCard => ({ id: title, title, columnId, order })
  const board = (config: KanbanWidgetConfig, id = 'board-1') => makeWidget('kanban', config, { id, title: id })
  const titlesIn = async (page: Page, columnId: string) =>
    inOrder((await storedBoard(page)).cards.filter((entry) => entry.columnId === columnId)).map(({ title }) => title)

  test('a card dragged down lands where it is dropped', async ({ seedStorage, openNewTab }) => {
    const cards = ['Alpha', 'Bravo', 'Charlie'].map((title, index) => card(title, 'todo', index))
    await seedStorage({ pages: [makePage([board({ columns, cards })])] })
    const page = await openNewTab()
    const scope = widget(page, 'board-1')

    await scope.getByText('Alpha').dragTo(scope.getByText('Charlie'), { targetPosition: { x: 5, y: 2 } })

    await expect.poll(() => titlesIn(page, 'todo')).toEqual(['Bravo', 'Alpha', 'Charlie'])
  })

  test('a card being edited still counts when another is dropped after it', async ({ seedStorage, openNewTab }) => {
    const cards = [card('Alpha', 'todo', 0), card('Bravo', 'todo', 1), card('Charlie', 'done', 0)]
    await seedStorage({ pages: [makePage([board({ columns, cards })])] })
    const page = await openNewTab()
    const scope = widget(page, 'board-1')

    await scope.getByText('Alpha').dblclick()
    await expect(scope.getByLabel('Card title')).toHaveValue('Alpha')
    await scope.getByText('Charlie').dragTo(scope.getByText('Bravo'), { targetPosition: { x: 5, y: 2 } })

    await expect.poll(() => titlesIn(page, 'todo')).toEqual(['Alpha', 'Charlie', 'Bravo'])
  })

  test('a card can be dragged to another column', async ({ seedStorage, openNewTab }) => {
    const cards = [card('Alpha', 'todo', 0), card('Bravo', 'todo', 1), card('Charlie', 'done', 0)]
    await seedStorage({ pages: [makePage([board({ columns, cards })])] })
    const page = await openNewTab()
    const scope = widget(page, 'board-1')

    await scope.getByText('Alpha').dragTo(scope.getByText('Charlie'), { targetPosition: { x: 5, y: 2 } })

    await expect.poll(() => titlesIn(page, 'done')).toEqual(['Alpha', 'Charlie'])
    expect(await titlesIn(page, 'todo')).toEqual(['Bravo'])
  })

  test('a card dragged over another board leaves no trace there', async ({ seedStorage, openNewTab }) => {
    const cards = [card('Alpha', 'todo', 0)]
    const other = { columns, cards: [card('Zulu', 'todo', 0)] }
    await seedStorage({ pages: [makePage([board({ columns, cards }), board(other, 'board-2')])] })
    const page = await openNewTab()
    const target = widget(page, 'board-2')
    const zulu = target.getByText('Zulu')
    const before = await target.innerHTML()

    await widget(page, 'board-1').getByText('Alpha').dragTo(zulu)

    expect(await target.innerHTML()).toBe(before)
  })

  test('deleting a column with cards asks first', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([board({ columns, cards: [card('Alpha', 'todo', 0)] })])] })
    const page = await openNewTab()
    const scope = widget(page, 'board-1')

    await scope.getByTitle('Delete column').first().click()
    const dialog = page.getByRole('alertdialog', { name: 'Delete To Do?' })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(scope.getByText('Alpha')).toBeVisible()

    await scope.getByTitle('Delete column').first().click()
    await dialog.getByRole('button', { name: 'Delete column' }).click()
    await expect(scope.getByText('Alpha')).toHaveCount(0)
    await expect.poll(() => storedBoard(page)).toEqual({ columns: [columns[1]], cards: [] })
  })

  test('a new card goes last after earlier cards were deleted', async ({ seedStorage, openNewTab }) => {
    const cards = [card('Charlie', 'todo', 2), card('Delta', 'todo', 3)]
    await seedStorage({ pages: [makePage([board({ columns, cards })])] })
    const page = await openNewTab()

    await widget(page, 'board-1').getByRole('button', { name: 'Add card' }).last().scrollIntoViewIfNeeded()
    await widget(page, 'board-1').getByText('Add card').first().click()
    await page.keyboard.type('Echo')
    await page.keyboard.press('Enter')

    await expect(widget(page, 'board-1').getByText('Echo')).toBeVisible()
    const titles = ['Charlie', 'Delta', 'Echo']
    expect(await shownOrder(widget(page, 'board-1'), titles)).toEqual(titles)
  })

  test('edits, moves and deletes a card from its menu', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([board({ columns, cards: [card('Alpha', 'todo', 0)] })])] })
    const page = await openNewTab()
    const scope = widget(page, 'board-1')

    await scope.getByLabel('Options for Alpha').press('Enter')
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await scope.getByLabel('Card title').fill('Beta')
    await scope.getByLabel('Card title').press('Enter')
    await expect(scope.getByText('Beta')).toBeVisible()

    await scope.getByLabel('Options for Beta').press('Enter')
    await page.getByRole('menuitem', { name: 'Move to Done' }).click()
    await expect.poll(() => titlesIn(page, 'done')).toEqual(['Beta'])

    await scope.getByLabel('Options for Beta').press('Enter')
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(scope.getByText('Beta')).toHaveCount(0)
  })

  test('adds the first column to an empty board', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([board({ columns: [], cards: [] })])] })
    const page = await openNewTab()
    const scope = widget(page, 'board-1')

    await scope.getByRole('button', { name: 'Add column' }).click()
    await scope.getByLabel('Column name').fill('Ideas')
    await scope.getByLabel('Column name').press('Enter')

    await expect(scope.getByRole('region', { name: 'Ideas' })).toBeVisible()
  })

  test('many columns scroll inside the card', async ({ seedStorage, openNewTab }) => {
    const many = Array.from({ length: 7 }, (_, order) => ({ id: `c${order}`, title: `Column ${order}`, order }))
    await seedStorage({ pages: [makePage([board({ columns: many, cards: [card('x'.repeat(80), 'c0', 0)] })])] })
    const page = await openNewTab()
    await page.setViewportSize({ width: 308, height: 700 })
    const scope = widget(page, 'board-1')
    await expect(scope.getByText('Column 0')).toBeVisible()

    expect(await scope.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
  })
})
