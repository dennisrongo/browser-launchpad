import { useEffect, useState } from 'react'
import { format } from 'date-fns'

const MINUTE = 60 * 1000

function getGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good Morning'
  if (hour >= 12 && hour < 18) return 'Good Afternoon'
  return 'Good Evening'
}

export function Greeting() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), MINUTE)
    return () => window.clearInterval(interval)
  }, [])

  return (
    <div className="greeting-row">
      <div>
        <h1 className="greeting-title inline">{getGreeting(now.getHours())}</h1>
        <span className="greeting-date">{format(now, 'EEEE, do MMMM')}</span>
      </div>
    </div>
  )
}
