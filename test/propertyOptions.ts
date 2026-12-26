// Property tests keep a fixed seed so every run replays the same inputs. The nightly workflow sets
// PROPERTY_SEED to a random seed and PROPERTY_RUNS_MULTIPLIER to search harder. Unset, both leave
// the fixed seeds and run counts unchanged.

type Env = Readonly<Record<string, string | undefined>>

const INTEGER = /^-?\d+$/
const INT32_MIN = -0x80000000
const INT32_MAX = 0x7fffffff

function readInteger(env: Env, name: string, min: number, max: number): number | undefined {
  const raw = env[name]
  if (raw === undefined || raw === '') return undefined
  const value = INTEGER.test(raw) ? Number(raw) : NaN
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}, got "${raw}"`)
  }
  return value
}

export function propertySeed(fixedSeed: number, env: Env = process.env): number {
  return readInteger(env, 'PROPERTY_SEED', INT32_MIN, INT32_MAX) ?? fixedSeed
}

// maxMultiplier keeps a slow property test finishing when the nightly multiplier is large
export function propertyRuns(
  baseRuns: number,
  env: Env = process.env,
  maxMultiplier = Number.MAX_SAFE_INTEGER,
): number {
  const multiplier = readInteger(env, 'PROPERTY_RUNS_MULTIPLIER', 1, Number.MAX_SAFE_INTEGER)
  return baseRuns * Math.min(multiplier ?? 1, maxMultiplier)
}
