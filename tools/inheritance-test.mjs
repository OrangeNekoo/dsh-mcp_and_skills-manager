import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../packages/dsh-mcp-skills-manager/lib/index.js'
import * as scopeGuard from '../packages/dsh-mcp-skills-manager/lib/scope-guard.js'

// Project views must merge user configuration; deletion must not reveal the inherited row again.
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'msm-inherit-'))
process.env.DSH_HOME = home
const a = path.join(home, 'a')
const b = path.join(home, 'b')
const file = path.join(home, 'cordis.patch.yml')
const baseline = `- insert:
    - id: mcp-shared
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: shared
        transport: streamable-http
        url: https://example.test/mcp
`
await fs.writeFile(file, baseline)
let handle
let cleanup
const definitions = new Map()
const toolNames = ['mcp__shared__lookup', 'mcp__shared-other__lookup', 'other_tool']
const listeners = new Set()
function signalToolsChange() { for (const handler of listeners) handler() }
function openScope(preset) {
  const denies = new Set()
  let close
  const row = preset?.plugins.find((entry) => entry.name === '@local/dsh-mcp-skills-manager/scope-guard')
  if (row) scopeGuard.apply({
    tools: {
      definitions: () => toolNames.map((name) => ({ name })),
      restrict(filter) {
        assert(filter.deny.every((name) => toolNames.includes(name)))
        denies.add(filter.deny)
        signalToolsChange()
        return () => { denies.delete(filter.deny); signalToolsChange() }
      },
    },
    on(event, handler) {
      assert.equal(event, 'tools/change')
      listeners.add(handler)
      return () => listeners.delete(handler)
    },
    effect(fn) { close = fn() },
  }, row.config)
  return { visible: () => toolNames.filter((name) => ![...denies].some((deny) => deny.includes(name))), close: () => close?.() }
}
const brokenPresetIds = new Set()
const revisions = new Map()
const liveStatuses = new Map()
let openLeases = 0
let pauseRetire
let rosterUnavailable = false
const registry = {
  generations: new Map(),
  async acquireScope(id) {
    assert(revisions.has(id), 'the state route must read an existing project revision')
    openLeases++
    return { key: revisions.get(id), async [Symbol.asyncDispose]() { openLeases-- } }
  },
  list() {
    if (rosterUnavailable) throw new Error('preset list unavailable')
    return [...definitions.values()].map((definition) => ({
      ...definition,
      broken: brokenPresetIds.has(definition.id) ? 'scope guard could not load' : undefined,
    }))
  },
  register(definition) {
    assert(!definitions.has(definition.id))
    definitions.set(definition.id, definition)
    const key = {}
    revisions.set(definition.id, key)
    registry.generations.set(key, { mount: { presetId: definition.id, tree: {
      resolve(id) {
        const row = definition.plugins.find((plugin) => plugin.id === id)
        if (!row) throw new Error('Entry not mounted')
        const moduleNamespace = { connectionStatusOf: (fiber) => {
          const current = () => liveStatuses.get(fiber.project)?.get(fiber.name)
          return current() && { current }
        } }
        return { options: row, fiber: { project: definition.name, name: row.config.serverName }, moduleNamespace }
      },
    } } })
    return async () => {
      if (pauseRetire) await pauseRetire()
      definitions.delete(definition.id)
      revisions.delete(definition.id)
      registry.generations.delete(key)
    }
  },
}
apply({
  connection: { requestRejection: () => undefined },
  webServer: { register(route) { handle = route.handler; return () => {} } },
  get(key) {
    if (key === 'agentPresets') return registry
    if (key === 'workspaceRegistry') return { list: () => [{ root: a }, { root: b }] }
    if (key === 'tools') return { definitions: () => [{ name: 'mcp__shared__lookup' }] }
  },
  effect(fn) { cleanup = fn() },
})
async function request(endpoint, body) {
  const req = {
    method: body === undefined ? 'GET' : 'POST', headers: {},
    url: '/api/dsh-mcp-skills' + endpoint,
    async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) },
  }
  let status
  let payload
  await handle(req, { writeHead(value) { status = value }, end(value) { payload = JSON.parse(value) } })
  assert.equal(status, 200, JSON.stringify(payload))
  return payload
}
const state = (root) => request('/state?cwd=' + encodeURIComponent(root))
const shared = (snapshot, root) => snapshot.mcp.find((row) => row.name === 'shared'
  && (root ? row.scope === 'project' && row.projectRoot === root : row.scope === 'global'))
