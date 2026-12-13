/** The home is in Virginia. "This month" follows that clock, not the function's UTC date. */
export function monthInNewYork(now: Date): string {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
  }).format(now)
  return formatted.slice(0, 7)
}

export interface Clock {
  now(): Date
}

export function systemClock(): Clock {
  return { now: () => new Date() }
}
