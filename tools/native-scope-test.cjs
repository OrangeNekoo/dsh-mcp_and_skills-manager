// Run with DSH's installed Electron executable and ELECTRON_RUN_AS_NODE=1.
const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const fs = require('node:fs/promises')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

async function main() {
  const resources = process.argv[2] || process.resourcesPath
  if (!resources) throw new Error('Pass the DSH desktop resources directory')
  const dsh = createRequire(path.join(resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  const load = (name) => import(pathToFileURL(dsh.resolve('@deepseek-ai/' + name)).href)
  const { Context } = await load('cordis')
  const { createScope } = await load('dsh-scope')
  const { ToolsService } = await load('dsh-tools')
  const { Loader } = await load('cordis-plugin-loader')
  const { AgentPresetRegistry } = await load('dsh-agent-preset-registry')
  const pluginManifest = path.resolve(__dirname, '../packages/dsh-mcp-skills-manager/package.json')
  const host = new Context()
  host.baseUrl = pathToFileURL(pluginManifest).href
  host.logger.exporter({ levels: { default: 2 }, export: ({ type, args }) => {
    if (type === 'warn' || type === 'error') console.error(...args)
  } })
  host.provide('systemPrompt', { tools() {}, section() {}, getSectionOrder() { return 0 } })
  host.provide('sessionProjections', { register: () => ({}) })
  host.provide('agents', {})
  await host.plugin(Loader, { baseUrl: pathToFileURL(pluginManifest).href }).await()
  await host.plugin(ToolsService).await()
  await host.plugin(AgentPresetRegistry, { default: 'integration-a' }).await()
  const register = (name, ctx = host) => ctx.tools.register({
    name, description: 'Synthetic integration test only',
    parameters: { type: 'object' },
    output: { schema: { type: 'string' }, render: () => 'test' },
    execute: () => 'test',
  })
  const shared = 'mcp__shared__list'
  const late = 'mcp__shared__late'
  const other = 'mcp__other__list'
  register(shared)
  register(other)
  const presetId = 'integration-a'
  const unregister = await host.agentPresets.register({
    id: presetId,
    plugins: [{ id: 'mask', name: '@local/dsh-mcp-skills-manager/scope-guard', config: { servers: ['shared'] } }],
  })
  const entry = (await host.agentPresets.list()).find((preset) => preset.id === presetId)
  assert(entry, 'the project preset must appear in the roster')
  assert.equal(entry.broken, undefined, `Cordis could not load the scope guard: ${entry.broken}`)
  const lease = await host.agentPresets.acquireScope(presetId)
  const sessionA = {}
  const sessionB = {}
  const aAgent = createScope(host, sessionA, { parent: lease.key })
  const bAgent = createScope(host, sessionB)
  const visible = (key, name) => host.tools.definitions(key).some((tool) => tool.name === name)
  try {
    assert.equal(visible(sessionA, shared), false, 'A masks the inherited tool in its child session')
    assert.equal(visible(sessionA, other), true)
    assert.equal(visible(sessionB, shared), true, 'B still inherits')
    assert.equal(visible(undefined, shared), true, 'user tools unchanged')
    const dropLate = register(late)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(visible(sessionA, late), false, 'late registrations must also be masked')
    assert.equal(visible(sessionB, late), true)
    dropLate()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(visible(sessionA, late), false)
    await unregister()
    assert.equal(visible(sessionA, shared), false, 'an existing session can retain its previous preset generation')
  } finally {
    await Promise.all([aAgent.dispose(), bAgent.dispose(), unregister()])
    await lease[Symbol.asyncDispose]()
  }
  assert.equal(visible(undefined, shared), true, 'retiring the project never removed global tools')
  assert.equal((await host.agentPresets.list()).some((preset) => preset.id === presetId), false)
  console.log('Installed DSH loader and preset registry: scoped inheritance, dynamic changes and retirement passed')
  await checkLiveMcpStatus(host, load)
}

async function checkLiveMcpStatus(host, load) {
  let handshakes = 0
  const fixture = http.createServer(async (req, res) => {
    if (req.method === 'DELETE') { res.writeHead(204).end(); return }
    if (req.method !== 'POST') { res.writeHead(405).end(); return }
    let body = ''
    for await (const chunk of req) body += chunk
    const { id, method } = JSON.parse(body)
    if (id === undefined) { res.writeHead(202).end(); return }
    if (method === 'initialize') handshakes++
    const result = method === 'initialize'
      ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
      : { tools: ['first', 'second'].map((name) => ({ name, inputSchema: { type: 'object' } })) }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }))
  })
  await new Promise((resolve, reject) => fixture.once('error', reject).listen(0, '127.0.0.1', resolve))
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'msm-native-'))
  const previousHome = process.env.DSH_HOME
  const project = { id: 'status', name: 'Status fixture', root: home, servers: [{
    name: 'fixture', transport: 'streamable-http', url: `http://127.0.0.1:${fixture.address().port}/mcp`,
  }] }
  const mcpName = '@deepseek-ai/dsh-mcp-client'
  let dispose, releasePreset
  try {
    // The checkout does not install DSH dependencies; resolve the real MCP
    // namespace from the installed runtime, while still using Cordis to mount it.
    const mcpModule = await load('dsh-mcp-client')
    host.loader.internal = { import(specifier) {
      assert.equal(specifier, mcpName)
      return mcpModule
    } }
    const id = 'mcp-project:' + project.id
    releasePreset = await host.agentPresets.register({ id, plugins: [{
      id: 'mcp-fixture', name: mcpName, config: { ...project.servers[0], serverName: 'fixture', startupTimeoutMs: 3000 },
    }] })
    const preset = await host.agentPresets.resolve(id)
    assert.equal(preset.broken, undefined)
    process.env.DSH_HOME = home
    await fs.mkdir(path.join(home, 'mcp-skills-manager'))
    await fs.writeFile(path.join(home, 'mcp-skills-manager', 'projects.json'), JSON.stringify({ projects: [project] }))
    const { apply } = await import('../packages/dsh-mcp-skills-manager/lib/index.js')
    let handler, ready = false
    // Keep the fixture preset independent of the manager's normal startup
    // provisioning, then give the state route the actual Cordis service proxy.
    await new Promise((resolve) => apply({
      connection: { requestRejection: () => undefined },
      webServer: { register(route) { handler = route.handler; return () => {} } },
      get: (key) => key === 'agentPresets' && ready ? host.agentPresets : undefined,
      logger: { info(_tag, message) { if (message.startsWith('agentPresets unavailable')) resolve() } },
      effect(fn) { dispose = fn() },
    }))
    ready = true
    let code, data
    assert.equal(handshakes, 1, 'the mounted fixture completes its initial handshake')
    for (let i = 0; i < 2; i++) {
      await handler({ method: 'GET', headers: {}, url: '/api/dsh-mcp-skills/state?cwd=' + encodeURIComponent(home) }, {
        writeHead(value) { code = value }, end(value) { data = JSON.parse(value) },
      })
      assert.equal(code, 200)
      const row = data.mcp.find((server) => server.scope === 'project' && server.name === 'fixture')
      assert.equal(row?.status.state, 'connected')
      assert.equal(row?.status.tools, 2, 'use the actual scoped MCP handshake count on the state route')
    }
    assert.equal(handshakes, 1, 'refreshing status does not start another MCP connection')
    console.log('Installed DSH MCP client: /state reports both tools without starting another handshake')
  } finally {
    await dispose?.()
    await releasePreset?.()
    fixture.closeAllConnections()
    await new Promise((resolve) => fixture.close(resolve))
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fs.rm(home, { recursive: true, force: true })
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
