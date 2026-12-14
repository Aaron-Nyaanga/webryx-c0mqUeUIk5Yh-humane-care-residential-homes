/** The home is in Virginia. "This month" follows that clock, not the function's UTC date. */
export function monthInNewYork(now: Date): string {
  return dateInNewYork(now).slice(0, 7)
}

/** "2026-12-17" on that same clock. */
export function dateInNewYork(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)
}

export interface Clock {
  now(): Date
}

export function systemClock(): Clock {
  return { now: () => new Date() }
}
