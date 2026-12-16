/**
 * Smoke test for the Host half: build a fake Cordis context, load lib/index.js,
 * capture the route handler registered on ctx.webServer and exercise every
 * endpoint against a throw-away DSH_HOME.
 */
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const pluginPath = path.resolve('packages/dsh-mcp-skills-manager/lib/index.js')

/* ---------------------------------------------------------------- fixtures */

const sandbox = mkdtempSync(path.join(os.tmpdir(), 'msm-'))
const dshHome = path.join(sandbox, '.dsh')
const agentsHome = path.join(sandbox, '.agents')
mkdirSync(dshHome, { recursive: true })
mkdirSync(agentsHome, { recursive: true })

const projectRoot = path.join(sandbox, 'demo-project')
mkdirSync(path.join(projectRoot, '.git'), { recursive: true })
mkdirSync(path.join(projectRoot, '.dsh', 'skills', 'demo-skill'), { recursive: true })
writeFileSync(
  path.join(projectRoot, '.dsh', 'skills', 'demo-skill', 'SKILL.md'),
  '---\nname: demo-skill\ndescription: A demo skill.\n---\n\n# Demo\n',
)
mkdirSync(path.join(agentsHome, 'skills', 'global-skill'), { recursive: true })
writeFileSync(
  path.join(agentsHome, 'skills', 'global-skill', 'SKILL.md'),
  '---\nname: global-skill\ndescription: A global skill.\n---\n\n# Global\n',
)

writeFileSync(
  path.join(dshHome, 'cordis.patch.yml'),
  [
    '# MCP servers shared across DSH profiles.',
    '- insert:',
    '    - id: mcp-deepwiki',
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    '        serverName: deepwiki',
    '        transport: streamable-http',
    '        url: https://mcp.deepwiki.com/mcp',
    '      disabled: false',
    '    - id: mcp-chart',
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    '        serverName: mcp-chart',
    '        transport: stdio',
    '        command: npx',
    '        args:',
    '          - -y',
    '          - "@antv/mcp-server-chart"',
    '        env:',
    '          FOO: bar',
    '',
  ].join('\n'),
  'utf8',
)

process.env.DSH_HOME = dshHome
process.env.DSH_AGENTS_HOME = agentsHome

/* ------------------------------------------------------------ fake context */

let routeHandler = null
const disposers = []

const remoteOrigin = 'https://dsh.example.test'
const fakeCtx = {
  connection: {
    requestRejection({ headers }) {
      if (headers.origin && headers.origin !== remoteOrigin) return 403
      if (headers.cookie !== 'test-dsh-session=trusted') return 401
      return undefined
    },
  },
  webServer: {
    register(route) {
      routeHandler = route.handler
      return () => {
        routeHandler = null
      }
    },
  },
  on() {
    return () => {}
  },
  get() {
    return undefined
  },
  effect(fn) {
    const dispose = fn()
    if (typeof dispose === 'function') disposers.push(dispose)
    return dispose
  },
  logger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
  skills: {
    async list() {
      return [
        {
          name: 'demo-skill',
          description: 'A demo skill.',
          source: 'project-dsh',
          provider: 'local',
          path: path.join(projectRoot, '.dsh', 'skills', 'demo-skill', 'SKILL.md'),
          invocation: { modelInvocable: true, userInvocable: true },
        },
        {
          name: 'global-skill',
          description: 'A global skill.',
          source: 'user-agents',
          provider: 'local',
          path: path.join(agentsHome, 'skills', 'global-skill', 'SKILL.md'),
          invocation: { modelInvocable: true, userInvocable: true },
        },
      ]
    },
  },
}

/* ------------------------------------------------------------------- runner */

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(code, headers) {
      this.statusCode = code
      this.headers = headers || {}
    },
    end(chunk) {
      this.body += chunk === undefined ? '' : String(chunk)
    },
  }
}

const sessionCookie = 'test-dsh-session=trusted'
async function call(method, urlPath, body, headers = { host: '127.0.0.1:1234', cookie: sessionCookie }) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  const req = {
    method,
    url: urlPath,
    headers,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
  const res = makeRes()
  await routeHandler(req, res)
  const parsed = res.body ? JSON.parse(res.body) : null
  return { code: res.statusCode, payload: parsed }
}

