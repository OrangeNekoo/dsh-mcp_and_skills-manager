// A bare Git URL installs the repository root, not a nested workspace package.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const dir = './packages/dsh-mcp-skills-manager/'
const json = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const nested = json(dir + 'package.json')
const pkg = json('package.json')
const requireFromRoot = createRequire(new URL('package.json', root))
for (const key of ['name', 'version', 'engines']) assert.deepEqual(pkg[key], nested[key], key)
assert.deepEqual(pkg.dsh.client, nested.dsh.client)
assert.equal(pkg.dsh.bundle.patch, dir + nested.dsh.bundle.patch.slice(2))
assert.ok(readFileSync(new URL(pkg.dsh.bundle.patch, root), 'utf8').includes(`name: '${pkg.name}'`))
for (const [key, value] of Object.entries(nested.exports)) {
  const expected = key === './package.json' ? './package.json' : dir + value.slice(2)
  assert.equal(pkg.exports[key], expected, key)
  for (const lang of key.includes('*') ? ['en', 'zh'] : ['']) {
    const id = pkg.name + (key === '.' ? '' : key.slice(1).replace('*', lang))
    assert.equal(requireFromRoot.resolve(id), fileURLToPath(new URL(expected.replace('*', lang), root)))
  }
}
assert.ok(statSync(new URL(dir + 'assets/standard.patch.yml', root)).isFile())
assert.equal(typeof (await import(new URL(pkg.exports['.'], root))).apply, 'function')
console.log('Git root bundle: patch, runtime exports and localized resources OK')
