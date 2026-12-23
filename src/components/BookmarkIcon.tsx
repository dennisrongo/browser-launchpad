import { useState } from 'react'

import { getBookmarkIconDisplay } from '../utils/favicon'

interface BookmarkIconProps {
  url: string
  title?: string
  icon?: string
  size?: number
}

const TILE_COLORS = ['var(--tile-black)', 'var(--tile-slate)', '#2563eb', '#db2777', '#0369a1', '#dc2626', '#047857', '#7c3aed']

function tileColor(key: string): string {
  let hash = 0
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return TILE_COLORS[hash % TILE_COLORS.length]
}

export function BookmarkIcon({ url, title, icon, size = 28 }: BookmarkIconProps) {
  const display = getBookmarkIconDisplay(url, icon)
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const box = { width: size, height: size }

  if (display.type === 'image' && failedSource !== display.content) {
    return (
      <span className="bm-icon shrink-0" style={box} aria-hidden="true">
        <img
          src={display.content}
          alt=""
          draggable={false}
          className="h-full w-full object-contain p-[2px]"
          onError={() => setFailedSource(display.content)}
        />
      </span>
    )
  }

  if (display.type === 'emoji') {
    return (
      <span className="bm-icon shrink-0 leading-none" style={{ ...box, fontSize: size * 0.7 }} aria-hidden="true">
        {display.content}
      </span>
    )
  }

  const label = (title || url.replace(/^\w+:\/\/(www\.)?/, '')).trim()
  return (
    <span
      className="bm-icon shrink-0"
      style={{ ...box, background: tileColor(label), fontSize: Math.max(10, size * 0.43) }}
      aria-hidden="true"
    >
      {(Array.from(label)[0] ?? '#').toUpperCase()}
    </span>
  )
}
