declare const __CLOUDPULSE_API_ORIGIN__: string
export const apiOrigin = typeof __CLOUDPULSE_API_ORIGIN__ === 'string' ? __CLOUDPULSE_API_ORIGIN__ : ''

export type Profile = { id: string, name: string, email: string }
export type Session = { accessToken: string, expiresAt: string, user: Profile }
export const expired = 'Your session expired. Sign in again.'

async function call(path: string, options: RequestInit): Promise<unknown> {
  const response = await fetch(apiOrigin + '/api/auth/' + path, {
    ...options, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (response.ok) return response.json()
  if (response.status === 401) throw new Error(path === 'me' ? expired : 'Incorrect email or password.')
  if (response.status === 409) throw new Error('This email is already registered. Try signing in.')
  if (response.status === 429) throw new Error('Too many attempts. Try again in 15 minutes.')
  if (response.status === 400) throw new Error('Check your email and password requirements.')
  throw new Error('CloudPulse is unavailable. Please try again.')
}

function profile(data: unknown): Profile {
  if (data && typeof data === 'object' && 'user' in data && data.user && typeof data.user === 'object') {
    const u = data.user
    if ('id' in u && typeof u.id === 'string' && 'name' in u && typeof u.name === 'string' &&
      'email' in u && typeof u.email === 'string') return { id: u.id, name: u.name, email: u.email }
  }
  throw Error('Invalid account response.')
}

export async function submitAccount(email: string, password: string, name?: string) {
  const result = await call(name === undefined ? 'login' : 'register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, name }),
  })
  const user = profile(result)
  if (name !== undefined) return null
  if (result && typeof result === 'object' && 'accessToken' in result && typeof result.accessToken === 'string'
    && 'expiresAt' in result && typeof result.expiresAt === 'string' && Number.isFinite(Date.parse(result.expiresAt))) {
    return { user, accessToken: result.accessToken, expiresAt: result.expiresAt }
  }
  throw Error('Invalid session response.')
}

export async function getProfile(token: string) {
  const data = await call('me', { headers: { Authorization: 'Bearer ' + token } })
  const monitorIntervalMs = data && typeof data === 'object' && 'monitorIntervalMs' in data
    && typeof data.monitorIntervalMs === 'number' ? data.monitorIntervalMs : null
  return { ...profile(data), monitorIntervalMs }
}

type AccountState = { session: Session | null, notice: string }
type Action = { type: 'login', session: Session } | { type: 'registered' | 'logout' | 'expired' }

export function accountState(_previous: AccountState, action: Action): AccountState {
  switch (action.type) {
    case 'login': return { session: action.session, notice: '' }
    case 'registered': return { session: null, notice: 'Account created. Sign in to continue.' }
    case 'expired': return { session: null, notice: expired }
    case 'logout': return { session: null, notice: '' }
  }
}
