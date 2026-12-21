import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { planCargoPatch, sha256 } from '../src/modules/runtime/cargo-pak'

const path = process.env.SNOWRUNNER_CARGO_PAK
if (!path) throw new Error('Define SNOWRUNNER_CARGO_PAK con una copia original de initial.pak de Steam 1.907887.SNOW_DLC_19.')
const original = await readFile(path)
assert.deepEqual(await planCargoPatch(original), { installed: false })

const { output } = await planCargoPatch(original, true)
assert(output)
assert.deepEqual(await planCargoPatch(output, true), { installed: true }, 'A second preparation must make no change')

const before = unzipSync(original)
const after = unzipSync(output)
assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort(), 'All game and mod entries must remain in the package')
const changed = Object.keys(before).filter(name => sha256(before[name]) !== sha256(after[name])).sort()
assert.deepEqual(changed, ['[ssl_cache]\\initial_profile.sslbundle', '[ssl_cache]\\initial_release.sslbundle'])

const collision = Buffer.from(original)
const end = collision.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
collision.writeUInt32LE(0xffffffff, end + 16)
await assert.rejects(() => planCargoPatch(collision, true), /no coincide/)
console.log(`Cargas: 2 scripts preparados, ${Object.keys(before).length - 2} entradas intactas e instalación repetible.`)
