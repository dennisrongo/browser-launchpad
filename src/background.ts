import type { XTweet } from './types'

import { logger } from './utils/logger'
import { recordVersionInstall, recordVersionUpdate } from './utils/version'
import { getGrantedScopes, getManifestScopes, scopesDiffer } from './utils/authScopes'
import { forceGoogleDriveReauth } from './services/googleDriveSync'

export type XTimelineResponse =
  | { status: 'ok'; tweets: XTweet[] }
  | { status: 'signed-out' }
  | { status: 'error'; error: string }

chrome.runtime.onInstalled.addListener((details) => {
  const currentVersion = chrome.runtime.getManifest().version
  if (details.reason === 'install') {
    void recordVersionInstall(currentVersion)
  } else if (details.reason === 'update') {
    void recordVersionUpdate(currentVersion)
    void checkOAuthScopeChanges()
  }
})

async function checkOAuthScopeChanges(): Promise<void> {
  try {
    const grantedScopes = await getGrantedScopes()
    const manifestScopes = getManifestScopes()

    if (scopesDiffer(grantedScopes, manifestScopes)) {
      logger.info('[Background] OAuth scopes changed since last authorization.', {
        granted: grantedScopes,
        current: manifestScopes,
      })
      await forceGoogleDriveReauth()
    }
  } catch (error) {
    logger.error('[Background] Failed to check OAuth scope changes:', error)
  }
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'FETCH_PAGE_TITLE') {
    fetchPageTitle(request.url)
      .catch((error) => {
        logger.error('[Background] Page title fetch error:', error)
        return null
      })
      .then((title) => sendResponse({ title }))
    return true
  }

  if (request.type === 'FETCH_X_TIMELINE') {
    fetchXTimeline(request.csrfToken, request.timelineType)
      .catch((error): XTimelineResponse => {
        logger.error('[Background] X timeline fetch error:', error)
        const isTimeout = error instanceof DOMException && error.name === 'TimeoutError'
        return { status: 'error', error: isTimeout ? 'X took too long to answer.' : 'X could not be reached.' }
      })
      .then(sendResponse)
    return true
  }
})

