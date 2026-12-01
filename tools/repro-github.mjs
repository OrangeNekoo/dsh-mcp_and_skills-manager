// 严格按用户描述复现：a 项目里关掉 github → 看全局 / a / b 三处分别显示什么
const BASE = 'http://127.0.0.1:52442/api/dsh-mcp-skills'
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

const github = (enabled) => ({
  name: 'github',
  transport: 'streamable-http',
  command: '',
  args: [],
  env: {},
  cwd: '',
  url: 'https://api.githubcopilot.com/mcp/',
  headers: {},
  enabled,
})

function show(state, label) {
  console.log('\n=== ' + label + ' ===')
  for (const m of state.mcp.filter((x) => x.name === 'github')) {
    console.log(
      '  ' + (m.scope === 'project' ? 'project' : 'global ').padEnd(8),
      (m.projectName || '-').padEnd(30),
      'enabled=' + String(m.enabled).padEnd(6),
      'state=' + m.status.state,
    )
  }
  const count = state.mcp.filter((x) => x.name === 'github').length
  if (count === 0) console.log('  (无 github 条目)')
}

console.log('步骤 0：先给 b 项目也放一个 github（启用）')
await call('/project/save', { scope: 'project', projectRoot: PROJECT_B, entry: github(true) })
await wait(2500)
show(await call('/state'), '初始（全局 + a? + b）')

console.log('\n步骤 1：在 a 项目里放一个 github 并停用')
await call('/project/save', { scope: 'project', projectRoot: PROJECT_A, entry: github(false) })
await wait(2500)
const after = await call('/state')
show(after, '在 a 停用之后')

const g = after.mcp.find((m) => m.name === 'github' && m.scope === 'global')
const a = after.mcp.find((m) => m.name === 'github' && m.scope === 'project' && m.projectName === 'dsh-mcp_and_skills-manager')
const b = after.mcp.find((m) => m.name === 'github' && m.scope === 'project' && m.projectName === 'image create')

console.log('\n=== 断言 ===')
console.log('全局 github 仍存在且启用:', g && g.enabled === true ? 'PASS' : 'FAIL ' + JSON.stringify(g && { enabled: g.enabled, state: g.status.state }))
console.log('a 项目 github 停用:', a && a.enabled === false ? 'PASS' : 'FAIL')
console.log('b 项目 github 仍存在且启用:', b && b.enabled === true ? 'PASS' : 'FAIL ' + JSON.stringify(b && { enabled: b.enabled }))

console.log('\n=== 清理 ===')
await call('/project/delete', { projectRoot: PROJECT_A, name: 'github' })
await call('/project/delete', { projectRoot: PROJECT_B, name: 'github' })
show(await call('/state'), '清理后')
