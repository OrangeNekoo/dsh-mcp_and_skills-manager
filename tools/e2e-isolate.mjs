import fs from 'node:fs'

const BASE = 'http://127.0.0.1:51565/api/dsh-mcp-skills'
const PROJECT_A = 'C:/Users/ctx13/Documents/GitHub/dsh-mcp_and_skills-manager'
const PROJECT_B = 'C:/Users/ctx13/Downloads/image create'

async function call(path, body) {
  const response = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  try {
    return { status: response.status, data: JSON.parse(text) }
  } catch {
    return { status: response.status, data: text }
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function server(name) {
  return {
    name,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-everything'],
    env: {},
    cwd: '',
    url: '',
    headers: {},
    enabled: true,
  }
}

console.log('=== 建立两个项目各自的 MCP ===')
console.log('A:', (await call('/project/save', { scope: 'project', projectRoot: PROJECT_A, entry: server('probe-a') })).status)
console.log('B:', (await call('/project/save', { scope: 'project', projectRoot: PROJECT_B, entry: server('probe-b') })).status)
await wait(3000)

const state = await call('/state', null)
const rows = (state.data.mcp || []).filter((m) => m.scope === 'project')
console.log('\n=== 项目级条目 ===')
for (const row of rows) {
  console.log(
    row.projectName.padEnd(30),
    row.name.padEnd(12),
    row.status.state.padEnd(10),
    row.status.preset || '',
  )
}

console.log('\n=== 关键断言 ===')
const presets = new Set(rows.map((r) => r.status.preset).filter(Boolean))
console.log('每个项目独立 preset:', presets.size === 2 ? 'PASS' : 'FAIL', [...presets])
const a = rows.find((r) => r.name === 'probe-a')
const b = rows.find((r) => r.name === 'probe-b')
console.log('A 只属于 A 项目:', a && a.projectName === 'dsh-mcp_and_skills-manager' ? 'PASS' : 'FAIL')
console.log('B 只属于 B 项目:', b && b.projectName === 'image create' ? 'PASS' : 'FAIL')
console.log('两者 preset 不同:', a && b && a.status.preset !== b.status.preset ? 'PASS' : 'FAIL')

console.log('\n=== 停用 A 的 MCP，B 不受影响 ===')
await call('/project/toggle', { projectRoot: PROJECT_A, name: 'probe-a', enabled: false })
await wait(1200)
const after = await call('/state', null)
const rowsAfter = (after.data.mcp || []).filter((m) => m.scope === 'project')
for (const row of rowsAfter) {
  console.log(row.projectName.padEnd(30), row.name.padEnd(12), row.status.state)
}
const aAfter = rowsAfter.find((r) => r.name === 'probe-a')
const bAfter = rowsAfter.find((r) => r.name === 'probe-b')
console.log('A 已停用:', aAfter?.status.state === 'disabled' ? 'PASS' : 'FAIL')
console.log('B 仍连接:', bAfter?.status.state === 'connected' ? 'PASS' : 'FAIL')

console.log('\n=== 全局配置未被触碰 ===')
const digest = fs.readFileSync('.tmp/home-before.md5', 'utf8').split(' ')[0]
const { createHash } = await import('node:crypto')
const current = createHash('md5')
  .update(fs.readFileSync('C:/Users/ctx13/.dsh/cordis.patch.yml'))
  .digest('hex')
console.log('md5 一致:', digest === current ? 'PASS' : 'FAIL')

console.log('\n=== 清理 ===')
await call('/project/delete', { projectRoot: PROJECT_A, name: 'probe-a' })
await call('/project/delete', { projectRoot: PROJECT_B, name: 'probe-b' })
const final = await call('/state', null)
console.log('剩余项目级条目:', (final.data.mcp || []).filter((m) => m.scope === 'project').length)
