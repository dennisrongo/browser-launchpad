import { useCallback, useEffect, useRef, useState } from 'react'

import { ChevronLeft, ChevronRight, ChevronsLeft, Pause, Play, RefreshCw } from 'lucide-react'

import type { XTimelineResponse } from '../background'
import type { XTimelineWidgetConfig, XTweet } from '../types'

import { UpdatedAgo } from '../components/UpdatedAgo'
import { WidgetActions, WidgetSubtitle } from '../components/WidgetSlots'
import { invalidateWidgetCache, readWidgetCache, widgetCacheKey, writeWidgetCache } from '../services/widgetCache'
import { logger } from '../utils/logger'
import { TweetRow } from './x-timeline/TweetRow'

interface XTimelineWidgetProps {
  widgetId: string
  config: XTimelineWidgetConfig
}

const LOAD_ERROR = 'The timeline could not be loaded.'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

async function getCsrfToken(): Promise<string | null> {
  const cookies = await chrome.cookies.getAll({ domain: '.x.com' })
  const valueOf = (name: string) => cookies.find((cookie) => cookie.name === name)?.value
  return valueOf('auth_token') ? (valueOf('ct0') ?? null) : null
}

async function requestTimeline(timelineType: XTimelineWidgetConfig['timelineType']): Promise<XTimelineResponse> {
  try {
    const csrfToken = await getCsrfToken()
    if (!csrfToken) return { status: 'signed-out' }
    const response = await chrome.runtime.sendMessage({ type: 'FETCH_X_TIMELINE', csrfToken, timelineType })
    return response ?? { status: 'error', error: LOAD_ERROR }
  } catch (error) {
    logger.error('Failed to request the X timeline:', error)
    return { status: 'error', error: LOAD_ERROR }
  }
}

export function XTimelineWidget({ widgetId, config }: XTimelineWidgetProps) {
  const timelineType = config.timelineType || 'following'
  // A new key starts over, so the two timelines never mix.
  return <Timeline key={timelineType} widgetId={widgetId} config={{ ...config, timelineType }} />
}

