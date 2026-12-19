import { randomBytes } from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import type { Users } from './users.ts'

const cost = 12
const issuer = 'cloudpulse-api'
const audience = 'cloudpulse-web'
const lifetimeSeconds = 900

export const loginInput = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(12).max(72).refine(value =>
    !/\p{Surrogate}/u.test(value) && Buffer.byteLength(value) <= 72),
})
export const registerInput = loginInput.extend({ name: z.string().trim().min(1).max(80) })

export function authService(users: Users, secret: string) {
  const fallback = bcrypt.hash(randomBytes(32), cost)
  return {
    async register({ name, email, password }: z.infer<typeof registerInput>) {
      const passwordHash = await bcrypt.hash(password, cost)
      return users.insert({ name, email, passwordHash })
    },
    async login({ email, password }: z.infer<typeof loginInput>) {
      const account = await users.credentials(email)
      const matches = await bcrypt.compare(password, account?.passwordHash ?? await fallback)
      if (!matches || !account) return null
      const { id, name } = account
      const exp = Math.floor(Date.now() / 1000) + lifetimeSeconds
      const accessToken = jwt.sign({ exp }, secret, {
        algorithm: 'HS256', issuer, audience, subject: id,
      })
      return { accessToken, expiresAt: new Date(exp * 1000).toISOString(), user: { id, name, email } }
    },
    verify(token: string) {
      try {
        const claims = jwt.verify(token, secret, {
          algorithms: ['HS256'], issuer, audience, maxAge: lifetimeSeconds,
        })
        if (typeof claims !== 'string' && typeof claims.exp === 'number' &&
          claims.sub && /^[a-f0-9]{24}$/.test(claims.sub)) return claims.sub
      } catch { /* All token failures share a single public response. */ }
      return null
    },
    profile: (id: string) => users.profile(id),
  }
}

export type Auth = ReturnType<typeof authService>
