// 跨项目过滤的行为测试：选中项目 B 时，列表里不能出现项目 A 的同名条目。
// 环境与 deep-render.mjs 保持一致，共用同一套 mock。
import { readFileSync } from 'node:fs'

const TARGET = 'packages/dsh-mcp-skills-manager/lib/client.js'
const ANCHOR = '/* -------------------------------------------------------------------- entry */'
const raw = readFileSync(TARGET, 'utf8')
if (!raw.includes(ANCHOR)) throw new Error('entry anchor not found')
const src = raw.replace(
  ANCHOR,
  'globalThis.__INT__ = { McpPane, McpTile, SkillsPane, McpEditor, ManagerSection, Segmented, StatusBadge, SectionIcon }\n' + ANCHOR,
)

let registration = null
const hookState = []
let hookIndex = 0

const React = {
  createElement(type, props, ...children) {
    const flat = []
    for (const child of children) {
      if (Array.isArray(child)) flat.push(...child.flat(6))
      else flat.push(child)
    }
    const p = props ? { ...props } : {}
    if (flat.length) p.children = flat.length === 1 ? flat[0] : flat
    return { $$el: true, type, props: p }
  },
  Fragment: 'Fragment',
  useState(init) {
    const i = hookIndex++
    if (!(i in hookState)) hookState[i] = typeof init === 'function' ? init() : init
    return [hookState[i], (next) => { hookState[i] = typeof next === 'function' ? next(hookState[i]) : next }]
  },
  useEffect() { hookIndex++ },
  useMemo(fn) { hookIndex++; return fn() },
  useRef(init) { hookIndex++; return { current: init } },
  useCallback(fn) { hookIndex++; return fn },
}

globalThis.document = {
  baseURI: 'http://127.0.0.1:50223/',
  head: { appendChild() {} },
  createElement() { return { setAttribute() {}, remove() {}, textContent: '' } },
}
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })
globalThis.window = { __ModuleLoader__: { load(reg) { registration = reg } } }

const requireStub = (spec) => {
  if (spec === 'react') return React
  throw new Error('unexpected require: ' + spec)
}

new Function('window', 'require', 'document', 'fetch', 'globalThis', src)(
  globalThis.window, requireStub, globalThis.document, globalThis.fetch, globalThis,
)

// __INT__ 的赋值在 factory 体内，必须先调用 factory 才会执行。
registration.factory(requireStub)

const INT = globalThis.__INT__
if (!INT || typeof INT.McpPane !== 'function') throw new Error('未能取到 McpPane')

// ---- 固定数据：两个项目各一个同名 context7，A 停用、B 启用 ----
const state = {
  loading: false,
  skills: [],
  projects: [
    { id: 'a', name: 'A', root: 'C:/A', enabled: true, hasServers: true, presetId: 'p:a', presetName: 'A (MCP)' },
    { id: 'b', name: 'B', root: 'C:/B', enabled: true, hasServers: true, presetId: 'p:b', presetName: 'B (MCP)' },
  ],
  mcp: [
    {
      scope: 'project', projectId: 'a', projectName: 'A', projectRoot: 'C:/A',
      name: 'context7', enabled: false, transport: 'streamable-http', url: 'https://x',
      status: { state: 'disabled' },
    },
    {
      scope: 'project', projectId: 'b', projectName: 'B', projectRoot: 'C:/B',
      name: 'context7', enabled: true, transport: 'streamable-http', url: 'https://x',
      status: { state: 'connected' },
    },
    ...['A', 'B'].map((name) => ({
      scope: 'project', projectId: name.toLowerCase(), projectName: name, projectRoot: 'C:/' + name,
      name: 'deepwiki', enabled: name === 'B', transport: 'stdio', inherited: true,
      command: 'npx', status: { state: name === 'B' ? 'connected' : 'disabled' },
    })),
    {
      scope: 'global', name: 'deepwiki', enabled: true, transport: 'stdio',
      command: 'npx', status: { state: 'connected' },
    },
  ],
}

