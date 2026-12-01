import fs from 'node:fs'

const BASE = 'http://127.0.0.1:51565/api/dsh-mcp-skills'
const PROJECT = 'C:/Users/ctx13/Documents/GitHub/dsh-mcp_and_skills-manager'

async function call(path, body) {
  const response = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: response.status, data }
}

console.log('=== 1. 新建项目级 MCP ===')
const created = await call('/project/save', {
  scope: 'project',
  projectRoot: PROJECT,
  entry: {
    name: 'isolate-probe',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-everything'],
    env: {},
    cwd: '',
    url: '',
    headers: {},
    enabled: true,
  },
})
console.log(created.status, JSON.stringify(created.data))

await new Promise((r) => setTimeout(r, 2500))

console.log('\n=== 2. 读取状态 ===')
const state = await call('/state', null)
const rows = (state.data.mcp || []).filter((m) => m.scope === 'project')
for (const row of rows) {
  console.log(row.projectName, '|', row.name, '|', JSON.stringify(row.status))
}

console.log('\n=== 3. 清理 ===')
const removed = await call('/project/delete', { projectRoot: PROJECT, name: 'isolate-probe' })
console.log(removed.status, JSON.stringify(removed.data))

fs.writeFileSync('.tmp/e2e-preset.json', JSON.stringify({ rows }, null, 2))
