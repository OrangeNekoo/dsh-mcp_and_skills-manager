// 深度渲染：递归执行整棵元素树里的所有函数组件，
// 这样任何嵌套组件里的 ReferenceError / TypeError 都会暴露出来。
import { readFileSync } from 'node:fs'

const target = process.argv[2] || 'packages/dsh-mcp-skills-manager/lib/client.js'
const raw = readFileSync(target, 'utf8')
const ANCHOR = '/* -------------------------------------------------------------------- entry */'
if (!raw.includes(ANCHOR)) throw new Error('entry anchor not found in ' + target)
const src = raw.replace(
  ANCHOR,
  'globalThis.__INT__ = { McpPane, McpTile, SkillsPane, McpEditor, ManagerSection, Segmented, StatusBadge, SectionIcon }\n' + ANCHOR,
)

let registration = null
const hookState = []
let hookIndex = 0

function makeReact() {
  return {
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
}

globalThis.document = {
  baseURI: 'http://127.0.0.1:64499/',
  head: { appendChild() {} },
  createElement() { return { setAttribute() {}, remove() {}, textContent: '' } },
}
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })
globalThis.window = { __ModuleLoader__: { load(reg) { registration = reg } } }

const React = makeReact()
const requireStub = (spec) => {
  if (spec === 'react') return React
  throw new Error('unexpected require: ' + spec)
}

new Function('window', 'require', 'document', 'fetch', 'globalThis', src)(
  globalThis.window, requireStub, globalThis.document, globalThis.fetch, globalThis,
)
const plugin = registration.factory(requireStub)
const registered = []
const mockLocale = { register() { return () => {} }, bind() { return (key) => key } }
plugin.apply({
  get: (name) => (name === 'locale' ? mockLocale : undefined),
  effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
  slots: {
    inject: (name, fn) => fn(),
    register(options, component) { registered.push({ options, component }); return () => {} },
  },
})

// 递归展开，执行每个函数组件（多次，模拟不同的 hook 槽位）
function walk(node, depth, path) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) { for (const n of node) walk(n, depth, path); return }
  if (typeof node === 'string' || typeof node === 'number') return
  if (typeof node === 'function') {
    // 嵌套组件：重置 hook 槽后执行一次
    hookIndex = 0
    hookState.length = 0
    let out
    try {
      out = node({ t: (k) => k, state: {}, reload: async () => {} })
    } catch (err) {
      throw new Error('nested component ' + (node.name || '?') + ' threw: ' + (err && err.message))
    }
    walk(out, depth + 1, path + '>' + (node.name || '?'))
    return
  }
  if (node.$$el) {
    const t = node.type
    if (typeof t === 'function') {
      hookIndex = 0
      hookState.length = 0
      let out
      try {
        out = t(node.props)
      } catch (err) {
        throw new Error('component ' + (t.name || '?') + ' threw: ' + (err && err.message))
      }
      walk(out, depth + 1, path + '>' + (t.name || '?'))
      return
    }
    walk(node.props && node.props.children, depth + 1, path + '>' + String(t))
  }
}

const INT = globalThis.__INT__
const fakeState = {
  loading: false,
  skills: [{ name: 'demo-skill', description: 'A demo', source: 'user-agents', provider: 'x', path: 'p', invocation: {} }],
  mcp: [
    { scope: 'global', name: 'deepwiki', enabled: true, transport: 'streamable-http', url: 'https://x', status: { state: 'connected', tools: 3 } },
    { scope: 'global', name: 'broken', enabled: true, transport: 'streamable-http', url: 'https://y', status: { state: 'failed', reason: 'boom' } },
    { scope: 'global', name: 'off', enabled: false, transport: 'stdio', command: 'npx', status: { state: 'disabled', tools: 0 } },
    { scope: 'project', projectId: 'p1', projectName: 'demo', name: 'proj', enabled: true, transport: 'stdio', command: 'npx', status: { state: 'warming' } },
  ],
  projects: [{ id: 'p1', name: 'demo', root: 'C:/demo', enabled: true, hasServers: true }],
}
const t = (k) => k
let failures = 0