const t = (key) => key

function text(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join('')
  if (node.$$el) return text(node.props.children)
  return ''
}

// 卡片现在包在 McpList 分组里，需要展开函数型子元素才能看到 McpTile
function inspect(node, out) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) inspect(n, out); return out }
  if (node.$$el) {
    if (typeof node.type === 'function') {
      if (node.type.name === 'McpTile') {
        const server = node.props.server
        out.push({ name: server.name, project: server.projectName || '', state: server.status.state })
        return out
      }
      // 展开 McpList 这类包装组件
      hookIndex = 0
      hookState.length = 0
      return inspect(node.type(node.props), out)
    }
    inspect(node.props && node.props.children, out)
  }
  return out
}

let failures = 0
const assert = (label, ok) => {
  console.log((ok ? '  ok   ' : '  FAIL ') + label)
  if (!ok) failures++
}

for (const scenario of [
  { root: 'C:/B', label: '选中项目 B', expect: ['B/context7', 'B/deepwiki'] },
  { root: 'C:/A', label: '选中项目 A', expect: ['A/context7', 'A/deepwiki'] },
  { root: '', label: '用户配置', expect: ['global/deepwiki'] },
]) {
  hookIndex = 0
  hookState.length = 0
  const tree = INT.McpPane({ state, t, reload: async () => {}, projectRoot: scenario.root })
  const tiles = inspect(tree, [])
  const got = tiles.map((tile) => (tile.project ? tile.project : 'global') + '/' + tile.name)
  console.log('\n' + scenario.label + ' -> ' + JSON.stringify(got))
  assert('卡片集合符合预期', JSON.stringify([...got].sort()) === JSON.stringify([...scenario.expect].sort()))
}

// 停用状态不能被别的项目带过来
hookIndex = 0
hookState.length = 0
const treeB = INT.McpPane({ state, t, reload: async () => {}, projectRoot: 'C:/B' })
const tilesB = inspect(treeB, [])
const bTile = tilesB.find((tile) => tile.project === 'B' && tile.name === 'deepwiki')
assert('项目 B 的继承项显示为已连接而非已停用', bTile && bTile.state === 'connected')

// ---- 同名条目必须分组显示，避免用户分不清点的是哪一层 ----
function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (!node.$$el) return node
  if (typeof node.type === 'function') {
    hookIndex = 0
    hookState.length = 0
    return expand(node.type(node.props))
  }
  return { $$el: true, type: node.type, props: { ...node.props, children: expand(node.props.children) } }
}

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node.$$el) return textOf(node.props.children)
  return ''
}

function tileCountIn(node) {
  let count = 0
  const scan = (n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(scan); return }
    if (!n.$$el) return
    if (n.props && n.props.className === 'msm-tile') count++
    scan(n.props && n.props.children)
  }
  scan(node)
  return count
}

hookIndex = 0
hookState.length = 0
const treeA2 = expand(INT.McpPane({ state, t, reload: async () => {}, projectRoot: 'C:/A' }))

const groupNodes = []
const findGroups = (n) => {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) { n.forEach(findGroups); return }
  if (!n.$$el) return
  if (n.props && n.props.className === 'msm-group') groupNodes.push(n)
  findGroups(n.props && n.props.children)
}
findGroups(treeA2)

console.log('\n选中项目 A 时的分组数 ->', groupNodes.length)
assert('渲染出两个分组', groupNodes.length === 2)
const titles = groupNodes.map((n) => textOf(n))
assert('第一组是本项目', Boolean(titles[0] && titles[0].startsWith('group.own')))
assert('第二组是用户配置继承项', Boolean(titles[1] && titles[1].startsWith('group.inherited')))
assert('本项目组里有卡片', tileCountIn(groupNodes[0]) === 1)
assert('继承组里只有一张卡片，没有第二张全局卡片', tileCountIn(groupNodes[1]) === 1)

console.log('')
if (failures) { console.error(failures + ' failure(s)'); process.exit(1) }
console.log('all cross-project assertions passed')