const results = []
function check(label, condition, extra) {
  results.push({ label, ok: Boolean(condition), extra })
  if (!condition) console.log(`FAIL  ${label}`, extra === undefined ? '' : JSON.stringify(extra))
  else console.log(`ok    ${label}`)
}

const mod = await import(pathToFileURL(pluginPath).href)
check('exports apply()', typeof mod.apply === 'function')

mod.apply(fakeCtx, {})
check('route registered', typeof routeHandler === 'function')

const statePath = `/api/dsh-mcp-skills/state?cwd=${encodeURIComponent(projectRoot)}`
const noSession = await call('GET', statePath, undefined, { host: '127.0.0.1:1234' })
check('unauthenticated state is rejected', noSession.code === 401)
const foreign = await call('POST', '/api/dsh-mcp-skills/mcp/toggle', { name: 'deepwiki', enabled: false }, {
  host: 'dsh.example.test', origin: 'https://other.example.test', cookie: sessionCookie,
})
check('untrusted origin cannot write settings', foreign.code === 403)
const remote = await call('GET', statePath, undefined, { host: 'dsh.example.test', origin: remoteOrigin, cookie: sessionCookie })
check('authenticated self-hosted Web origin is accepted', remote.code === 200)
const state = await call('GET', statePath)
check('GET /state 200', state.code === 200, state)
check('state.ok', state.payload?.ok === true)
check('skills grouped', (state.payload?.skills || []).length === 2, state.payload?.skills)
check(
  'skill scope project',
  state.payload?.skills?.find((s) => s.name === 'demo-skill')?.scope === 'project',
  state.payload?.skills,
)
check(
  'skill scope global',
  state.payload?.skills?.find((s) => s.name === 'global-skill')?.scope === 'global',
  state.payload?.skills,
)
check('global MCP rows', state.payload?.mcp?.filter((m) => m.scope === 'global').length === 2)
check('project inherits both global MCP rows', state.payload?.mcp?.filter((m) => m.projectRoot === projectRoot && m.inherited).length === 2)

/* ---- create a global MCP ---- */
const created = await call('POST', '/api/dsh-mcp-skills/mcp/save', {
  entry: {
    name: 'my-new-server',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost/db'],
    env: { API_KEY: 'abc' },
    cwd: '',
    enabled: true,
  },
})
check('create global 200', created.code === 200 && created.payload?.ok === true, created)
let patch = readFileSync(path.join(dshHome, 'cordis.patch.yml'), 'utf8')
check('patch has new row', patch.includes('id: mcp-my-new-server'), patch)
check('patch keeps comment', patch.includes('# MCP servers shared across DSH profiles.'))
check('patch keeps old row', patch.includes('id: mcp-deepwiki'))
check('patch quotes nested value', patch.includes("'@modelcontextprotocol/server-postgres'"), patch)
check('patch has env', patch.includes('API_KEY: abc'), patch)

/* ---- toggle it off ---- */
await call('POST', '/api/dsh-mcp-skills/mcp/toggle', { name: 'my-new-server', enabled: false })
patch = readFileSync(path.join(dshHome, 'cordis.patch.yml'), 'utf8')
check('toggle writes disabled: true', /id: mcp-my-new-server[\s\S]*?disabled: true/.test(patch), patch)

/* ---- rename by editing name ---- */
await call('POST', '/api/dsh-mcp-skills/mcp/save', {
  originalName: 'my-new-server',
  entry: { name: 'renamed-server', transport: 'stdio', command: 'npx', args: [], env: {}, enabled: true },
})
patch = readFileSync(path.join(dshHome, 'cordis.patch.yml'), 'utf8')
check('rename removed old row', !patch.includes('id: mcp-my-new-server'), patch)
check('rename added new row', patch.includes('id: mcp-renamed-server'), patch)

/* ---- delete ---- */
await call('POST', '/api/dsh-mcp-skills/mcp/delete', { name: 'renamed-server' })
patch = readFileSync(path.join(dshHome, 'cordis.patch.yml'), 'utf8')
check('delete removed row', !patch.includes('renamed-server'), patch)
check('delete kept originals', patch.includes('mcp-deepwiki') && patch.includes('mcp-chart'), patch)