function Timeline({ widgetId, config }: Omit<XTimelineWidgetProps, 'title'>) {
  const { timelineType } = config
  const cacheKey = widgetCacheKey('x-timeline', widgetId, timelineType)
  const [cached] = useState(() => readWidgetCache<XTweet[]>(cacheKey))
  const [tweets, setTweets] = useState(cached?.data ?? null)
  const [fetchedAt, setFetchedAt] = useState(cached?.fetchedAt ?? null)
  const [error, setError] = useState<string | null>(null)
  const [isSignedOut, setIsSignedOut] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [selectedPage, setSelectedPage] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [isBeingRead, setIsBeingRead] = useState(false)
  const lastLoadRef = useRef(cached?.fetchedAt ?? 0)

  const pageSize = clamp(config.tweetsPerPage || 3, 1, 10)
  const scrollMs = clamp(config.scrollIntervalSeconds || 5, 3, 30) * 1000
  const refreshMs = clamp(config.refreshMinutes || 5, 1, 60) * 60 * 1000
  const pageCount = Math.ceil((tweets?.length ?? 0) / pageSize)
  const page = Math.min(selectedPage, Math.max(0, pageCount - 1))

  const showSignedOut = useCallback(() => {
    invalidateWidgetCache(widgetId, 'x-timeline')
    setTweets(null)
    setFetchedAt(null)
    setError(null)
    setIsSignedOut(true)
  }, [widgetId])

  const load = useCallback(async () => {
    lastLoadRef.current = Date.now()
    setIsLoading(true)
    const response = await requestTimeline(timelineType)
    setIsLoading(false)

    if (response.status === 'signed-out') {
      showSignedOut()
    } else if (response.status === 'error') {
      setIsSignedOut(false)
      setError(response.error)
    } else {
      setFetchedAt(writeWidgetCache('x-timeline', widgetId, cacheKey, response.tweets))
      setTweets(response.tweets)
      setIsSignedOut(false)
      setError(null)
    }
  }, [cacheKey, showSignedOut, timelineType, widgetId])

  useEffect(() => {
    if (!cached?.fresh) {
      void load()
      return
    }
    getCsrfToken()
      .then((token) => {
        if (!token) showSignedOut()
      })
      .catch((cause) => logger.error('Failed to read the X cookies:', cause))
  }, [cached, load, showSignedOut])

  // A hidden tab does not refresh, it catches up when it is shown again.
  useEffect(() => {
    const refreshWhenDue = () => {
      if (!document.hidden && Date.now() - lastLoadRef.current >= refreshMs) void load()
    }
    const interval = setInterval(refreshWhenDue, 30 * 1000)
    document.addEventListener('visibilitychange', refreshWhenDue)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenDue)
    }
  }, [load, refreshMs])

  // Runs again after each page change, so a page picked by hand gets its full time.
  useEffect(() => {
    if (isPaused || isBeingRead || pageCount <= 1) return
    const interval = setInterval(() => {
      if (!document.hidden) setSelectedPage((page + 1) % pageCount)
    }, scrollMs)
    return () => clearInterval(interval)
  }, [isPaused, isBeingRead, page, pageCount, scrollMs])

  const retryButton = (label: string) => (
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={isLoading}>
      {isLoading ? 'Checking...' : label}
    </button>
  )

  const renderBody = () => {
    if (isSignedOut) {
      return (
        <div className="empty">
          <p className="empty-title">Sign in to X</p>
          <p className="empty-text">
            This widget uses your X session in this browser. Sign in at{' '}
            <a className="link" href="https://x.com" target="_blank" rel="noopener noreferrer">
              x.com
            </a>
            , then check again.
          </p>
          {retryButton('Check again')}
        </div>
      )
    }
    if (!tweets) {
      return error ? (
        <div className="empty" role="alert">
          <p className="empty-title">Could not load the timeline</p>
          <p className="empty-text [overflow-wrap:anywhere]">{error}</p>
          {retryButton('Try again')}
        </div>
      ) : (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading the timeline">
          {Array.from({ length: pageSize }, (_, index) => (
            <div key={index} className="skeleton h-14" />
          ))}
        </div>
      )
    }
    if (tweets.length === 0) {
      return (
        <div className="empty">
          <p className="empty-title">No posts</p>
          <p className="empty-text">This timeline is empty right now.</p>
          {retryButton('Refresh')}
        </div>
      )
    }
    return (
      <>
        {error && (
          <p className="notice notice-error mb-2 [overflow-wrap:anywhere]" role="alert">
            Could not refresh. {error}
          </p>
        )}
        <ul
          className="flex flex-col"
          onMouseEnter={() => setIsBeingRead(true)}
          onMouseLeave={() => setIsBeingRead(false)}
          onFocus={() => setIsBeingRead(true)}
          onBlur={() => setIsBeingRead(false)}
        >
          {tweets.slice(page * pageSize, (page + 1) * pageSize).map((tweet) => (
            <TweetRow key={tweet.id} tweet={tweet} />
          ))}
        </ul>
        <div className="mt-auto flex min-h-[22px] items-center justify-between gap-2 pt-2">
          <span className="meta">
            {pageCount > 1 && `${page + 1} of ${pageCount}`}
            <UpdatedAgo fetchedAt={fetchedAt} className={pageCount > 1 ? 'ml-2' : ''} />
          </span>
          {pageCount > 1 && (
            <div className="cal-nav">
              <button
                type="button"
                title="First page"
                aria-label="First page"
                disabled={page === 0}
                className="disabled:cursor-not-allowed disabled:opacity-45"
                onClick={() => setSelectedPage(0)}
              >
                <ChevronsLeft size={12} />
              </button>
              <button
                type="button"
                title="Previous page"
                aria-label="Previous page"
                onClick={() => setSelectedPage((page + pageCount - 1) % pageCount)}
              >
                <ChevronLeft size={12} />
              </button>
              <button
                type="button"
                title="Next page"
                aria-label="Next page"
                onClick={() => setSelectedPage((page + 1) % pageCount)}
              >
                <ChevronRight size={12} />
              </button>
            </div>
          )}
        </div>
      </>
    )
  }

  const pauseLabel = isPaused ? 'Resume auto-scroll' : 'Pause auto-scroll'

  return (
    <>
      <WidgetSubtitle>{timelineType === 'foryou' ? 'For you' : 'Following'}</WidgetSubtitle>
      <WidgetActions>
        {pageCount > 1 && (
          <button
            type="button"
            className="icon-btn"
            title={pauseLabel}
            aria-label={pauseLabel}
            onClick={() => setIsPaused(!isPaused)}
          >
            {isPaused ? <Play size={14} /> : <Pause size={14} />}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title="Refresh timeline"
          aria-label="Refresh timeline"
          disabled={isLoading}
          onClick={() => void load()}
        >
          <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
        </button>
      </WidgetActions>
      {renderBody()}
    </>
  )
}
