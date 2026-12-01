// 复现用户场景：两个项目配置同名 MCP，在 A 停用后切到 B 看状态
const BASE = 'http://127.0.0.1:50223/api/dsh-mcp-skills'
const PROJECT_A = 'C:/Users/ctx13/Documents/GitHub/dsh-mcp_and_skills-manager'
const PROJECT_B = 'C:/Users/ctx13/Downloads/image create'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(path, body) {
  const response = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  return JSON.parse(await response.text())
}

const entry = (name, enabled) => ({
  name,
  transport: 'streamable-http',
  command: '',
  args: [],
  env: {},
  cwd: '',
  url: 'https://mcp.context7.com/mcp',
  headers: {},
  enabled,
})

function show(state, label) {
  console.log('\n--- ' + label + ' ---')
  for (const m of state.mcp.filter((x) => x.scope === 'project')) {
    console.log(
      (m.projectName || '-').padEnd(32),
      String(m.name).padEnd(12),
      'enabled=' + String(m.enabled).padEnd(6),
      'state=' + m.status.state,
    )
  }
}

console.log('=== 两个项目各配一个同名 context7，都启用 ===')
await call('/project/save', { scope: 'project', projectRoot: PROJECT_A, entry: entry('context7', true) })
await call('/project/save', { scope: 'project', projectRoot: PROJECT_B, entry: entry('context7', true) })
await wait(3000)
show(await call('/state'), '初始')

console.log('\n=== 只在 A 停用 ===')
await call('/project/save', { scope: 'project', projectRoot: PROJECT_A, entry: entry('context7', false) })
await wait(2500)
const after = await call('/state')
show(after, 'A 停用后')

const a = after.mcp.find((m) => m.scope === 'project' && m.projectName === 'dsh-mcp_and_skills-manager')
const b = after.mcp.find((m) => m.scope === 'project' && m.projectName === 'image create')
console.log('\nA 应为 disabled:', a?.status.state === 'disabled' ? 'PASS' : 'FAIL(' + a?.status.state + ' enabled=' + a?.enabled + ')')
console.log('B 应仍 connected:', b?.status.state === 'connected' ? 'PASS' : 'FAIL(' + b?.status.state + ' enabled=' + b?.enabled + ')')

console.log('\n=== 清理 B 的测试条目 ===')
await call('/project/delete', { projectRoot: PROJECT_B, name: 'context7' })
await call('/project/save', { scope: 'project', projectRoot: PROJECT_A, entry: entry('context7', true) })
