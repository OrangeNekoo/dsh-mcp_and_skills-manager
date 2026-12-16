/**
 * DSH 0.3 (rc.2) compatibility integration test.
 *
 * Fakes the new host surfaces without touching the real profile:
 *  - `settings.describe()` / `settings.mutate('mcp-manager', ...)`
 *  - `mcpManager.list()` / `restart()` with the v0.3 status shapes
 *  - `agentPresets.register()` resolving with `broken` diagnostics instead of rejecting
 *  - `tools.getAll(scope)` instead of `tools.definitions()`
 *  - a home `cordis.patch.yml` legacy row coexisting with manager-managed entries
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const sandbox = mkdtempSync(path.join(os.tmpdir(), 'msm-rc2-'))
const dshHome = path.join(sandbox, '.dsh')
const agentsHome = path.join(sandbox, '.agents')
const projectRoot = path.join(sandbox, 'rc2-project')
mkdirSync(dshHome, { recursive: true })
mkdirSync(agentsHome, { recursive: true })
mkdirSync(projectRoot, { recursive: true })
const homePatch = path.join(dshHome, 'cordis.patch.yml')
writeFileSync(homePatch, '# empty home patch\n- insert: []\n', 'utf8')
process.env.DSH_HOME = dshHome
process.env.DSH_AGENTS_HOME = agentsHome

const pluginPath = path.resolve('packages/dsh-mcp-skills-manager/lib/index.js')
const MCP_CLIENT = '@deepseek-ai/dsh-mcp-client'
const PRESET_PREFIX = 'mcp-project:'
const clone = (value) => JSON.parse(JSON.stringify(value))

/* ------------------------------------------------------- fake DSH 0.3 host */

const baseServers = {
  'base-off': {
    transport: 'stdio', command: 'node', args: ['base.js'], env: {}, cwd: '', url: '', headers: {},
    startupTimeoutMs: 30000, enabled: true, toolLoading: 'eager',
  },
  'base-http': {
    transport: 'streamable-http', command: '', args: [], env: {}, cwd: '', url: 'https://base.example/mcp',
    headers: { 'X-Base': '1' }, startupTimeoutMs: 30000, enabled: true, toolLoading: 'eager',
  },
}
let userServers = {
  'managed-stdio': {
    transport: 'stdio', command: 'node', args: ['srv.js', '--flag'],
    env: { API_TOKEN: '${credential:mcp-TOKEN}' }, cwd: '/tmp/work', url: '', headers: {},
    enabled: true, toolCallTimeoutMs: 12000, startupTimeoutMs: 45000,
    reconnect: { enabled: true, maxAttempts: 5, initialDelayMs: 500 }, toolLoading: 'on-demand',
  },
  'managed-oauth': {
    transport: 'streamable-http', command: '', args: [], env: {}, cwd: '', url: 'https://oauth.example/mcp',
    headers: { 'X-API': 'abc' }, enabled: false, startupTimeoutMs: 30000, toolLoading: 'eager',
    oauth: { type: 'authorization-code', issuer: 'https://issuer.example', clientId: 'client-1', scopes: ['mcp'] },
  },
  'empty-draft': {
    transport: 'stdio', command: '', args: [], env: {}, cwd: '', url: '', headers: {},
    enabled: true, startupTimeoutMs: 30000, toolLoading: 'eager',
  },
}
const mutations = []
const retained = []
let revision = 1
const mergedServers = () => ({ ...clone(baseServers), ...clone(userServers) })

const settings = {
  describe() {
    return [{
      ns: 'mcp-manager',
      revision,
      value: { servers: mergedServers() },
      base: { servers: clone(baseServers) },
      user: { servers: clone(userServers) },
    }]
  },
  async mutate(ns, ops) {
    if (ns !== 'mcp-manager') throw new Error('unexpected settings namespace: ' + ns)
    if (!Array.isArray(ops)) throw new Error('settings.mutate expects ops[]')
    mutations.push({ ns, ops: clone(ops), revision })
    for (const op of ops) {
      if (!Array.isArray(op.path) || op.path[0] !== 'servers' || typeof op.path[1] !== 'string') {
        throw new Error('unexpected settings op: ' + JSON.stringify(op))
      }
      const name = op.path[1]
      if (op.op === 'set') {
        userServers[name] = clone(op.value)
        delete retained[name]
      } else if (op.op === 'unset') {
        delete userServers[name]
        if (!(name in baseServers)) retained[name] = true
      } else {
        throw new Error('unexpected settings op: ' + JSON.stringify(op))
      }
    }
    revision += 1
    return { revision }
  },
}

