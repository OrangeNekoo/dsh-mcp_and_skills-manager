// 端到端验证：项目级 MCP 写入不会污染全局配置
import fs from 'node:fs'
import crypto from 'node:crypto'

const BASE = 'http://127.0.0.1:49928/api/dsh-mcp-skills'
const HOME_PATCH = 'C:/Users/ctx13/.dsh/cordis.patch.yml'
const STORE = 'C:/Users/ctx13/.dsh/mcp-skills-manager/projects.json'
const PROJECT_ROOT = 'C:\\Users\\ctx13\\Documents\\GitHub\\dsh-mcp_and_skills-manager'

const md5 = (file) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
const post = (route, body) => fetch(BASE + route, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
}).then((r) => r.json())

let failures = 0
const check = (label, cond, extra) => {
  if (cond) console.log('  ok   ' + label)
  else { failures++; console.error('  FAIL ' + label + (extra ? ' — ' + extra : '')) }
}

// ---------- 基线 ----------
const homeBefore = md5(HOME_PATCH)
const state0 = await fetch(BASE + '/state').then((r) => r.json())
const globalBefore = state0.mcp.filter((m) => m.scope === 'global').map((m) => m.name).sort()
console.log('全局 MCP 基线:', globalBefore.join(', '))

// ---------- 写入项目级 ----------
const save = await post('/project/save', {
  projectRoot: PROJECT_ROOT,
  scope: 'project',
  entry: {
    name: 'scopecheck',
    transport: 'streamable-http',
    url: 'http://127.0.0.1:9/mcp',
    enabled: true,
  },
})
check('项目级保存返回 ok', save.ok === true, JSON.stringify(save))

// ---------- 全局配置必须未变 ----------
check('全局 cordis.patch.yml 未被修改', md5(HOME_PATCH) === homeBefore)

// ---------- 存储里应写在正确项目下 ----------
const store = JSON.parse(fs.readFileSync(STORE, 'utf8'))
const proj = store.projects.find((p) => p.root === PROJECT_ROOT)
check('项目条目存在', Boolean(proj), JSON.stringify(store.projects.map((p) => p.root)))
check('项目条目下只有本项目写入的 server', proj && proj.servers.length === 1 && proj.servers[0].name === 'scopecheck',
  JSON.stringify(proj && proj.servers.map((s) => s.name)))
check('未产生多余项目', store.projects.length === 2, String(store.projects.length))

// ---------- 状态里应出现为 project 作用域 ----------
const state1 = await fetch(BASE + '/state').then((r) => r.json())
const globalAfter = state1.mcp.filter((m) => m.scope === 'global').map((m) => m.name).sort()
check('全局列表未增加条目', JSON.stringify(globalAfter) === JSON.stringify(globalBefore),
  `${globalBefore.length} -> ${globalAfter.length}`)
const mine = state1.mcp.find((m) => m.scope === 'project' && m.name === 'scopecheck')
check('状态里以 project 作用域出现', Boolean(mine), JSON.stringify(state1.mcp.filter((m) => m.scope === 'project')))
check('项目条目带 projectName', mine && mine.projectName === 'dsh-mcp_and_skills-manager', mine && mine.projectName)

// ---------- 清理 ----------
const del = await post('/project/delete', { projectRoot: PROJECT_ROOT, name: 'scopecheck' })
check('删除返回 ok', del.ok === true, JSON.stringify(del))
const store2 = JSON.parse(fs.readFileSync(STORE, 'utf8'))
const proj2 = store2.projects.find((p) => p.root === PROJECT_ROOT)
check('删除后项目下无 server', proj2 && proj2.servers.length === 0, String(proj2 && proj2.servers.length))
check('全局配置依旧未变', md5(HOME_PATCH) === homeBefore)

if (failures) { console.error(`\n${failures} 项失败`); process.exit(1) }
console.log('\n作用域端到端验证全部通过')
