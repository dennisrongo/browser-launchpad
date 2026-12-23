import type { ReactNode } from 'react'

import type { XTweet } from '../../types'

import { decodeEntities } from '../../utils/decodeEntities'

const LINK_OR_MENTION = /(https?:\/\/\S+|(?<!\w)@\w+)/

function formatRelativeTime(createdAt: string): string {
  const date = new Date(createdAt)
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (Number.isNaN(seconds)) return ''
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)}d`
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function ExternalLink({ href, className, title, children }: {
  href: string
  className?: string
  title?: string
  children: ReactNode
}) {
  return (
    <a href={href} className={className} title={title} target="_blank" rel="noopener noreferrer" draggable={false}>
      {children}
    </a>
  )
}

function TweetText({ text, className }: { text: string; className: string }) {
  // Splitting on one capture group puts the matches at the odd positions.
  const parts = decodeEntities(text).split(LINK_OR_MENTION)
  return (
    <p className={`mt-0.5 text-sm [overflow-wrap:anywhere] ${className}`}>
      {parts.map((part, index) =>
        index % 2 === 0 ? (
          part
        ) : (
          <ExternalLink
            key={index}
            href={part.startsWith('@') ? `https://x.com/${part.slice(1)}` : part}
            className="text-accent-ink hover:underline"
          >
            {part}
          </ExternalLink>
        )
      )}
    </p>
  )
}

function TweetByline({ tweet }: { tweet: XTweet }) {
  const profile = `https://x.com/${tweet.authorHandle}`
  const time = formatRelativeTime(tweet.createdAt)
  return (
    <div className="flex min-w-0 items-baseline gap-1.5 text-xs text-ink-faint">
      <ExternalLink href={profile} className="truncate text-sm font-semibold text-ink hover:underline">
        {decodeEntities(tweet.authorName)}
      </ExternalLink>
      <ExternalLink href={profile} className="truncate hover:underline">
        @{tweet.authorHandle}
      </ExternalLink>
      <ExternalLink href={tweet.url} title="Open post" className="tabular ml-auto shrink-0 hover:underline">
        {time || 'Open'}
      </ExternalLink>
    </div>
  )
}

function Avatar({ tweet }: { tweet: XTweet }) {
  return (
    <ExternalLink
      href={`https://x.com/${tweet.authorHandle}`}
      title={`@${tweet.authorHandle}`}
      className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-subtle text-xs font-semibold text-ink-secondary"
    >
      {tweet.authorProfileImage ? (
        <img
          src={tweet.authorProfileImage.replace('_normal', '_bigger')}
          alt=""
          draggable={false}
          className="h-full w-full object-cover"
        />
      ) : (
        tweet.authorHandle[0].toUpperCase()
      )}
    </ExternalLink>
  )
}

export function TweetRow({ tweet }: { tweet: XTweet }) {
  const { quotedTweet, replyTo } = tweet
  return (
    <li className="flex gap-2.5 border-t border-line py-2.5 first:border-t-0 first:pt-0">
      <Avatar tweet={tweet} />
      <div className="min-w-0 flex-1">
        <TweetByline tweet={tweet} />
        {replyTo && (
          <ExternalLink href={replyTo.url} className="block truncate text-2xs text-ink-muted hover:underline">
            Replying to @{replyTo.authorHandle}
          </ExternalLink>
        )}
        <TweetText text={tweet.text} className="line-clamp-3 text-ink-secondary" />
        {quotedTweet && (
          <div className="mt-1.5 rounded-cell border border-line bg-panel px-2.5 py-1.5">
            <TweetByline tweet={quotedTweet} />
            {quotedTweet.text && <TweetText text={quotedTweet.text} className="line-clamp-2 text-ink-secondary" />}
          </div>
        )}
      </div>
    </li>
  )
}