const restarts = []
const manager = {
  list() {
    const merged = mergedServers()
    const views = Object.keys(merged).map((name) => {
      const raw = merged[name]
      let status
      if (name === 'base-off') status = { state: 'failed', reason: 'load', lastError: '模拟初始化失败' }
      else if (raw.enabled === false) status = { state: 'disabled' }
      else if (name === 'empty-draft') status = { state: 'connected', toolCount: 0, connectedAt: 1 }
      else status = { state: 'connected', toolCount: 2, connectedAt: 2 }
      return { name, configured: true, status }
    })
    for (const name of Object.keys(retained)) {
      if (!(name in merged)) views.push({ name, configured: false, status: { state: 'closed' } })
    }
    return views
  },
  async restart(name) {
    restarts.push(name)
    if (!(name in mergedServers())) throw new Error('MCP server not found: ' + name)
  },
}

const definitions = new Map()
const generations = new Map()
const scopeKeys = new Map()
let brokenNext = false
const registry = {
  definitions,
  generations,
  async register(definition) {
    if (definitions.has(definition.id)) throw new Error('Duplicate agent preset: ' + definition.id)
    const key = Symbol('scope:' + definition.id)
    const entries = new Map()
    for (const plugin of definition.plugins || []) {
      if (plugin.name === MCP_CLIENT && plugin.id) {
        entries.set(plugin.id, {
          options: { name: plugin.name, config: clone(plugin.config) },
          fiber: { fake: true },
          moduleNamespace: {},
        })
      }
    }
    const record = {
      config: { id: definition.id, name: definition.name, plugins: clone(definition.plugins || []) },
      ready: Promise.resolve(),
      broken: brokenNext ? 'mcp-brokenSrv row failed to load (simulated rc2 diagnostics)' : undefined,
      generation: {
        key,
        retired: false,
        mount: { presetId: definition.id, tree: { resolve: (id) => entries.get(id) } },
      },
    }
    definitions.set(definition.id, record)
    generations.set(key, record.generation)
    scopeKeys.set(key, definition.id)
    return async () => {
      if (definitions.get(definition.id) === record) definitions.delete(definition.id)
      generations.delete(key)
      scopeKeys.delete(key)
      record.generation.retired = true
    }
  },
  async list() {
    return [...definitions.entries()].map(([id, record]) => ({
      id, name: record.config.name, description: '', broken: record.broken,
    }))
  },
  async acquireScope(id) {
    const record = definitions.get(id)
    if (!record) throw new Error('preset not found: ' + id)
    const key = record.generation.key
    let released = false
    return {
      key,
      async [Symbol.asyncDispose]() {
        if (released) return
        released = true
        if (definitions.get(id) !== record) return
      },
    }
  },
  async collect(generation) {
    generations.delete(generation.key)
  },
}

function visibleTools(scope) {
  const list = [{ name: 'read' }]
  if (scope) {
    const id = scopeKeys.get(scope)
    const record = id ? definitions.get(id) : undefined
    for (const plugin of record?.config.plugins || []) {
      if (plugin.name === MCP_CLIENT && plugin.disabled !== true && plugin.config?.serverName) {
        const server = plugin.config.serverName
        list.push({ name: `mcp__${server}__a` }, { name: `mcp__${server}__b` })
      }
    }
    return list
  }
  list.push(
    { name: 'mcp__managed-stdio__a' }, { name: 'mcp__managed-stdio__b' },
    { name: 'mcp__legacy__tool' },
  )
  return list
}

const tools = {
  getAll(scope) { return visibleTools(scope) },
  // Deliberately no definitions(): 0.3 removed it.
}

const services = {
  settings,
  mcpManager: manager,
  agentPresets: registry,
  tools,
  skills: { async list() { return [] } },
}

let routeHandler = null
const fakeCtx = {
  connection: { requestRejection() { return undefined } },
  webServer: {
    register(route) {
      routeHandler = route.handler
      return () => { routeHandler = null }
    },
  },
  on() { return () => {} },
  get(name) { return services[name] },
  effect(fn) { return fn() },
  logger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
}