try {
  let snapshot = await state(a)
  assert.equal(shared(snapshot, a)?.enabled, true, 'A should inherit without a saved project record')
  assert.equal(shared(snapshot, b)?.enabled, true, 'B should inherit without a saved project record')
  assert.equal(definitions.size, 0, 'inheritance alone should not spawn a duplicate server or preset')
  await request('/project/toggle', { projectRoot: a, name: 'shared', enabled: false })
  snapshot = await state(a)
  assert.equal(shared(snapshot, a)?.status.state, 'disabled')
  assert.equal(shared(snapshot, b)?.status.state, 'connected')
  assert.equal(shared(snapshot)?.status.state, 'connected')
  const aPreset = definitions.get(snapshot.projects.find((p) => p.root === a).presetId)
  assert(aPreset, 'a disable-only project requires a preset')
  const aProject = (result) => result.projects.find((p) => p.root === a)
  assert.equal(aProject(snapshot).presetReady, true)
  brokenPresetIds.add(aPreset.id)
  assert.equal(aProject(await state(a)).presetReady, false, 'a broken guard must not be reported as ready')
  brokenPresetIds.delete(aPreset.id)
  assert(!aPreset.plugins.some((row) => row.config?.serverName === 'shared'), 'do not start a second copy of inherited MCP')
  assert(aPreset.plugins.some((row) => row.config?.servers?.includes('shared')), 'preset must mask inherited tools')
  const aScope = openScope(aPreset)
  const bScope = openScope()
  assert(!aScope.visible().includes('mcp__shared__lookup'))
  assert(aScope.visible().includes('mcp__shared-other__lookup'))
  assert(bScope.visible().includes('mcp__shared__lookup'))
  toolNames.push('mcp__shared__new_tool')
  signalToolsChange()
  await Promise.resolve()
  assert(!aScope.visible().includes('mcp__shared__new_tool'), 'new tools from a late or reconnected MCP are also masked')
  assert(bScope.visible().includes('mcp__shared__new_tool'))
  aScope.close()
  assert(aScope.visible().includes('mcp__shared__lookup'), 'disposing the preset releases only its restriction')
  await request('/project/delete', { projectRoot: b, name: 'shared' })
  snapshot = await state(b)
  assert.equal(shared(snapshot, b), undefined, 'an explicit exclusion must hide the inherited card')
  assert.equal(shared(snapshot, a)?.enabled, false)
  assert.equal(shared(snapshot)?.enabled, true)
  assert.equal(await fs.readFile(file, 'utf8'), baseline, 'project mutations must not edit user YAML')
  await request('/project/toggle', { projectRoot: a, name: 'shared', enabled: true })
  snapshot = await state(a)
  assert.equal(shared(snapshot, a)?.status.state, 'connected')
  assert.equal(definitions.has(aPreset.id), false, 're-enabling the baseline should remove the now-empty preset')
  assert.equal(shared(snapshot, b), undefined)
  const bPreset = definitions.get(snapshot.projects.find((p) => p.root === b).presetId)
  assert(bPreset, 'an exclusion-only project requires a preset')
  const excludedScope = openScope(bPreset)
  assert(!excludedScope.visible().includes('mcp__shared__lookup'))
  excludedScope.close()
  // The details editor submits /project/save instead of /project/toggle. Both
  // should store the same lightweight override and handle concurrent requests.
  await Promise.all([
    request('/project/save', { projectRoot: a, originalName: 'shared', entry: {
      name: 'shared', transport: 'streamable-http', url: 'https://example.test/mcp', enabled: false,
    } }),
    request('/project/save', { projectRoot: b, entry: {
      name: 'local-only', transport: 'streamable-http', url: 'https://example.test/other', enabled: true,
    } }),
  ])
  const store = JSON.parse(await fs.readFile(path.join(home, 'mcp-skills-manager', 'projects.json'), 'utf8'))
  assert.deepEqual(store.projects.find((p) => p.root === a).servers, [{ name: 'shared', inherit: true, enabled: false }])
  assert(store.projects.find((p) => p.root === b).servers.some((server) => server.name === 'local-only'))
  assert.equal(await fs.readFile(file, 'utf8'), baseline)

  // Two project overrides of the same user server must report their own connection.
  for (const projectRoot of [a, b]) {
    await request('/project/save', { projectRoot, entry: {
      name: 'shared', transport: 'streamable-http', url: 'https://example.test/project', enabled: true,
    } })
  }
  liveStatuses.set('a (MCP)', new Map([['shared', { state: 'connected', toolCount: 3 }]]))
  liveStatuses.set('b (MCP)', new Map([['shared', { state: 'connected', toolCount: 0 }]]))
  snapshot = await state(a)
  assert.equal(shared(snapshot, a).status.tools, 3, 'show the live connection tool count, not the hard-coded zero')
  assert.equal(shared(snapshot, a).status.state, 'connected')
  assert.equal(shared(snapshot, b).status.tools, 0, 'a confirmed zero stays zero despite the same-named user server')
  assert.equal(shared(snapshot, b).status.state, 'connected')
  assert.equal(shared(snapshot).status.tools, 1, 'project connections do not change the user server count')
  const localRow = (result) => result.mcp.find((row) => row.name === 'local-only' && row.projectRoot === b)
  assert.equal(localRow(snapshot).status.state, 'unknown', 'preset registration is not proof of connection')
  assert.equal(localRow(snapshot).status.tools, undefined, 'do not invent a count when status is unavailable')

  for (const [stateName, shownState] of [['reconnecting', 'warming'], ['failed', 'failed']]) {
    liveStatuses.get('a (MCP)').set('shared', { state: stateName, lastError: 'connection unavailable' })
    snapshot = await state(a)
    assert.equal(shared(snapshot, a).status.state, shownState)
    assert.equal(shared(snapshot, a).status.error, 'connection unavailable')
    assert.equal(shared(snapshot, a).status.tools, undefined)
  }
  liveStatuses.get('a (MCP)').set('shared', { state: 'connected', toolCount: 5 })
  assert.equal(shared(await state(a), a).status.tools, 5, 'refresh reads the latest connection state')
  const enteredRetire = Promise.withResolvers()
  const allowRetire = Promise.withResolvers()
  pauseRetire = () => { enteredRetire.resolve(); return allowRetire.promise }
  const changed = request('/project/save', { projectRoot: a, originalName: 'shared', entry: {
    name: 'shared', transport: 'streamable-http', url: 'https://example.test/replacement', enabled: true,
  } })
  try {
    await Promise.race([enteredRetire.promise, changed.then(() => { throw new Error('old preset was not retired') })])
    const replacing = shared(await state(a), a)
    assert.equal(replacing.url, 'https://example.test/replacement')
    assert.equal(replacing.status.state, 'unknown', 'a new configuration must not claim the old connection')
    assert.equal(replacing.status.tools, undefined)
  } finally {
    allowRetire.resolve()
    pauseRetire = undefined
    await changed
  }
  rosterUnavailable = true
  const unreadable = shared(await state(a), a).status
  assert.equal(unreadable.state, 'unknown', 'an unavailable roster is not evidence the preset is unregistered')
  assert.equal(unreadable.tools, undefined)
  assert.equal(openLeases, 0, 'status reads must not retain old preset revisions')
  console.log('Project inheritance, scoped restrictions, and live MCP status passed')
} finally {
  await cleanup?.()
  await fs.rm(home, { recursive: true, force: true })
}
