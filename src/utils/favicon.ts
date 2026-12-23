const FAVICON_SERVICE = 'https://www.google.com/s2/favicons'

export type BookmarkIconDisplay =
  | { type: 'emoji' | 'image'; content: string }
  | { type: 'fallback' }

export function getBookmarkIconDisplay(url: string, icon?: string): BookmarkIconDisplay {
  if (icon?.startsWith('data:')) return { type: 'image', content: icon }
  if (icon) return { type: 'emoji', content: icon }

  try {
    const { hostname, protocol } = new URL(url)
    if (!protocol.startsWith('http') || !hostname) return { type: 'fallback' }
    return { type: 'image', content: `${FAVICON_SERVICE}?domain=${hostname}&sz=64` }
  } catch {
    return { type: 'fallback' }
  }
}
