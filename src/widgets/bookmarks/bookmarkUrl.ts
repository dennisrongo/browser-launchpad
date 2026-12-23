import { decodeEntities } from '../../utils/decodeEntities'
import { logger } from '../../utils/logger'

const HAS_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i
const LOCAL_HOST = /^(localhost|\d+(\.\d+){3})(?=[:/]|$)/i
const OTHER_SCHEME = /^(mailto|tel|javascript|data|about|blob|view-source):/i

/** The address with a protocol when one is missing, or null when it is not a web page. */
export function toHttpUrl(input: string): string | null {
  const text = input.trim()
  if (OTHER_SCHEME.test(text)) return null
  const url = HAS_SCHEME.test(text) ? text : `${LOCAL_HOST.test(text) ? 'http' : 'https'}://${text}`
  try {
    const { protocol, hostname } = new URL(url)
    // Chrome escapes spaces in a host name instead of rejecting them.
    return /^https?:$/.test(protocol) && !hostname.includes('%') ? url : null
  } catch {
    return null
  }
}

export function getSiteName(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '')
}

export async function fetchPageTitle(url: string): Promise<string | null> {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'FETCH_PAGE_TITLE', url })
    return response?.title ? decodeEntities(response.title) : null
  } catch (error) {
    logger.error('Failed to fetch the page title:', error)
    return null
  }
}
