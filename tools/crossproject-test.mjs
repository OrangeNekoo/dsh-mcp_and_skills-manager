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

// McpTile 是函数型子元素，要展开才能看到它的 foot 里是哪个项目
function inspect(node, out) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) inspect(n, out); return out }
  if (node.$$el) {
    if (typeof node.type === 'function' && node.type.name === 'McpTile') {
      const server = node.props.server
      out.push({ name: server.name, project: server.projectName || '', state: server.status.state })
      return out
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
  { root: 'C:/B', label: '选中项目 B', expect: ['B/context7', 'global/deepwiki'] },
  { root: 'C:/A', label: '选中项目 A', expect: ['A/context7', 'global/deepwiki'] },
  { root: '', label: '未选项目（全部）', expect: ['A/context7', 'B/context7', 'global/deepwiki'] },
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
const bTile = tilesB.find((tile) => tile.project === 'B')
assert('项目 B 的 context7 显示为已连接而非已停用', bTile && bTile.state === 'connected')

console.log('')
if (failures) { console.error(failures + ' failure(s)'); process.exit(1) }
console.log('all cross-project assertions passed')
