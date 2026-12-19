import { model, Schema } from 'mongoose'

const schema = new Schema({
  name: { type: String, required: true },
  normalizedEmail: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  serviceCount: { type: Number, default: 0, min: 0, max: 20, validate: Number.isInteger },
}, { timestamps: true, autoIndex: false, autoCreate: false, bufferCommands: false })

export const User = model('User', schema)

export type Profile = { id: string, name: string, email: string }
type Credentials = Profile & { passwordHash: string }
export interface Users {
  insert(input: Omit<Credentials, 'id'>): Promise<Profile>
  credentials(email: string): Promise<Credentials | null>
  profile(id: string): Promise<Profile | null>
}

function present(row: { _id: object, name: string, normalizedEmail: string }): Profile {
  return { id: String(row._id), name: row.name, email: row.normalizedEmail }
}

export const users: Users = {
  async insert({ name, email, passwordHash }) {
    return present(await User.create({ name, normalizedEmail: email, passwordHash }))
  },
  async credentials(email) {
    const row = await User.findOne({ normalizedEmail: email }).select('+passwordHash').lean()
    return row && { ...present(row), passwordHash: row.passwordHash }
  },
  async profile(id) {
    const row = await User.findById(id).lean()
    return row && present(row)
  },
}
