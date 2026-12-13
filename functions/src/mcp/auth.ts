import { createHash, timingSafeEqual } from 'crypto'

const DEFAULT_ORIGINS = [
  'https://humanecareresidentialhomes.com',
  'https://www.humanecareresidentialhomes.com',
  'https://webmint-83535.web.app',
  'https://webmint-83535.firebaseapp.com',
]

/** Same app-id check the other Cloud Functions use. This Firebase project is shared. */
export const CLIENT_RE = /^CGE0MOVxp3Vb[A-Za-z0-9_-]*$/
export const APP_RE = /^Wry9mKq4xPn2[A-Za-z0-9_-]*$/

export interface McpEnv {
  token: string | undefined
  allowWrites: boolean
  allowNotify: boolean
  clientId: string | undefined
  appId: string | undefined
  allowedOrigins: string[]
}

function readVar(source: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = source[name]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

export function readMcpEnv(source: NodeJS.ProcessEnv = process.env): McpEnv {
  const extra = (readVar(source, 'MCP_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  return {
    token: readVar(source, 'MCP_API_TOKEN'),
    allowWrites: readVar(source, 'MCP_ALLOW_WRITES')?.toLowerCase() === 'true',
    allowNotify: readVar(source, 'MCP_ALLOW_NOTIFY')?.toLowerCase() === 'true',
    clientId: readVar(source, 'MCP_CLIENT_ID'),
    appId: readVar(source, 'MCP_APP_ID'),
    allowedOrigins: [...DEFAULT_ORIGINS, ...extra],
  }
}

/**
 * Compares the bearer token to the server secret in constant time.
 * An empty or missing server secret never matches.
 */
export function bearerTokenMatches(authorization: string | undefined, expected: string | undefined): boolean {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? '')
  const provided = match?.[1] ?? ''
  const left = createHash('sha256').update(provided).digest()
  const right = createHash('sha256').update(expected ?? '').digest()
  return Boolean(expected) && provided.length > 0 && timingSafeEqual(left, right)
}

/** Missing Origin is allowed (server-side MCP clients). A present Origin must be on the list. */
export function originAllowed(origin: string | undefined, allowed: string[]): boolean {
  if (!origin) return true
  const value = origin.toLowerCase()
  return allowed.some((item) => item.toLowerCase() === value)
}