/* ----------------------------------------------------------------- runner */

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(code, headers) { this.statusCode = code; this.headers = headers || {} },
    end(chunk) { this.body += chunk === undefined ? '' : String(chunk) },
  }
}

async function call(method, urlPath, body) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  const req = {
    method,
    url: urlPath,
    headers: { host: '127.0.0.1:1234' },
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
  }
  const res = makeRes()
  await routeHandler(req, res)
  const payload = res.body ? JSON.parse(res.body) : null
  return { code: res.statusCode, payload }
}

const state = async () => (await call('GET', '/api/dsh-mcp-skills/state')).payload
const findGlobal = (s, name) => s.mcp.find((item) => item.scope === 'global' && item.name === name)
const findProject = (s, name) => s.mcp.find((item) =>
  item.scope === 'project' && item.name === name
  && typeof item.projectRoot === 'string' && path.resolve(item.projectRoot) === path.resolve(projectRoot))
const globalNames = (s) => s.mcp.filter((item) => item.scope === 'global').map((item) => item.name)
const lastSetOp = () => mutations.at(-1).ops.find((op) => op.op === 'set')

const results = []
function check(label, condition, extra) {
  results.push({ label, ok: Boolean(condition) })
  if (!condition) console.log(`FAIL  ${label}`, extra === undefined ? '' : JSON.stringify(extra))
  else console.log(`ok    ${label}`)
}
function done() {
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

try {
  const mod = await import(pathToFileURL(pluginPath).href)
  mod.apply(fakeCtx, {})
  check('route registered', typeof routeHandler === 'function')

  /* 1. manager config shown and advanced fields preserved */
  let s = await state()
  check('state includes all manager-config servers',
    ['managed-stdio', 'managed-oauth', 'empty-draft', 'base-off', 'base-http'].every((n) => globalNames(s).includes(n)),
    globalNames(s))
  let stdio = findGlobal(s, 'managed-stdio')
  check('managed entry origin/file/editable', stdio?.origin === 'mcp-manager' && stdio?.file === undefined && stdio?.editable !== false, stdio)
  check('managed stdio advanced fields round-trip',
    stdio?.toolLoading === 'on-demand' && stdio?.reconnect?.maxAttempts === 5
      && stdio?.toolCallTimeoutMs === 12000 && stdio?.startupTimeoutMs === 45000
      && stdio?.env?.API_TOKEN === '${credential:mcp-TOKEN}' && stdio?.cwd === '/tmp/work',
    stdio)
  check('managed stdio connected with tool count', stdio?.status?.state === 'connected' && stdio?.status?.tools === 2, stdio?.status)
  let oauth = findGlobal(s, 'managed-oauth')
  check('managed http oauth preserved and disabled status',
    oauth?.oauth?.type === 'authorization-code' && oauth?.oauth?.issuer === 'https://issuer.example'
      && oauth?.enabled === false && oauth?.status?.state === 'disabled',
    oauth)
  const baseOff = findGlobal(s, 'base-off')
  check('failed status reason from mcp 0.3 failed.reason/lastError',
    baseOff?.status?.state === 'failed' && baseOff?.status?.error === '模拟初始化失败'
      && String(baseOff?.status?.reason || '').includes('load'),
    baseOff?.status)
  check('zero-tool connected server still connected', findGlobal(s, 'empty-draft')?.status?.state === 'connected')

  /* 2. create manager entry with new 0.3 fields */
  const create = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    entry: {
      name: 'new-http', transport: 'streamable-http', command: '', args: [], env: {}, cwd: '',
      url: 'https://new.example/mcp', headers: { 'X-New': 'v' }, enabled: true,
      toolLoading: 'on-demand', startupTimeoutMs: 30000,
      reconnect: { enabled: true, maxAttempts: 4 },
      oauth: { type: 'authorization-code', issuer: 'https://new-issuer.example', clientId: 'new-client' },
      // mcp-client-only fields must not leak into the manager schema:
      expandTemplates: true, failOnStartupError: true, maxInstructionBytes: 777, catalogDescriptionMaxLength: 99,
    },
  })
  check('save manager entry succeeds via settings', create.code === 200 && create.payload?.origin === 'mcp-manager'
    && create.payload?.id === 'new-http' && create.payload?.hot === true, create)
  check('settings.mutate called with namespace mcp-manager/set', mutations.at(-1).ns === 'mcp-manager'
    && mutations.at(-1).ops.length === 1 && mutations.at(-1).ops[0].op === 'set'
    && mutations.at(-1).ops[0].path.join('.') === 'servers.new-http')
  let written = lastSetOp().value
  check('written manager entry keeps oauth/reconnect/toolLoading',
    written?.transport === 'streamable-http' && written?.url === 'https://new.example/mcp'
      && written?.oauth?.clientId === 'new-client' && written?.reconnect?.maxAttempts === 4
      && written?.toolLoading === 'on-demand' && written?.enabled === true
      && written?.headers?.['X-New'] === 'v',
    written)
  check('written manager entry strips mcp-client-only fields',
    !('serverName' in written) && !('expandTemplates' in written) && !('failOnStartupError' in written)
      && !('maxInstructionBytes' in written) && !('catalogDescriptionMaxLength' in written),
    written)
  s = await state()
  check('new manager entry appears in state', findGlobal(s, 'new-http')?.origin === 'mcp-manager')

  /* 3. rename manager entry: unset old + set new, preserve advanced fields */
  const rename = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    originalName: 'managed-stdio',
    entry: {
      name: 'managed-renamed', transport: 'stdio', command: 'node', args: ['srv.js', '--renamed'],
      env: { API_TOKEN: '${credential:mcp-TOKEN}' }, cwd: '/tmp/work', enabled: true,
      toolCallTimeoutMs: 12000, startupTimeoutMs: 45000, toolLoading: 'on-demand',
      reconnect: { enabled: true, maxAttempts: 5, initialDelayMs: 500 },
    },
  })
  check('rename manager entry succeeds', rename.code === 200 && rename.payload?.id === 'managed-renamed'
    && rename.payload?.origin === 'mcp-manager', rename)
  const renameOps = mutations.at(-1).ops
  check('rename emits unset(old) then set(new)',
    renameOps.length === 2 && renameOps[0].op === 'unset' && renameOps[0].path.join('.') === 'servers.managed-stdio'
      && renameOps[1].op === 'set' && renameOps[1].path.join('.') === 'servers.managed-renamed', renameOps)
  written = renameOps[1].value
  check('renamed entry keeps reconnect/toolLoading/timeouts',
    written?.reconnect?.maxAttempts === 5 && written?.toolLoading === 'on-demand'
      && written?.toolCallTimeoutMs === 12000 && written?.startupTimeoutMs === 45000
      && written?.args?.[1] === '--renamed', written)
  s = await state()
  check('old manager name gone, new name present', !globalNames(s).includes('managed-stdio') && globalNames(s).includes('managed-renamed'))

  /* 4. partial edit merges advanced fields from existing manager entry */
  const partial = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    originalName: 'managed-renamed',
    entry: {
      name: 'managed-renamed', transport: 'stdio', command: 'node', args: ['srv2.js'],
      env: { API_TOKEN: '${credential:mcp-TOKEN}' }, cwd: '/tmp/work', enabled: true,
    },
  })
  check('partial manager edit succeeds', partial.code === 200)
  written = lastSetOp().value
  check('partial edit preserves unsubmitted advanced fields',
    written?.args?.[0] === 'srv2.js' && written?.reconnect?.maxAttempts === 5
      && written?.toolLoading === 'on-demand' && written?.toolCallTimeoutMs === 12000
      && written?.startupTimeoutMs === 45000, written)

  /* 5. oauth survives a plain http edit */
  const editOauth = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    originalName: 'managed-oauth',
    entry: {
      name: 'managed-oauth', transport: 'streamable-http', url: 'https://oauth2.example/mcp',
      headers: { 'X-API': 'abc' }, enabled: true, startupTimeoutMs: 30000, toolLoading: 'eager',
    },
  })
  check('http edit succeeds', editOauth.code === 200)
  written = lastSetOp().value
  check('oauth preserved when editing without oauth field',
    written?.url === 'https://oauth2.example/mcp' && written?.oauth?.clientId === 'client-1'
      && written?.oauth?.scopes?.[0] === 'mcp' && written?.enabled === true, written)

  /* 6. toggle manager entry */
  const off = await call('POST', '/api/dsh-mcp-skills/mcp/toggle', { name: 'managed-renamed', enabled: false })
  check('toggle manager off', off.code === 200 && off.payload?.origin === 'mcp-manager'
    && lastSetOp().value?.enabled === false && mutations.at(-1).ops.length === 1, off)
  const on = await call('POST', '/api/dsh-mcp-skills/mcp/toggle', { name: 'managed-renamed', enabled: true })
  check('toggle manager on', on.code === 200 && lastSetOp().value?.enabled === true, on)

  /* 7. reconnect manager entry and legacy row coexistence */
  await call('POST', '/api/dsh-mcp-skills/mcp/reconnect', { name: 'managed-renamed', scope: 'global' })
  check('reconnect manager calls mcpManager.restart', restarts.includes('managed-renamed'), restarts)

  writeFileSync(homePatch, [
    '# legacy rows remain supported',
    '- insert:',
    '    - id: mcp-legacy',
    `      name: '${MCP_CLIENT}'`,
    '      config:',
    '        serverName: legacy',
    '        transport: streamable-http',
    '        url: https://legacy.example/mcp',
    '        oauth:',
    '          type: authorization-code',
    '          issuer: https://legacy.example',
    '      disabled: false',
    '',
  ].join('\n'), 'utf8')
  s = await state()
  const legacy = findGlobal(s, 'legacy')
  check('legacy home row still listed', legacy?.origin === 'patch' && legacy?.editable !== false
    && legacy?.status?.state === 'connected' && legacy?.status?.tools === 1, legacy)
  check('manager entries coexist with legacy row', findGlobal(s, 'managed-renamed')?.origin === 'mcp-manager')

  const editLegacy = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    originalName: 'legacy',
    entry: {
      name: 'legacy', transport: 'streamable-http', url: 'https://legacy2.example/mcp',
      headers: {}, enabled: true, startupTimeoutMs: 30000, toolLoading: 'eager',
    },
  })
  check('legacy edit still writes home patch', editLegacy.code === 200 && editLegacy.payload?.origin === 'patch')
  const patchText = readFileSync(homePatch, 'utf8')
  check('legacy nested oauth preserved and url updated in patch file',
    patchText.includes('https://legacy2.example/mcp') && patchText.includes('issuer: https://legacy.example')
      && patchText.includes('type: authorization-code'), patchText)
  const restartCount = restarts.length
  const legacyReconnect = await call('POST', '/api/dsh-mcp-skills/mcp/reconnect', { name: 'legacy', scope: 'global' })
  check('reconnect legacy row does not call mcpManager.restart', legacyReconnect.code === 200 && restarts.length === restartCount)

  const conflictLegacy = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    originalName: 'legacy',
    entry: { name: 'managed-renamed', transport: 'stdio', command: 'node', args: [], enabled: true },
  })
  check('renaming legacy row into manager name is rejected', conflictLegacy.code === 400
    && String(conflictLegacy.payload?.error || '').includes('已存在'), conflictLegacy)
  const conflictManager = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
    entry: { name: 'legacy', transport: 'stdio', command: 'node', args: [], enabled: true },
  })
  check('creating manager entry over legacy name is rejected', conflictManager.code === 400
    && String(conflictManager.payload?.error || '').includes('已存在'), conflictManager)

  /* 8. delete user-created manager entry via unset */
  const removeNew = await call('POST', '/api/dsh-mcp-skills/mcp/delete', { name: 'new-http' })
  check('delete user-added manager entry emits unset',
    removeNew.code === 200 && removeNew.payload?.disabledInstead === undefined
      && mutations.at(-1).ops.length === 1 && mutations.at(-1).ops[0].op === 'unset'
      && mutations.at(-1).ops[0].path.join('.') === 'servers.new-http', removeNew)
  s = await state()
  check('deleted manager entry hidden even while manager retains unconfigured view',
    !globalNames(s).includes('new-http'))

  /* 9. deleting an inherited base entry disables it instead of unsetting */
  const removeBase = await call('POST', '/api/dsh-mcp-skills/mcp/delete', { name: 'base-http' })
  check('delete inherited base entry becomes enabled:false',
    removeBase.code === 200 && removeBase.payload?.disabledInstead === true
      && lastSetOp().path.join('.') === 'servers.base-http' && lastSetOp().value?.enabled === false
      && mutations.at(-1).ops.length === 1, removeBase)
  s = await state()
  check('base entry stays visible as disabled manager entry',
    findGlobal(s, 'base-http')?.origin === 'mcp-manager' && findGlobal(s, 'base-http')?.enabled === false
      && findGlobal(s, 'base-http')?.status?.state === 'disabled', findGlobal(s, 'base-http'))

  /* 10. project inheritance uses full manager baseline (no copy on enable toggle only) */
  const saveInherit = await call('POST', '/api/dsh-mcp-skills/project/save', {
    projectRoot, originalName: 'managed-renamed',
    entry: { name: 'managed-renamed', transport: 'stdio', command: 'node', args: ['srv2.js'], enabled: true },
  })
  check('project save of manager baseline succeeds', saveInherit.code === 200, saveInherit)
  s = await state()
  let proj = findProject(s, 'managed-renamed')
  check('project inherited manager entry uses baseline without override copy',
    proj?.inherited === true && proj?.enabled === true && proj?.editable === false
      && proj?.status?.state === 'connected' && proj?.status?.tools === 2, proj)
  const project = s.projects.find((p) => path.resolve(p.root) === path.resolve(projectRoot))
  check('project registered', Boolean(project))
  const presetId = PRESET_PREFIX + project.id
  check('no preset created for pure unmodified inheritance', definitions.size === 0, [...definitions.keys()])

  /* 11. disabling inherited server in project creates mask plugin and standard preset clone */
  const disableProj = await call('POST', '/api/dsh-mcp-skills/project/toggle', {
    projectRoot, name: 'managed-renamed', enabled: false,
  })
  check('project toggle inherited manager off succeeds', disableProj.code === 200, disableProj)
  s = await state()
  proj = findProject(s, 'managed-renamed')
  check('project inherited entry disabled in project only',
    proj?.inherited === true && proj?.enabled === false && proj?.status?.state === 'disabled', proj)
  const maskedRecord = definitions.get(presetId)
  const maskedPlugins = maskedRecord?.config.plugins || []
  const maskRow = maskedPlugins.find((p) => p.id === 'project-mcp-mask')
  check('mask plugin contains disabled inherited name', maskRow?.config?.servers?.includes('managed-renamed'), maskRow)
  check('cloned standard preset includes 0.3 skill-filesystem with nested !!js expression',
    maskedPlugins.some((p) => p.id === 'skill-filesystem' && p.name === '@deepseek-ai/dsh-skill-filesystem'
      && Array.isArray(p.config?.customSkillDirs) && p.config.customSkillDirs.some((v) => v && typeof v === 'object' && '__jsExpr' in v)),
    maskedPlugins.find((p) => p.id === 'skill-filesystem'))
  check('cloned standard preset has tool-fs without legacy applyPatch flag',
    maskedPlugins.some((p) => p.id === 'tool-fs' && p.name === '@deepseek-ai/dsh-tool-fs' && p.config === undefined)
      && !maskedRecord.config.plugins.some((p) => p.name === '@deepseek-ai/dsh-tool-office'))
  check('standard expression tool rule preserved as __jsExpr object',
    maskedPlugins.find((p) => p.id === 'tool-plugin-manager')?.disabled?.__jsExpr === "!ctx.get('profileContext')")

  /* 12. project-only server gets isolated preset and tool-count status via tools.getAll(scope) */
  const addProj = await call('POST', '/api/dsh-mcp-skills/project/save', {
    projectRoot,
    entry: {
      name: 'projSrv', transport: 'stdio', command: 'node', args: ['proj.js'], env: { KEY: 'v' }, cwd: '',
      enabled: true, toolLoading: 'on-demand', reconnect: { enabled: true, maxAttempts: 3 },
      startupTimeoutMs: 31000, expandTemplates: true,
    },
  })
  check('project-only save succeeds', addProj.code === 200, addProj)
  s = await state()
  const projOnly = findProject(s, 'projSrv')
  check('project-only server visible only in project scope', projOnly?.inherited === false
    && projOnly?.editable === true && !globalNames(s).includes('projSrv'), projOnly)
  check('project-only mcp-client config keeps toolLoading/reconnect/expandTemplates',
    projOnly?.toolLoading === 'on-demand' && projOnly?.reconnect?.maxAttempts === 3
      && projOnly?.expandTemplates === true && projOnly?.startupTimeoutMs === 31000, projOnly)
  check('project-only server connected from scoped tools.getAll fallback',
    projOnly?.status?.state === 'connected' && projOnly?.status?.tools === 2
      && projOnly?.status?.rawState === 'connected' && projOnly?.status?.preset === presetId, projOnly?.status)
  const projPlugin = definitions.get(presetId)?.config.plugins.find((p) => p.id === 'mcp-projSrv')
  check('preset mcp row contains non-managed client fields',
    projPlugin?.name === MCP_CLIENT && projPlugin?.config?.serverName === 'projSrv'
      && projPlugin?.config?.toolLoading === 'on-demand' && projPlugin?.config?.expandTemplates === true
      && projPlugin?.config?.reconnect?.maxAttempts === 3, projPlugin)
  check('global tools listing unchanged by project server',
    !s.mcp.some((item) => item.scope === 'global' && item.name === 'projSrv'))

  /* 13. registry.register resolving with broken diagnostics must surface as failed and retry on next sync */
  brokenNext = true
  const addBroken = await call('POST', '/api/dsh-mcp-skills/project/save', {
    projectRoot,
    entry: { name: 'brokenSrv', transport: 'stdio', command: 'node', args: ['broken.js'], enabled: true },
  })
  check('save succeeds even though preset mount fails', addBroken.code === 200, addBroken)
  s = await state()
  const brokenStatus = findProject(s, 'brokenSrv')?.status
  check('rc2 register-with-broken is surfaced as preset-error on both servers',
    brokenStatus?.state === 'failed' && brokenStatus?.rawState === 'preset-error'
      && String(brokenStatus?.reason || '').includes('simulated rc2 diagnostics'),
    brokenStatus)
  check('broken preset disposal called (definition removed from registry)',
    !definitions.has(presetId) && findProject(s, 'projSrv')?.status?.rawState === 'preset-error',
    findProject(s, 'projSrv')?.status)

  brokenNext = false
  const retry = await call('POST', '/api/dsh-mcp-skills/project/save', {
    projectRoot,
    entry: { name: 'projSrv', transport: 'stdio', command: 'node', args: ['proj.js'], env: { KEY: 'v' }, cwd: '',
      enabled: true, toolLoading: 'on-demand', reconnect: { enabled: true, maxAttempts: 3 },
      startupTimeoutMs: 31000, expandTemplates: true },
  })
  check('retry save succeeds', retry.code === 200, retry)
  s = await state()
  check('failed project preset retried on same signature and recovered',
    definitions.has(presetId) && findProject(s, 'projSrv')?.status?.state === 'connected'
      && findProject(s, 'brokenSrv')?.status?.state === 'connected',
    { registered: definitions.has(presetId), proj: findProject(s, 'projSrv')?.status, broken: findProject(s, 'brokenSrv')?.status })

  /* 14. enabling a globally disabled manager baseline at project level creates an independent copy */
  const ensureGlobalOff = await call('POST', '/api/dsh-mcp-skills/mcp/toggle', { name: 'managed-oauth', enabled: false })
  check('disable managed-oauth globally', ensureGlobalOff.code === 200 && lastSetOp().value?.enabled === false)
  const enableInProject = await call('POST', '/api/dsh-mcp-skills/project/toggle', {
    projectRoot, name: 'managed-oauth', enabled: true,
  })
  check('enable globally-disabled manager server in project succeeds', enableInProject.code === 200, enableInProject)
  s = await state()
  const projectOauth = findProject(s, 'managed-oauth')
  check('project override copy keeps oauth and connects independently',
    projectOauth?.inherited === false && projectOauth?.enabled === true && projectOauth?.editable === true
      && projectOauth?.oauth?.clientId === 'client-1' && projectOauth?.status?.state === 'connected'
      && projectOauth?.status?.tools === 2, projectOauth)
  check('global managed-oauth stays disabled after project override',
    findGlobal(s, 'managed-oauth')?.enabled === false && findGlobal(s, 'managed-oauth')?.status?.state === 'disabled')
  const oauthRow = definitions.get(presetId)?.config.plugins.find((p) => p.id === 'mcp-managed-oauth')
  check('project override row is mcp-client config with preserved oauth',
    oauthRow?.name === MCP_CLIENT && oauthRow?.config?.oauth?.clientId === 'client-1'
      && oauthRow?.config?.serverName === 'managed-oauth' && oauthRow?.config?.enabled === undefined, oauthRow)

  const removeProjectOverride = await call('POST', '/api/dsh-mcp-skills/project/delete', {
    projectRoot, name: 'managed-oauth',
  })
  check('delete project override succeeds', removeProjectOverride.code === 200)
  s = await state()
  check('deleted project override hidden (excluded baseline) and global still disabled',
    !findProject(s, 'managed-oauth') && findGlobal(s, 'managed-oauth')?.enabled === false,
    { project: findProject(s, 'managed-oauth'), global: findGlobal(s, 'managed-oauth') })

  const move = (payload) => call('POST', '/api/dsh-mcp-skills/mcp/move', payload)
  const fromProject = { scopeOriginal: 'project', projectRootOriginal: projectRoot, originalName: 'projSrv', scope: 'global' }
  const clash = await move({ ...fromProject, entry: { name: 'empty-draft' } })
  check('move refuses an occupied destination without touching either entry', clash.code === 400
    && findProject(await state(), 'projSrv')?.command === 'node' && userServers['empty-draft'].command === '')
  const originalMutate = settings.mutate
  settings.mutate = async () => { throw new Error('simulated settings write failure') }
  const noWrite = await move({ ...fromProject, entry: { name: 'move-out' } })
  settings.mutate = originalMutate
  check('failed destination write leaves project source intact', noWrite.code === 400
    && /simulated settings write failure/.test(noWrite.payload?.error) && findProject(await state(), 'projSrv')?.args?.[0] === 'proj.js')
  const out = await move({ ...fromProject, entry: { name: 'move-out' } })
  check('project to global move preserves original settings', out.code === 200 && userServers['move-out']?.reconnect?.maxAttempts === 3
    && !findProject(await state(), 'projSrv'))
  const back = await move({ scopeOriginal: 'global', originalName: 'move-out', scope: 'project', projectRoot, entry: { name: 'move-out' } })
  s = await state()
  check('same-name global to project move materializes a project entry', back.code === 200 && !findGlobal(s, 'move-out')
    && findProject(s, 'move-out')?.inherited === false && findProject(s, 'move-out')?.args?.[0] === 'proj.js')

  const storeFile = path.join(dshHome, 'mcp-skills-manager', 'projects.json')
  const otherRoot = path.join(sandbox, 'other-project')
  mkdirSync(otherRoot)
  const across = await move({ scopeOriginal: 'project', projectRootOriginal: projectRoot,
    originalName: 'move-out', scope: 'project', projectRoot: otherRoot, entry: { name: 'move-in' } })
  const projectsOnDisk = JSON.parse(readFileSync(storeFile, 'utf8')).projects
  const stored = (root, name) => projectsOnDisk.find(p => p.root === root)?.servers.find(row => row.name === name)
  check('project-to-project move persists a renamed target without changing global settings', across.code === 200
    && !stored(projectRoot, 'move-out') && stored(otherRoot, 'move-in')?.reconnect?.maxAttempts === 3 && !findGlobal(await state(), 'move-in'))

  settings.mutate = async () => { throw new Error('simulated source cleanup failure') }
  let cleanupResult
  try {
    cleanupResult = await move({ scopeOriginal: 'global', originalName: 'managed-oauth', scope: 'project', projectRoot,
      entry: { name: 'oauth-copy' } })
  } finally { settings.mutate = originalMutate }
  s = await state()
  check('failed source cleanup reports partial completion and preserves both configurations', cleanupResult.code === 400
    && /目标已写入/.test(cleanupResult.payload?.error) && findGlobal(s, 'managed-oauth')?.oauth?.clientId === 'client-1'
    && findProject(s, 'oauth-copy')?.oauth?.clientId === 'client-1')

  for (const invalid of ['not valid JSON', '{"projects":null}']) {
    writeFileSync(storeFile, invalid)
    const response = await call('POST', '/api/dsh-mcp-skills/project/register', { projectRoot })
    check('invalid project store is not overwritten: ' + invalid, response.code === 400 && readFileSync(storeFile, 'utf8') === invalid)
  }
} catch (error) {
  console.error(error)
  results.push({ label: 'unexpected exception', ok: false })
} finally {
  try { rmSync(sandbox, { recursive: true, force: true }) } catch {}
  done()
}
