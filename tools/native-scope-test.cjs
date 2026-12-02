// Run with DSH's installed Electron executable and ELECTRON_RUN_AS_NODE=1.
const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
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
  host.provide('systemPrompt', { tools() {} })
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
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
