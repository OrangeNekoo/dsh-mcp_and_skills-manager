// 行为测试：验证"顶部选中的项目"真的决定 MCP 的写入位置，
// 而不只是界面能渲染出来。
import { readFileSync } from 'node:fs'

const target = 'packages/dsh-mcp-skills-manager/lib/client.js'
const raw = readFileSync(target, 'utf8')
const ANCHOR = '/* -------------------------------------------------------------------- entry */'
const src = raw.replace(
  ANCHOR,
  'globalThis.__INT__ = { McpPane, McpEditor, ManagerSection, Segmented }\n' + ANCHOR,
)

let registration = null
let hookState = []
let hookIndex = 0
const calls = []

function makeReact() {
  return {
    createElement(type, props, ...children) {
      const flat = []
      for (const c of children) Array.isArray(c) ? flat.push(...c.flat(6)) : flat.push(c)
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
globalThis.fetch = async (path, options) => {
  calls.push({ path, body: options && options.body ? JSON.parse(options.body) : null })
  return { ok: true, status: 200, json: async () => ({ ok: true, projects: [] }) }
}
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
plugin.apply({
  get: (name) => (name === 'locale' ? { register() { return () => {} }, bind() { return (k) => k } } : undefined),
  effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
  slots: { inject: (n, fn) => fn(), register() { return () => {} } },
})
const INT = globalThis.__INT__

const fakeState = {
  loading: false,
  skills: [],
  mcp: [
    { scope: 'global', name: 'g1', enabled: true, transport: 'streamable-http', url: 'u', status: { state: 'connected', tools: 1 } },
    { scope: 'project', projectId: 'p1', projectName: 'demo', projectRoot: 'C:/demo', name: 'p1srv', enabled: true, transport: 'http', url: 'u', status: { state: 'connected' } },
  ],
  projects: [{ id: 'p1', name: 'demo', root: 'C:/demo', enabled: true }],
}
const t = (k) => k
let failures = 0
function check(label, cond, extra) {
  if (cond) console.log('  ok   ' + label)
  else { failures++; console.error('  FAIL ' + label + (extra ? ' — ' + extra : '')) }
}

// 在元素树里找带指定文本/类名的按钮并点击
function findButton(node, matcher) {
  if (!node) return null
  if (Array.isArray(node)) { for (const n of node) { const r = findButton(n, matcher); if (r) return r } return null }
  if (typeof node !== 'object' || !node.$$el) return null
  if (node.props && node.props.onClick) {
    const kids = node.props.children
    const text = Array.isArray(kids) ? kids.filter((k) => typeof k === 'string').join('') : (typeof kids === 'string' ? kids : '')
    if (matcher(text, node.props)) return node
  }
  return findButton(node.props && node.props.children, matcher)
}

// ---------- 场景 1：顶部选了项目 → 新建默认落在该项目 ----------
calls.length = 0
hookIndex = 0
hookState = []
hookState[0] = ''          // query
hookState[1] = 'all'       // filter
hookState[2] = null        // draft
hookState[3] = ''          // error
hookState[4] = ''          // notice
hookState[5] = false       // busy
hookState[6] = ''          // retrying
let tree = INT.McpPane({ state: fakeState, t, reload: async () => {}, projectRoot: 'C:/demo' })
let createBtn = findButton(tree, (text) => text.includes('action.create'))
check('找到新建按钮（项目上下文）', Boolean(createBtn))
createBtn.props.onClick()
check('新建草稿 scope = project', hookState[2] && hookState[2].scope === 'project', JSON.stringify(hookState[2] && hookState[2].scope))
check('新建草稿 projectRoot = C:/demo', hookState[2] && hookState[2].projectRoot === 'C:/demo', JSON.stringify(hookState[2] && hookState[2].projectRoot))

// ---------- 场景 2：顶部选"全部/全局" → 新建落在全局 ----------
hookIndex = 0
hookState = []
hookState[0] = ''; hookState[1] = 'all'; hookState[2] = null; hookState[3] = ''
hookState[4] = ''; hookState[5] = false; hookState[6] = ''
tree = INT.McpPane({ state: fakeState, t, reload: async () => {}, projectRoot: '' })
createBtn = findButton(tree, (text) => text.includes('action.create'))
createBtn.props.onClick()
check('新建草稿 scope = global', hookState[2] && hookState[2].scope === 'global', JSON.stringify(hookState[2] && hookState[2].scope))
check('新建草稿无 projectRoot', hookState[2] && !hookState[2].projectRoot)

// ---------- 场景 3：编辑全局条目 → 保存仍写 home patch ----------
async function editorSave(draftOverrides, finderText) {
  calls.length = 0
  hookIndex = 0
  hookState = []
  let captured = null
  const editor = INT.McpEditor({
    draft: {
      isNew: false, scope: 'global', scopeOriginal: 'global', originalName: 'g1', name: 'g1',
      transport: 'streamable-http', url: 'u', headers: {}, enabled: true, ...draftOverrides,
    },
    setDraft(patch) { captured = patch },
    state: fakeState, t, busy: false,
    defaultProjectRoot: '',
    onSave(payload) { calls.push({ path: '/__editor__', body: payload }) },
    onDelete() {}, onRestart() {}, onBack() {},
  })
  const btn = findButton(editor, (text) => text.includes(finderText))
  if (!btn) throw new Error('save button not found')
  btn.props.onClick()
  return calls[0] && calls[0].body
}

const payloadGlobal = await editorSave({}, 'action.save')
check('全局编辑 payload.scope = global', payloadGlobal && payloadGlobal.scope === 'global', JSON.stringify(payloadGlobal && payloadGlobal.scope))
check('全局编辑 payload.projectRoot = undefined', payloadGlobal && payloadGlobal.projectRoot === undefined, JSON.stringify(payloadGlobal && payloadGlobal.projectRoot))

// ---------- 场景 4：编辑全局条目并切到项目 → payload 带迁移信息 ----------
const payloadMoved = await editorSave({ scope: 'project', projectRoot: 'C:/demo' }, 'action.save')
check('迁移编辑 payload.scope = project', payloadMoved && payloadMoved.scope === 'project')
check('迁移编辑带 projectRoot', payloadMoved && payloadMoved.projectRoot === 'C:/demo', JSON.stringify(payloadMoved && payloadMoved.projectRoot))
check('迁移编辑带 scopeOriginal = global', payloadMoved && payloadMoved.scopeOriginal === 'global', JSON.stringify(payloadMoved && payloadMoved.scopeOriginal))

hookIndex = 0
hookState = ['', 'all', { inherited: false }]
calls.length = 0
tree = INT.McpPane({ state: fakeState, t, reload: async () => {}, projectRoot: '' })
await tree.props.onSave(payloadMoved)
check('迁移只提交一次，不由客户端删除源条目', calls.length === 1 && String(calls[0].path).endsWith('/mcp/move'))

if (failures) { console.error('\n' + failures + ' scope check(s) failed'); process.exit(1) }
console.log('\nall scope checks passed')