// The title as it stands in the HTML, entities included: a worker has no DOM to decode them.
async function fetchPageTitle(url: string): Promise<string | null> {
  const response = await fetch(url, {
    headers: { Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(5000),
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.ok || !/html/i.test(contentType)) {
    await response.body?.cancel()
    return null
  }

  const bytes = await response.arrayBuffer()
  const charsetPattern = /charset=["']?([\w-]+)/i
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048))
  const charset = (contentType.match(charsetPattern) ?? head.match(charsetPattern))?.[1] ?? 'utf-8'
  const title = new TextDecoder(charset).decode(bytes).match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  return title?.replace(/\s+/g, ' ').trim() || null
}

// X GraphQL API query IDs (may need updating if X changes them)
const X_QUERY_IDS = {
  foryou: 'c-CzHF1LboFilMpsx4ZCrQ',    // HomeTimeline (For You)
  following: 'BKB7oi212Fi7kQtCBGE4zA',  // HomeLatestTimeline (Following)
}

const X_FEATURES = {
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  articles_preview_enabled: true,
  view_counts_everywhere_api_enabled: true,
  tweetypie_unmention_optimization_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  rweb_video_timestamps_enabled: true,
  responsive_web_enhance_cards_enabled: false,
}

const X_BEARER_TOKEN = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA'

async function fetchXTimeline(
  csrfToken: string,
  timelineType: 'foryou' | 'following'
): Promise<XTimelineResponse> {
  const endpointName = timelineType === 'foryou' ? 'HomeTimeline' : 'HomeLatestTimeline'

  const response = await fetch(`https://x.com/i/api/graphql/${X_QUERY_IDS[timelineType]}/${endpointName}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Authorization': `Bearer ${X_BEARER_TOKEN}`,
      'Content-Type': 'application/json',
      'x-csrf-token': csrfToken,
      'x-twitter-active-user': 'yes',
      'x-twitter-auth-type': 'OAuth2Session',
      'x-twitter-client-language': 'en',
    },
    body: JSON.stringify({
      variables: {
        count: 20,
        includePromotedContent: true,
        latestControlAvailable: true,
        requestContext: 'launch',
        withCommunity: true,
      },
      features: X_FEATURES,
    }),
    signal: AbortSignal.timeout(15000),
  })

  if (response.status === 401 || response.status === 403) return { status: 'signed-out' }
  if (response.status === 429) return { status: 'error', error: 'X allows no more requests for now. Try again later.' }
  if (!response.ok) return { status: 'error', error: `X returned an error (${response.status}).` }

  const tweets = parseTimelineResponse(await response.json())
  return tweets ? { status: 'ok', tweets } : { status: 'error', error: 'X sent an answer this widget cannot read.' }
}

function extractTweetFromResult(tweetResult: Record<string, unknown> | undefined): XTweet | null {
  if (!tweetResult) return null

  let tweet = tweetResult

  if (tweetResult.__typename === 'TweetUnavailable') return null

  if (tweetResult.__typename === 'TweetWithVisibilityResults') {
    tweet = tweetResult.tweet as Record<string, unknown>
    if (!tweet) return null
  }

  const legacy = tweet.legacy as Record<string, unknown> | undefined
  const core = tweet.core as Record<string, unknown> | undefined
  const userResult = core?.user_results as Record<string, unknown> | undefined
  const user = userResult?.result as Record<string, unknown> | undefined
  const userLegacy = user?.legacy as Record<string, unknown> | undefined

  if (!legacy || !userLegacy) return null

  const restId = tweet.rest_id as string | undefined
  const screenName = userLegacy.screen_name as string | undefined
  if (!restId || !screenName) return null

  const quotedStatusResult = (legacy.quoted_status_result ?? tweet.quoted_status_result) as Record<string, unknown> | undefined
  const quotedStatusLegacy = legacy.quoted_status as Record<string, unknown> | undefined
  
  let quotedTweet: XTweet | undefined
  if (quotedStatusResult?.result) {
    quotedTweet = extractTweetFromResult(quotedStatusResult.result as Record<string, unknown>) ?? undefined
  } else if (quotedStatusLegacy) {
    const quotedUser = quotedStatusLegacy.user as Record<string, unknown> | undefined
    const quotedRestId = quotedStatusLegacy.id_str as string | undefined
    const quotedScreenName = quotedUser?.screen_name as string | undefined
    if (quotedRestId && quotedScreenName) {
      quotedTweet = {
        id: quotedRestId,
        authorName: (quotedUser?.name as string) || quotedScreenName,
        authorHandle: quotedScreenName,
        authorProfileImage: (quotedUser?.profile_image_url_https as string) || undefined,
        text: (quotedStatusLegacy.full_text as string) || '',
        createdAt: (quotedStatusLegacy.created_at as string) || '',
        url: `https://x.com/${quotedScreenName}/status/${quotedRestId}`,
      }
    }
  }

  let replyTo: XTweet | undefined
  const inReplyToStatusIdStr = legacy.in_reply_to_status_id_str as string | undefined
  const inReplyToScreenName = legacy.in_reply_to_screen_name as string | undefined
  if (inReplyToStatusIdStr && inReplyToScreenName) {
    replyTo = {
      id: inReplyToStatusIdStr,
      authorName: inReplyToScreenName,
      authorHandle: inReplyToScreenName,
      text: '',
      createdAt: '',
      url: `https://x.com/${inReplyToScreenName}/status/${inReplyToStatusIdStr}`,
    }
  }

  return {
    id: restId,
    authorName: (userLegacy.name as string) || screenName,
    authorHandle: screenName,
    authorProfileImage: (userLegacy.profile_image_url_https as string) || undefined,
    text: (legacy.full_text as string) || '',
    createdAt: (legacy.created_at as string) || '',
    url: `https://x.com/${screenName}/status/${restId}`,
    quotedTweet,
    replyTo,
  }
}

interface TimelineItem {
  itemContent?: {
    promotedMetadata?: unknown
    tweet_results?: { result?: Record<string, unknown> }
  }
}

interface HomeTimeline {
  instructions?: { entries?: { content?: TimelineItem & { items?: { item?: TimelineItem }[] } }[] }[]
}

interface HomeResponse {
  data?: { home?: { home_timeline_urt?: HomeTimeline; home?: { home_timeline_urt?: HomeTimeline } } }
}

/** The posts of the timeline without ads, or null when the answer holds no timeline. */
function parseTimelineResponse({ data }: HomeResponse): XTweet[] | null {
  const timeline = data?.home?.home?.home_timeline_urt ?? data?.home?.home_timeline_urt
  if (!timeline?.instructions) return null

  return timeline.instructions
    .flatMap(({ entries = [] }) => entries)
    // An entry is one post, or a module that holds the posts of a conversation.
    .flatMap(({ content }) => content?.items?.map(({ item }) => item) ?? [content])
    .filter((item) => !item?.itemContent?.promotedMetadata)
    .map((item) => extractTweetFromResult(item?.itemContent?.tweet_results?.result))
    .filter((tweet): tweet is XTweet => tweet !== null)
}