function caseRun(label, renderFn) {
  hookIndex = 0
  hookState.length = 0
  try {
    const tree = renderFn()
    walk(tree, 0, label)
    console.log('  ok   ' + label)
  } catch (err) {
    failures++
    console.error('  FAIL ' + label + ' -> ' + (err && err.message))
  }
}

// 关键：设置页在每个 tab 下都要能渲染
for (const tab of ['skills', 'mcp']) {
  // ManagerSection 默认 tab 是 skills；要测 mcp 需要预置 hook 槽
  caseRun('ManagerSection[' + tab + ']', () => {
    hookIndex = 0
    hookState.length = 0
    // hook 顺序：useStyles(useEffect) -> state -> tab -> fatal -> projectRoot
    hookState[0] = undefined      // useEffect 占位
    hookState[1] = fakeState      // state
    hookState[2] = tab            // tab
    hookState[3] = ''             // fatal
    hookState[4] = ''             // projectRoot
    return INT.ManagerSection({ t, reload: async () => {}, close() {} })
  })
}

// 选中某个项目时，MCP 面板必须渲染出 preset 提示条（而不是静默无提示）
caseRun('McpPane with project selected shows preset banner', () => {
  hookIndex = 0
  hookState.length = 0
  const tree = INT.McpPane({ state: fakeState, t, reload: async () => {}, projectRoot: 'C:/demo' })
  let found = false
  const scan = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) scan(child); return }
    if (node.props && node.props.className === 'msm-banner' && node.props['data-kind'] === 'info') found = true
    scan(node.props && node.props.children)
  }
  scan(tree)
  if (!found) throw new Error('project banner missing')
  return tree
})

caseRun('McpPane without project hides banner', () => {
  hookIndex = 0
  hookState.length = 0
  const tree = INT.McpPane({ state: fakeState, t, reload: async () => {}, projectRoot: '' })
  let found = false
  const scan = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) scan(child); return }
    if (node.props && node.props.className === 'msm-banner' && node.props['data-kind'] === 'info') found = true
    scan(node.props && node.props.children)
  }
  scan(tree)
  if (found) throw new Error('banner should be hidden without a project')
  return tree
})

for (const [status, badge, toolCount] of [
  [{ state: 'connected', tools: 2 }, 'mcp.connected', '2 tools'],
  [{ state: 'connected', tools: 0 }, 'mcp.connected', '0 tools'],
  [{ state: 'unknown' }, 'mcp.unknown', null],
]) {
  caseRun(`McpTile shows ${toolCount ?? badge}`, () => {
    const tree = INT.McpTile({ server: { ...fakeState.mcp[3], status }, t: (key) => key === 'hint.tools' ? '{n} tools' : key })
    const text = (node) => {
      if (typeof node === 'string') return node
      if (Array.isArray(node)) return node.map(text).join('')
      if (!node?.props) return ''
      if (typeof node.type === 'function') return text(node.type(node.props))
      return text(node.props.children)
    }
    const rendered = text(tree)
    if (!rendered.includes(badge)) throw new Error(`expected ${badge}: ${rendered}`)
    if (toolCount ? !rendered.includes(toolCount) : rendered.includes(' tools')) throw new Error(`unexpected tool count: ${rendered}`)
    return tree
  })
}

caseRun('McpEditor global/new', () => INT.McpEditor({
  draft: { isNew: true, scope: 'global', name: '', transport: 'stdio', command: '', args: [], env: {}, enabled: true },
  setDraft() {}, state: fakeState, t, busy: false, onSave() {}, onDelete() {}, onRestart() {}, onBack() {},
}))
caseRun('McpEditor global/edit', () => INT.McpEditor({
  draft: { isNew: false, scope: 'global', name: 'deepwiki', originalName: 'deepwiki', transport: 'streamable-http', url: 'https://x', headers: {}, enabled: true },
  setDraft() {}, state: fakeState, t, busy: false, onSave() {}, onDelete() {}, onRestart() {}, onBack() {},
}))

if (failures) { console.error('\n' + failures + ' failure(s)'); process.exit(1) }
console.log('\nall deep-rendered without throwing')