/* ---- project scope ---- */
const proj = await call('POST', '/api/dsh-mcp-skills/project/save', {
  projectRoot,
  entry: { name: 'proj-server', transport: 'streamable-http', url: 'https://example.test/mcp', enabled: true },
})
check('project save 200', proj.code === 200 && proj.payload?.ok === true, proj)
const store = JSON.parse(readFileSync(path.join(dshHome, 'mcp-skills-manager', 'projects.json'), 'utf8'))
check('store written', store.projects?.[0]?.servers?.[0]?.name === 'proj-server', store)

const after = await call('GET', `/api/dsh-mcp-skills/state?cwd=${encodeURIComponent(projectRoot)}`)
const projectRow = (after.payload?.mcp || []).find((m) => m.name === 'proj-server')
check('project row visible', projectRow?.scope === 'project', after.payload?.mcp)
check('project row uses tri-state', projectRow?.status?.state === 'failed', projectRow?.status)
check('project row keeps raw state', projectRow?.status?.rawState === 'no-registry', projectRow?.status)

await call('POST', '/api/dsh-mcp-skills/project/toggle', { projectRoot, name: 'proj-server', enabled: false })
const store2 = JSON.parse(readFileSync(path.join(dshHome, 'mcp-skills-manager', 'projects.json'), 'utf8'))
check('project toggle persisted', store2.projects[0].servers[0].enabled === false, store2)

/* ---- skills ---- */
const flatSkill = path.join(agentsHome, 'skills', 'windows.md')
writeFileSync(flatSkill, '---\r\nname: windows\r\n---\r\nfirst\r\nsecond\r\n')
const detail = await call('GET', '/api/dsh-mcp-skills/skills/detail?path=' + encodeURIComponent(flatSkill))
check('Windows skill body does not gain blank lines', detail.code === 200 && detail.payload?.body === 'first\nsecond\n')
const sameCopy = await call('POST', '/api/dsh-mcp-skills/skills/duplicate', { path: flatSkill, name: 'windows' })
check('duplicate with original name reports a conflict', sameCopy.code === 400)
const ren = await call('POST', '/api/dsh-mcp-skills/skills/rename', {
  cwd: projectRoot,
  path: path.join(projectRoot, '.dsh', 'skills', 'demo-skill', 'SKILL.md'),
  name: 'renamed-demo',
})
check('skill rename 200', ren.code === 200 && ren.payload?.ok === true, ren)
check('skill dir renamed', existsSync(path.join(projectRoot, '.dsh', 'skills', 'renamed-demo', 'SKILL.md')))
check(
  'skill frontmatter renamed',
  readFileSync(path.join(projectRoot, '.dsh', 'skills', 'renamed-demo', 'SKILL.md'), 'utf8').includes(
    'name: renamed-demo',
  ),
)

const dup = await call('POST', '/api/dsh-mcp-skills/skills/duplicate', {
  cwd: projectRoot,
  path: path.join(projectRoot, '.dsh', 'skills', 'renamed-demo', 'SKILL.md'),
  name: 'demo-copy',
})
check('skill duplicate 200', dup.code === 200 && dup.payload?.ok === true, dup)
check('duplicate exists', existsSync(path.join(projectRoot, '.dsh', 'skills', 'demo-copy', 'SKILL.md')))

const bad = await call('POST', '/api/dsh-mcp-skills/skills/delete', {
  cwd: projectRoot,
  path: path.join(sandbox, 'outside.md'),
})
check('delete outside root rejected', bad.code === 400, bad)

const del = await call('POST', '/api/dsh-mcp-skills/skills/delete', {
  cwd: projectRoot,
  path: path.join(projectRoot, '.dsh', 'skills', 'demo-copy', 'SKILL.md'),
})
check('skill delete 200', del.code === 200, del)
check('skill gone', !existsSync(path.join(projectRoot, '.dsh', 'skills', 'demo-copy')))

/* ---- origin guard + 404 ---- */
const res403 = await (async () => {
  const res = makeRes()
  await routeHandler(
    {
      method: 'GET',
      url: '/api/dsh-mcp-skills/state',
      headers: { origin: 'https://evil.example' },
      async *[Symbol.asyncIterator]() {},
    },
    res,
  )
  return res.statusCode
})()
check('foreign origin 403', res403 === 403, res403)

const missing = await call('GET', '/api/dsh-mcp-skills/nope')
check('unknown route 404', missing.code === 404, missing)

/* ------------------------------------------------------------------ report */

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) {
  console.log('sandbox kept at', sandbox)
  process.exitCode = 1
} else {
  rmSync(sandbox, { recursive: true, force: true })
}
