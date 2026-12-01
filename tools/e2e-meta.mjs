const BASE = 'http://127.0.0.1:51565/api/dsh-mcp-skills'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(path, body) {
  const response = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  return JSON.parse(await response.text())
}

const PROJECT_A = 'C:/Users/ctx13/Documents/GitHub/dsh-mcp_and_skills-manager'

await call('/project/save', {
  scope: 'project',
  projectRoot: PROJECT_A,
  entry: { name: 'meta-probe', transport: 'stdio', command: 'npx', args: ['-y', 'x'], env: {}, cwd: '', url: '', headers: {}, enabled: true },
})
await wait(2500)

const state = await call('/state')
console.log('=== 项目元数据 ===')
for (const project of state.projects) {
  console.log(
    project.name.padEnd(30),
    'preset:', project.presetId,
    project.presetReady ? '[ready]' : '[not-ready]',
    'servers:', project.hasServers,
  )
}

const row = state.mcp.find((m) => m.name === 'meta-probe')
console.log('\n=== 项目条目状态 ===')
console.log(JSON.stringify(row.status, null, 2))

console.log('\n=== 全局 MCP 仍为 7 个 ===')
const globals = state.mcp.filter((m) => m.scope === 'global')
console.log('数量:', globals.length, globals.length === 7 ? 'PASS' : 'FAIL')
console.log('全部已连接:', globals.every((g) => g.status.state === 'connected') ? 'PASS' : 'FAIL')

await call('/project/delete', { projectRoot: PROJECT_A, name: 'meta-probe' })
const after = await call('/state')
console.log('\n清理后项目级条目:', after.mcp.filter((m) => m.scope === 'project').length)
console.log('清理后 preset:', after.projects.map((p) => `${p.name}=${p.presetReady}`).join(', '))
