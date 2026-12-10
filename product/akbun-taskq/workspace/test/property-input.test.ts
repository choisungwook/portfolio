// Property tests: instead of hand-picked examples, fast-check generates inputs and checks what must hold for all of them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { mask, maskDeep } from '../src/mask.ts'
import { parseTaskInput, parseTaskPatch, TASK_TYPES } from '../src/validate.ts'

const alnum = (min: number, max: number) => fc.string({ unit: fc.constantFrom(...'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'), minLength: min, maxLength: max })
const lower = (min: number, max: number) => fc.string({ unit: fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'), minLength: min, maxLength: max })

// Secrets with a recognizable shape. Each must disappear from the output wherever it sits in the text.
const shapedSecret = fc.oneof(
  alnum(16, 16).map((tail) => `AKIA${tail}`),
  lower(20, 40).map((tail) => `sk-ant-${tail}`),
  lower(20, 40).map((tail) => `ghp_${tail}`),
  lower(20, 40).map((tail) => `github_pat_${tail}`),
  lower(20, 40).map((tail) => `npm_${tail}`),
)
// Surrounding text that cannot extend the secret: no word characters next to it.
const filler = fc.string({ unit: fc.constantFrom(' ', '\n', '.', ',', '(', ')', '한', '글'), maxLength: 30 })

test('[critical] a shaped secret never survives mask(), wherever it sits', () => {
  fc.assert(fc.property(filler, shapedSecret, filler, (before, secret, after) => {
    assert.ok(!mask(`${before} ${secret} ${after}`).includes(secret))
  }), { numRuns: 300 })
})

test('[critical] every string under a secret-named key is replaced whole, at any depth', () => {
  const key = fc.constantFrom('password', 'api_key', 'Authorization', 'client_secret', 'token', 'cookie')
  const leafOrTree = fc.letrec((tie) => ({
    node: fc.oneof({ depthSize: 'small' }, fc.string(), fc.array(tie('node'), { maxLength: 3 }), fc.dictionary(fc.string({ maxLength: 5 }), tie('node'), { maxKeys: 3 })),
  })).node
  const strings = (value: unknown): string[] => typeof value === 'string' ? [value]
    : value !== null && typeof value === 'object' ? Object.values(value).flatMap(strings) : []
  fc.assert(fc.property(key, leafOrTree, (name, value) => {
    const masked = maskDeep({ outer: { [name]: value } }) as { outer: Record<string, unknown> }
    assert.ok(strings(masked.outer[name]).every((leaf) => leaf === '[REDACTED]'))
  }), { numRuns: 200 })
})

test('mask() is total: any string returns a string and masking twice changes nothing more', () => {
  fc.assert(fc.property(fc.string({ maxLength: 400 }), (text) => {
    const once = mask(text)
    assert.equal(typeof once, 'string')
    assert.equal(mask(once), once)
  }), { numRuns: 300 })
})

test('[critical] parseTaskInput and parseTaskPatch reject or accept any JSON value without throwing', () => {
  const known = () => true
  fc.assert(fc.property(fc.jsonValue(), (body) => {
    for (const parsed of [parseTaskInput(body, known), parseTaskPatch(body, known)]) {
      assert.ok(parsed.ok || typeof parsed.error === 'string')
    }
  }), { numRuns: 500 })
})

test('an accepted task input is always inside the documented ranges', () => {
  const body = fc.record({
    type: fc.oneof(fc.constantFrom(...TASK_TYPES), fc.string()),
    intent: fc.oneof(fc.string({ minLength: 1 }), fc.jsonValue()),
    status: fc.option(fc.oneof(fc.constantFrom('draft', 'ready', 'running', 'done'), fc.jsonValue()), { nil: undefined }),
    priority: fc.option(fc.oneof(fc.integer(), fc.double(), fc.jsonValue()), { nil: undefined }),
    lock_key: fc.option(fc.oneof(fc.string(), fc.jsonValue()), { nil: undefined }),
    depends_on: fc.option(fc.jsonValue(), { nil: undefined }),
  }, { requiredKeys: [] })
  fc.assert(fc.property(body, (input) => {
    const parsed = parseTaskInput(input, () => true)
    if (!parsed.ok) return
    const { value } = parsed
    assert.ok(TASK_TYPES.includes(value.type))
    assert.ok(value.status === 'draft' || value.status === 'ready')
    assert.ok(Number.isInteger(value.priority) && value.priority >= -100 && value.priority <= 100)
    assert.ok(value.lock_key === null || (typeof value.lock_key === 'string' && value.lock_key.length <= 100))
    assert.ok(Array.isArray(value.depends_on) && value.depends_on.every((id) => typeof id === 'string'))
    assert.ok(value.data.intent.trim().length > 0)
  }), { numRuns: 500 })
})
