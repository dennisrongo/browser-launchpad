import type { Page } from '../types'

// AI Chat was removed, but pages saved, synced or exported by older versions
// can still contain it. Those widgets are dropped wherever such data comes in.
const RETIRED_WIDGET_TYPE = 'ai-chat'

/** Held the OpenAI key, which nothing uses or can delete any more. */
export const RETIRED_STORAGE_KEY = 'ai_config'

export const isRetiredWidget = (widget: unknown): boolean =>
  (widget as { type?: unknown } | null)?.type === RETIRED_WIDGET_TYPE

export const hasRetiredWidgets = (pages: Page[]): boolean =>
  pages.some(({ widgets }) => widgets?.some(isRetiredWidget))

export const dropRetiredWidgets = (pages: Page[]): Page[] =>
  pages.map((page) => ({ ...page, widgets: (page.widgets ?? []).filter((widget) => !isRetiredWidget(widget)) }))
