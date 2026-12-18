/**
 * DSH MCP & Skills Manager — Host half.
 *
 * Responsibilities
 *  - expose a small JSON API over ctx.webServer so the browser half can read and
 *    mutate MCP servers and skills;
 *  - read/write the *existing* DSH configuration surfaces instead of inventing a
 *    parallel one:
 *      · global MCP  → DSH 0.3+ `settings.mutate('mcp-manager')`；旧版回退到
 *                      `$DSH_HOME/cordis.patch.yml` 的 @deepseek-ai/dsh-mcp-client 行
 *      · skills      → the directories reported by ctx.skills (project / user / custom / bundled)
 *      · live status → ctx.mcpManager
 *  - project overrides and exclusions are scoped to individual agent presets.
 */

import { existsSync, readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import {
  emitRow,
  findRowRange,
  indentationOf,
  normalizeNewlines,
  parseScalar,
  parsePatchRows,
  quoteScalar,
  trailingBlankTrim,
} from './patch-yaml.js'

const NAME = 'dsh-mcp-skills-manager'
const API_PREFIX = '/api/dsh-mcp-skills'
const MCP_CLIENT_PKG = '@deepseek-ai/dsh-mcp-client'
const PROJECT_MASK_PKG = '@local/dsh-mcp-skills-manager/scope-guard'
const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** 每个项目独占的 agent preset id 前缀。 */
const PRESET_PREFIX = 'mcp-project:'
/** 项目 preset 复制的基础 preset id（DSH 自带的完整能力集）。 */
const BASE_PRESET_ID = 'standard'
/**
 * 跨插件实例的 preset 句柄袋。
 *
 * 热重载会换掉本插件的模块实例，旧实例注册的 preset 定义仍留在 agentPresets
 * 注册表里；新实例拿不到旧的注销函数，重新注册就会被 "Duplicate agent preset"
 * 拒绝。把句柄挂在 globalThis 的符号上，新实例启动时先回收，与这里的 Web 路由
 * 用的是同一套办法。
 */
const presetBagSymbol = Symbol.for('dsh-mcp-skills-manager.presets')

/* ------------------------------------------------------------------ utils -- */

function dshHome() {
  const candidates = [process.env.DSH_HOME, path.join(os.homedir(), '.dsh')]
  for (const dir of candidates) if (dir && existsSync(dir)) return dir
  return candidates[candidates.length - 1]
}

function agentsHome() {
  const candidates = [process.env.DSH_AGENTS_HOME, path.join(os.homedir(), '.agents')]
  for (const dir of candidates) if (dir && existsSync(dir)) return dir
  return candidates[candidates.length - 1]
}

function homePatchPath() {
  return path.join(dshHome(), 'cordis.patch.yml')
}

function storeDir() {
  return path.join(dshHome(), 'mcp-skills-manager')
}

function storePath() {
  return path.join(storeDir(), 'projects.json')
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw new Error(`无法读取项目配置 ${file}，未覆盖原文件：${error.message}`)
  }
}

async function writeJsonAtomic(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(tmp, file)
}

async function writeTextAtomic(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, value, 'utf8')
  await fs.rename(tmp, file)
}

function isInside(child, parent) {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function slugify(text) {
  const base = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || ''
}

function shortHash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/* ------------------------------------------------------------ yaml layer -- */
/*
 * Reading and writing DSH patch files lives in ./patch-yaml.js: those files are
 * hand-written YAML mixing comments, `!!js` scalar expressions and nested config
 * maps, so writes are line surgery on the rows this plugin owns and reads use a
 * small indentation-aware parser instead of a generic YAML round-trip.
 */

function tolerantParse(text) {
  try {
    return parsePatchRows(normalizeNewlines(text))
  } catch {
    return undefined
  }
}

async function readPatchText(file) {
  try {
    return await fs.readFile(file, 'utf8')
  } catch {
    return undefined
  }
}

/* ------------------------------------------------------------- mcp model -- */

function serverNameOf(row) {
  const config = row.config || {}
  return typeof config.serverName === 'string' && config.serverName ? config.serverName : row.id
}

function clonePlain(value) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(clonePlain)
  const out = {}
  for (const [key, inner] of Object.entries(value)) {
    if (inner !== undefined) out[key] = clonePlain(inner)
  }
  return out
}

/**
 * 把 mcp-client / mcp-manager 的配置归一成界面使用的 MCP 条目。
 *
 * DSH 0.3 给连接配置增加了 OAuth、按需加载、重连策略和若干预设字段。
 * 界面目前不编辑它们，但必须原样保留，不能在保存其它字段时悄悄丢掉。
 */
function normalizeEntry(config = {}) {
  const transport = config.transport === 'stdio' ? 'stdio' : 'streamable-http'
  const entry = {
    transport,
    command: typeof config.command === 'string' ? config.command : '',
    args: Array.isArray(config.args) ? config.args.map(String) : [],
    env: config.env && typeof config.env === 'object' && !Array.isArray(config.env) ? { ...config.env } : {},
    cwd: typeof config.cwd === 'string' ? config.cwd : '',
    url: typeof config.url === 'string' ? config.url : '',
    headers: config.headers && typeof config.headers === 'object' && !Array.isArray(config.headers) ? { ...config.headers } : {},
    enabled: config.enabled !== false,
    expandTemplates: config.expandTemplates === true,
    toolLoading: config.toolLoading === 'on-demand' ? 'on-demand' : 'eager',
  }
  for (const key of ['toolCallTimeoutMs', 'startupTimeoutMs', 'closeTimeoutMs']) {
    if (Number.isFinite(config[key])) entry[key] = Number(config[key])
  }
  if (config.reconnect && typeof config.reconnect === 'object' && !Array.isArray(config.reconnect)) {
    entry.reconnect = clonePlain(config.reconnect)
  }
  if (config.oauth && typeof config.oauth === 'object' && !Array.isArray(config.oauth)) {
    entry.oauth = clonePlain(config.oauth)
  }
  if (config.failOnStartupError === true) entry.failOnStartupError = true
  for (const key of ['maxInstructionBytes', 'catalogDescriptionMaxLength']) {
    if (Number.isFinite(config[key])) entry[key] = Number(config[key])
  }
  return entry
}

/**
 * 条目 → DSH 配置。
 *
 * - mcp-client 行（项目 preset / home patch 遗留行）：带 serverName，支持预设专属字段；
 * - mcp-manager 托管项（options.managed）：不带 serverName，带 enabled/toolLoading，
 *   不发送管理器 schema 不认识的字段，避免写入校验失败。
 */
function configFromEntry(entry, options = {}) {
  const managed = options.managed === true
  const transport = entry.transport === 'stdio' ? 'stdio' : 'streamable-http'
  const config = {}
  if (!managed) config.serverName = entry.name
  config.transport = transport
  if (transport === 'stdio') {
    config.command = entry.command || ''
    config.args = Array.isArray(entry.args) ? entry.args.map(String) : []
    if (entry.env && Object.keys(entry.env).length) config.env = { ...entry.env }
    if (entry.cwd) config.cwd = entry.cwd
  } else {
    config.url = entry.url || ''
    if (entry.headers && Object.keys(entry.headers).length) config.headers = { ...entry.headers }
  }
  for (const key of ['toolCallTimeoutMs', 'startupTimeoutMs', 'closeTimeoutMs']) {
    if (Number.isFinite(entry[key])) config[key] = Number(entry[key])
  }
  if (entry.reconnect && typeof entry.reconnect === 'object' && !Array.isArray(entry.reconnect)) {
    config.reconnect = clonePlain(entry.reconnect)
  }
  if (transport === 'streamable-http' && entry.oauth && typeof entry.oauth === 'object' && !Array.isArray(entry.oauth)) {
    config.oauth = clonePlain(entry.oauth)
  }
  if (managed) {
    config.enabled = entry.enabled !== false
    config.toolLoading = entry.toolLoading === 'on-demand' ? 'on-demand' : 'eager'
  } else {
    if (entry.toolLoading === 'on-demand') config.toolLoading = 'on-demand'
    if (entry.expandTemplates === true) config.expandTemplates = true
    if (entry.failOnStartupError === true) config.failOnStartupError = true
    for (const key of ['maxInstructionBytes', 'catalogDescriptionMaxLength']) {
      if (Number.isFinite(entry[key])) config[key] = Number(entry[key])
    }
  }
  return config
}

/**
 * 用界面提交的基础字段更新已有条目，同时保留界面未提交的新增字段
 * （oauth / reconnect / toolLoading / 预设专属项）。显式提交的新增字段优先。
 */
function mergeWithExisting(entry, existingRaw) {
  const incoming = entry && typeof entry === 'object' ? entry : {}
  const hasExisting = existingRaw && typeof existingRaw === 'object'
  const base = hasExisting ? normalizeEntry(existingRaw) : {}
  const merged = normalizeEntry({ ...base, ...incoming })
  if (hasExisting && base.transport !== merged.transport) {
    delete merged.oauth
    if (merged.transport === 'stdio') {
      merged.url = ''
      merged.headers = {}
    } else {
      merged.command = ''
      merged.args = []
      merged.env = {}
      merged.cwd = ''
    }
  }
  merged.name = String(incoming.name || base.name || '').trim()
  if (incoming.enabled !== undefined) merged.enabled = incoming.enabled !== false
  else if (hasExisting) merged.enabled = base.enabled !== false
  return merged
}

// 刚启用（或刚改配置）的条目要等 HMR 重建 Loader 行、MCP 再握手，
// 这段时间里既没有活实例也没有工具，直接判「连接失败」是误报。
// 记一个时间戳，在宽限期内标成 warming，由卡片显示为「连接中」。
const WARMUP_MS = 20000
const warmSince = new Map()

function markWarming(name) {
  if (name) warmSince.set(String(name), Date.now())
}

function warmingFor(name) {
  const at = warmSince.get(String(name))
  if (!at) return false
  if (Date.now() - at > WARMUP_MS) {
    warmSince.delete(String(name))
    return false
  }
  return true
}

function statusOf(view, toolCount, enabled, name) {
  // 对外只呈现三态：停用（灰）／已连接（绿）／连接失败（红）。
  // 连接中的中间态归入 warming；原始状态保留在 rawState 里，供 title 提示使用。
  if (enabled === false) {
    return { state: 'disabled', configured: true, tools: 0, pendingRestart: toolCount > 0 }
  }
  const status = (view && view.status) || {}
  const rawState = status.state || (view ? 'unknown' : 'unmanaged')
  if (rawState === 'disabled') {
    return { state: 'disabled', configured: view ? view.configured !== false : true, tools: 0, rawState }
  }
  const tools = Number(status.toolCount) || 0
  if (rawState === 'connected' || tools > 0 || toolCount > 0) {
    warmSince.delete(String(name || ''))
    return {
      state: 'connected',
      configured: view ? view.configured !== false : true,
      tools: tools || toolCount,
      rawState,
      connectedAt: status.connectedAt,
      external: !view && toolCount > 0 ? true : undefined,
    }
  }
  if (rawState === 'connecting' || rawState === 'reconnecting' || warmingFor(name)) {
    return {
      state: 'warming',
      configured: view ? view.configured !== false : true,
      tools: 0,
      rawState,
      reason: rawState === 'connecting' || rawState === 'reconnecting'
        ? failureHint(rawState)
        : 'waiting for the host to rebuild the entry',
      error: statusError(status),
    }
  }
  return {
    state: 'failed',
    configured: view ? view.configured !== false : true,
    tools: 0,
    rawState,
    reason: failureHint(rawState, status.reason),
    error: statusError(status),
  }
}

function statusError(status) {
  if (!status || typeof status !== 'object') return ''
  if (typeof status.lastError === 'string' && status.lastError) return status.lastError
  if (typeof status.reason === 'string' && status.reason && status.state !== 'failed') return status.reason
  const result = status.result
  if (result && typeof result === 'object') {
    const text = result.lastError || result.reason || result.message || result.name
    if (typeof text === 'string' && text) return text
  }
  if (typeof result === 'string') return result
  if (status.state === 'failed' && typeof status.reason === 'string') return status.reason
  return ''
}

function failureHint(state, detail) {
  const table = {
    connecting: 'still connecting',
    reconnecting: 'reconnecting',
    'waiting-credentials': 'missing credentials',
    'waiting-authorization': 'waiting for OAuth authorization',
    closed: 'connection closed',
    inactive: 'server is not registered',
    unmanaged: 'no live instance is attached to this entry',
    unknown: 'unknown state',
    failed: typeof detail === 'string' && detail ? detail : 'connection failed',
  }
  return table[state] || state
}

/* ---------------------------------------------------------- skills model -- */

const PROJECT_SOURCES = new Set(['project-dsh', 'project-agents'])
const GLOBAL_SOURCES = new Set(['user-dsh', 'user-agents', 'bundled', 'custom'])

function skillRootsFor(cwd) {
  const roots = [path.join(dshHome(), 'skills'), path.join(agentsHome(), 'skills')]
  if (cwd) {
    roots.push(path.join(cwd, '.dsh', 'skills'), path.join(cwd, '.agents', 'skills'))
  }
  return roots
}

function isSkillRootDir(dir) {
  const normalized = path.resolve(dir)
  const homeRoots = [path.join(dshHome(), 'skills'), path.join(agentsHome(), 'skills')]
  for (const root of homeRoots) if (isInside(normalized, path.resolve(root))) return true
  // `<project>/.dsh/skills` and `<project>/.agents/skills` for any project, not only cwd.
  return /[\\/]\.(dsh|agents)[\\/]skills([\\/]|$)/i.test(normalized) ||
    /[\\/]\.(dsh|agents)[\\/]skills[\\/]/i.test(normalized + path.sep)
}

function assertManageable(file, cwd) {
  const resolved = path.resolve(file)
  if (!existsSync(resolved)) {
    throw new Error(`路径不存在：${file}`)
  }
  const skillDir = skillLayout(resolved).dir
  const roots = skillRootsFor(cwd)
  const ok = roots.some((root) => isInside(resolved, path.resolve(root))) || isSkillRootDir(skillDir)
  if (!ok) {
    throw new Error(`拒绝操作：${resolved} 不在受管的 skills 目录内`)
  }
  return resolved
}

/** A skill is either `<dir>/<name>/SKILL.md` or `<dir>/<name>.md`. */
function skillLayout(filePath) {
  const base = path.basename(filePath)
  if (/^skill\.md$/i.test(base)) {
    const dir = path.dirname(filePath)
    return { kind: 'dir', dir, name: path.basename(dir) }
  }
  return { kind: 'file', dir: path.dirname(filePath), name: base.replace(/\.md$/i, '') }
}

function splitFrontmatter(text) {
  const source = text.replace(/\r\n?/g, '\n')
  const lines = source.split("\n")
  if (lines.length === 0 || lines[0].trim() !== "---") {
    return { frontmatter: {}, body: text }
  }
  let closeAt = -1
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") { closeAt = i; break }
  }
  if (closeAt < 0) return { frontmatter: {}, body: text }
  const frontmatter = {}
  for (const line of lines.slice(1, closeAt)) {
    const sep = line.indexOf(":")
    if (sep <= 0) continue
    const key = line.slice(0, sep).trim()
    let value = line.slice(sep + 1).trim()
    if (!key || value === "") continue
    const first = value.charAt(0)
    const last = value.charAt(value.length - 1)
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      value = value.slice(1, -1)
    }
    frontmatter[key] = value
  }
  const body = lines.slice(closeAt + 1).join("\n")
  return { frontmatter, body }
}

async function moveSkill(filePath, nextName, copy) {
  const layout = skillLayout(filePath)
  if (!SKILL_NAME_RE.test(nextName)) {
    throw new Error('技能名必须是小写 kebab-case（a-z、0-9、连字符）')
  }
  // A directory skill moves as a whole directory; a flat skill moves as one file.
  const source = layout.kind === 'dir' ? layout.dir : filePath
  const target = layout.kind === 'dir'
    ? path.join(path.dirname(layout.dir), nextName)
    : path.join(layout.dir, `${nextName}.md`)
  if (!copy && path.resolve(target) === path.resolve(source)) return filePath
  if (existsSync(target)) throw new Error(`目标已存在：${target}`)
  if (copy) {
    await fs.cp(source, target, { recursive: true })
  } else {
    await fs.rename(source, target)
  }
  // Keep the frontmatter `name:` in sync so the skill keeps resolving by name.
  const manifest = layout.kind === 'dir' ? path.join(target, 'SKILL.md') : target
  try {
    const text = await fs.readFile(manifest, 'utf8')
    const updated = text.replace(/^(---\r?\n)([\s\S]*?)(\r?\n---)/, (whole, open, body, close) => {
      if (/^name\s*:/m.test(body)) {
        return open + body.replace(/^name\s*:.*$/m, `name: ${nextName}`) + close
      }
      return `${open}name: ${nextName}\n${body}${close}`
    })
    if (updated !== text) await fs.writeFile(manifest, updated, 'utf8')
  } catch {
    /* a skill without readable frontmatter still moved correctly */
  }
  return target
}

/* ------------------------------------------------------------------- api -- */

function sendJson(res, code, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function readBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > 4 * 1024 * 1024) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text.trim()) return {}
  return JSON.parse(text)
}

/* ----------------------------------------------------------------- apply -- */

export const name = NAME

export const inject = ['webServer', 'connection']

export function apply(ctx, config = {}) {
  const log = (...args) => {
    try {
      ctx.logger?.info?.('[mcp-skills-manager]', ...args)
    } catch {
      /* logger is optional */
    }
  }
  log('host half starting', config)
  /** 本实例的标记，用来区分符号袋里哪些条目属于自己。 */
  const instanceId = Symbol('instance')

  const disposers = new Map()
  /** preset id → { signature, dispose, failed? }，真正存储在跨实例的符号袋里。 */
  const projectPresets = presetBag()

  // Web routes are a composition-level contract: registering the same prefix twice
  // throws. Reloading this plugin during development leaves the previous owner's
  // route behind, so reclaim it before registering.
  reclaimRoute(API_PREFIX)

  async function disposeAll() {
    // preset 在插件卸载时必须注销完成再返回，否则注册表里会留下悬空定义，
    // 下次加载重新注册同名 preset 会被 "Duplicate agent preset" 拒绝。
    const pending = []
    for (const [presetId, record] of projectPresets) {
      projectPresets.delete(presetId)
      pending.push(
        Promise.resolve()
          .then(() => record.dispose())
          .catch((error) => log('preset dispose failed', presetId, String(error?.message || error))),
      )
    }
    await Promise.all(pending)
    for (const dispose of disposers.values()) {
      try {
        dispose()
      } catch {
        /* ignore */
      }
    }
    disposers.clear()
  }

  /** Unwrap Cordis service proxies down to the plain implementation object. */
  function rawOf(value) {
    let current = value
    for (let depth = 0; depth < 8; depth += 1) {
      if (current === null || typeof current !== 'object') return current
      let original
      try {
        original = Reflect.get(current, Symbol.for('cordis.original'))
      } catch {
        return current
      }
      if (original === null || typeof original !== 'object' || original === current) return current
      current = original
    }
    return current
  }

  /**
   * Web routes are a composition-level contract: registering the same prefix twice
   * throws. A reload of this entry leaves the previous owner's route in place, so the
   * next activation has to drop it before registering again.
   */
  function reclaimRoute(prefix) {
    const server = safeGet('webServer')
    if (!server) return
    const bagSymbol = Symbol.for('dsh-mcp-skills-manager.managed-routes')
    const candidates = [server, rawOf(server)]

    for (const owner of candidates) {
      if (!owner || typeof owner !== 'object') continue
      let bag
      try {
        bag = owner[bagSymbol]
      } catch {
        bag = undefined
      }
      if (bag instanceof Map && typeof bag.get(prefix) === 'function') {
        const owned = bag.get(prefix)
        bag.delete(prefix)
        try {
          owned()
        } catch {
          /* ignore */
        }
      }
      for (const key of ['exact', 'prefixes']) {
        let table
        try {
          table = Reflect.get(owner, key)
        } catch {
          continue
        }
        if (table instanceof Map && table.has(prefix)) table.delete(prefix)
      }
    }
  }

  /** Remember the prefix route so a later activation can reclaim it. */
  function rememberRoute(prefix, dispose) {
    const server = safeGet('webServer')
    const owner = rawOf(server)
    if (!owner || typeof owner !== 'object') return
    try {
      const bagSymbol = Symbol.for('dsh-mcp-skills-manager.managed-routes')
      const bag = owner[bagSymbol] instanceof Map ? owner[bagSymbol] : (owner[bagSymbol] = new Map())
      bag.set(prefix, dispose)
    } catch {
      /* ignore */
    }
  }

  const mcpManager = () => {
    try {
      return ctx.get('mcpManager')
    } catch {
      return undefined
    }
  }

  const profileHome = () => {
    try {
      return ctx.get('profileContext')?.home
    } catch {
      return undefined
    }
  }

  const settingsService = () => {
    try {
      const service = ctx.get('settings')
      return service && typeof service === 'object' ? service : undefined
    } catch {
      return undefined
    }
  }

  /**
   * DSH 0.3 起，全局 MCP 由 `mcp-manager` 行的 `config.servers` 管理，
   * 设置通道是 profile 级 `Settings` 服务（命名空间 "mcp-manager"）。
   * describe() 不传 redactSecrets 时返回完整值，供插件做无损读取/回写。
   */
  function managerSettings() {
    const settings = settingsService()
    if (!settings || typeof settings.describe !== 'function') return undefined
    try {
      const list = settings.describe()
      if (!Array.isArray(list)) return undefined
      return list.find((item) => item && item.ns === 'mcp-manager')
        || list.find((item) => item && typeof item.ns === 'string'
          && item.ns.endsWith('/mcp-manager')
          && item.value && typeof item.value === 'object'
          && item.value.servers && typeof item.value.servers === 'object')
    } catch (error) {
      log('settings.describe failed', String(error?.message || error))
      return undefined
    }
  }

  function managerConfigMap() {
    const servers = managerSettings()?.value?.servers
    return servers && typeof servers === 'object' && !Array.isArray(servers) ? servers : null
  }

  function managerRawEntry(name) {
    const map = managerConfigMap()
    return map && map[name] && typeof map[name] === 'object' ? map[name] : undefined
  }

  async function legacyGlobalRow(name) {
    if (!name) return undefined
    try {
      const { mcpRows } = await readGlobalRows()
      return mcpRows.find((row) => serverNameOf(row) === name)
    } catch {
      return undefined
    }
  }

  async function saveManagedGlobal(serverName, entry, originalName) {
    const settings = settingsService()
    if (!settings || typeof settings.mutate !== 'function') {
      throw new Error('当前 DSH 未提供 settings 服务，无法写入 mcp-manager 托管配置')
    }
    const existing = originalName ? managerRawEntry(originalName) : managerRawEntry(serverName)
    const merged = mergeWithExisting(entry, existing)
    merged.name = serverName
    const ops = []
    if (originalName && originalName !== serverName) {
      ops.push({ op: 'unset', path: ['servers', originalName] })
    }
    ops.push({
      op: 'set',
      path: ['servers', serverName],
      value: configFromEntry(merged, { managed: true }),
    })
    await settings.mutate('mcp-manager', ops)
  }

  async function writeManagedEntry(name, rawEntry) {
    const settings = settingsService()
    if (!settings || typeof settings.mutate !== 'function') {
      throw new Error('当前 DSH 未提供 settings 服务，无法写入 mcp-manager 托管配置')
    }
    const entry = normalizeEntry({ ...(rawEntry || {}), name })
    await settings.mutate('mcp-manager', [{
      op: 'set',
      path: ['servers', name],
      value: configFromEntry(entry, { managed: true }),
    }])
  }

  async function loadStore() {
    const raw = await readJson(storePath(), { projects: [] })
    if (!Array.isArray(raw?.projects)) throw new Error(`项目配置格式无效，未覆盖原文件：${storePath()}`)
    return raw
  }

  async function saveStore(store) {
    await writeJsonAtomic(storePath(), store)
  }


  /**
   * 项目级 MCP 走「每个项目一个 agent preset」实现真隔离。
   *
   * 早期实现把这些服务器 register() 到全局 ctx.mcpManager，只是给名字加了项目
   * 哈希前缀——工具仍然对每个项目可见，等于换个花样的全局配置。DSH 真正的隔离
   * 单位是 agent preset 作用域：preset 里声明的 mcp-client 行只对绑定该 preset
   * 的会话可见。于是这里为每个有服务器的项目维护一个 preset，
   * id 固定为 PRESET_PREFIX + 项目 id。
   *
   * preset 的 plugins 以标准 preset 为底（保证会话照常具备读写文件、跑命令等
   * 能力），再追加该项目的 mcp-client 行。任何一处变化都会重新注册：注册表要求
   * 同 id 只能存在一个定义，所以先注销旧的再注册新的。
   */
  async function syncLive() {
    const registry = presetRegistry()
    const store = await loadStore()
    const wanted = new Map()

    for (const project of store.projects) {
      if (project.enabled === false) continue
      const overrides = project.servers || []
      const servers = overrides.filter((server) => !server.excluded && !server.inherit && server.enabled !== false)
      const masked = overrides.filter((server) => server.excluded || server.enabled === false).map((server) => server.name)
      if (servers.length === 0 && masked.length === 0) continue
      wanted.set(presetIdFor(project.id), { project, servers, masked })
    }

    // 注销已经不该存在的 preset（项目被删、被停用或服务器全部移除）。
    for (const [presetId, record] of projectPresets) {
      if (wanted.has(presetId)) continue
      projectPresets.delete(presetId)
      try {
        await record.dispose()
      } catch (error) {
        log('preset dispose failed', presetId, String(error?.message || error))
      }
    }

    if (!registry || typeof registry.register !== 'function') {
      if (wanted.size > 0) log('agentPresets unavailable; project servers stay declared only')
      return
    }

    for (const [presetId, { project, servers, masked }] of wanted) {
      const signature = JSON.stringify({ servers, masked })
      const existing = projectPresets.get(presetId)
      if (existing && !existing.failed && existing.signature === signature) continue
      if (existing) {
        projectPresets.delete(presetId)
        try {
          await existing.dispose()
        } catch (error) {
          log('preset reprovision failed', presetId, String(error?.message || error))
        }
      }
      try {
        const definition = await buildProjectPreset(project, servers, masked)
        let dispose
        try {
          dispose = await registry.register(definition)
        } catch (error) {
          // 热重载留下的孤儿定义会让 register 报 Duplicate，清掉后重试一次。
          const duplicate = String(error?.message || error).includes('Duplicate agent preset')
          if (!duplicate || !(await forceDropPreset(presetId))) throw error
          dispose = await registry.register(definition)
        }
        projectPresets.set(presetId, { signature, dispose, owner: instanceId })
        markWarming(presetId)
        // DSH 0.3 起 register() 不再因 preset 内某一行挂载失败而 reject：
        // 失败被记录在注册表诊断的 broken 字段里，注册调用本身仍会成功返回。
        // 这里主动读一次诊断，把失败呈现为可重试的 preset 错误，而不是假装就绪。
        const diagnostics = await readPresetDiagnostics()
        const row = diagnostics?.get(presetId)
        if (row?.broken) {
          projectPresets.delete(presetId)
          try {
            await dispose()
          } catch {
            /* ignore */
          }
          throw new Error(String(row.broken))
        }
      } catch (error) {
        log('preset register failed', presetId, String(error?.message || error))
        // 保留一条失败记录，让界面能显示诊断而不是静默消失。
        projectPresets.set(presetId, { signature, dispose: async () => {}, failed: String(error?.message || error), owner: instanceId })
      }
    }
  }

  /* -- state -------------------------------------------------------------- */

  async function readGlobalRows() {
    const file = homePatchPath()
    const text = await readPatchText(file)
    if (text === undefined) return { file, rows: [], mcpRows: [] }
    const doc = tolerantParse(normalizeNewlines(text))
    const rows = doc === undefined ? [] : doc
    const mcpRows = rows.filter((row) => row.name === MCP_CLIENT_PKG)
    return { file, rows, mcpRows }
  }

  async function collectProjects(cwd) {
    const store = await loadStore()
    const projects = [...(store.projects || [])]
    const seen = new Set(projects.map((p) => path.resolve(p.root)))
    const roots = []
    if (cwd) roots.push(cwd)
    try {
      const registry = ctx.get('workspaceRegistry')
      const list = registry && typeof registry.list === 'function' ? await registry.list() : []
      for (const item of list || []) {
        const root = item?.root || item?.path || item?.cwd
        if (typeof root === 'string') roots.push(root)
      }
    } catch {
      /* registry is optional */
    }
    for (const root of roots) {
      if (!root) continue
      const resolved = path.resolve(root)
      if (seen.has(resolved)) continue
      seen.add(resolved)
      projects.push({
        id: `${slugify(path.basename(resolved)) || 'project'}-${shortHash(resolved)}`,
        name: path.basename(resolved) || resolved,
        root: resolved,
        enabled: true,
        servers: [],
        discovered: true,
      })
    }
    return projects
  }

  /**
   * skill-filesystem 只在 agent preset 的作用域里注册，根上下文看不到它。
   * 官方 sessionSkillCatalog 的做法是：先 acquireScope 拿到 scope key，
   * 再把这个 key 传给 ctx.skills.list()，让注册表沿作用域链合并各层。
   */
  async function listSkillsEverywhere(cwd) {
    const seen = new Map()
    const registry = safeGet('skills')
    if (!registry || typeof registry.list !== 'function') {
      throw new Error('skills 服务不可用：当前组合未挂载 @deepseek-ai/dsh-skill')
    }

    const views = [{ label: 'host', scope: undefined }]
    const presets = safeGet('agentPresets')
    const leases = []
    if (presets && typeof presets.list === 'function' && typeof presets.acquireScope === 'function') {
      let roster = []
      try {
        roster = await presets.list()
      } catch (error) {
        log('agentPresets.list failed', String(error?.message || error))
      }
      for (const preset of roster || []) {
        const id = preset && (preset.id || preset.name)
        if (!id) continue
        try {
          const lease = await presets.acquireScope(id)
          leases.push({ id, lease })
          views.push({ label: String(id), scope: lease.key })
        } catch (error) {
          log('acquireScope failed', String(id), String(error?.message || error))
        }
      }
    }

    try {
      for (const view of views) {
        let list = []
        try {
          list = await registry.list(view.scope === undefined ? { cwd } : { cwd, scope: view.scope })
        } catch (error) {
          log('skills.list failed', view.label, String(error?.message || error))
          continue
        }
        for (const item of list) {
          if (!item || typeof item.path !== 'string' || !item.path) continue
          const key = String(item.name) + '::' + item.path
          if (!seen.has(key)) seen.set(key, item)
        }
      }
    } finally {
      for (const { lease } of leases.reverse()) {
        try {
          await lease?.[Symbol.asyncDispose]?.()
        } catch {
          /* 释放失败不影响结果 */
        }
      }
    }
    return [...seen.values()]
  }

  /** Cordis 里服务既可 ctx.get(name) 也可 ctx[name]，两种都试一遍更稳。 */
  /** 取（或创建）跨实例共享的 preset 句柄袋。 */
  function presetBag() {
    let bag = globalThis[presetBagSymbol]
    if (!(bag instanceof Map)) {
      bag = new Map()
      globalThis[presetBagSymbol] = bag
    }
    return bag
  }

  /**
   * 强制移除注册表里的一条 preset 定义。
   *
   * 这是热重载的兜底路径：旧插件实例可能根本没留下注销函数（比如老版本代码、
   * 或注册中途抛错），此时 definitions 里的记录没有任何句柄能清掉，新实例注册
   * 同名 preset 会被拒绝。AgentPresetRegistry 把 definitions 作为普通实例字段
   * 暴露，因此这里可以直接操作；失败时静默返回 false，交给调用方报错。
   */
  async function forceDropPreset(presetId) {
    const registry = presetRegistry()
    const definitions = registry && registry.definitions
    if (!definitions || typeof definitions.delete !== 'function') return false
    const record = definitions.get(presetId)
    if (record === undefined) return false
    definitions.delete(presetId)
    // 尽力回收它挂载的 generation，避免作用域泄漏。
    try {
      if (record.generation !== undefined) {
        record.generation.retired = true
        if (typeof registry.collect === 'function') await registry.collect(record.generation)
      }
    } catch (error) {
      log('preset collect failed', presetId, String(error?.message || error))
    }
    return true
  }

  /**
   * 回收上一个插件实例遗留的 preset 定义。
   *
   * 只有注销函数仍然可用时才可能成功：热重载后注册表里的旧定义还在，
   * 但新实例没有任何句柄。这里也把本实例自己的条目跳过，避免误伤。
   */
  async function reclaimPresets() {
    const bag = presetBag()
    const pending = []
    for (const [presetId, record] of bag) {
      if (record && record.owner === instanceId) continue
      bag.delete(presetId)
      if (!record || typeof record.dispose !== 'function') continue
      pending.push(
        Promise.resolve()
          .then(() => record.dispose())
          .catch((error) => log('preset reclaim failed', presetId, String(error?.message || error))),
      )
    }
    if (pending.length > 0) await Promise.all(pending)
  }

  /** agent preset 注册表；项目级 MCP 的真隔离靠它。 */
  function presetRegistry() {
    const registry = safeGet('agentPresets')
    return registry && typeof registry.register === 'function' ? registry : undefined
  }

  /** 项目 → preset id。项目 id 已由 registerProject() 归一化，可直接拼进 id。 */
  function presetIdFor(projectId) {
    return PRESET_PREFIX + String(projectId)
  }

  /**
   * 基础 preset 的 plugins，用于拼项目 preset。
   *
   * 优先读实时注册表里 standard 的定义，这样 DSH 升级后新增的行会自动带上；
   * 读不到时回落到随包附带的快照，保证插件单独可用。
   */
  let basePluginsCache

  async function basePresetPlugins() {
    if (basePluginsCache !== undefined) return basePluginsCache

    // 优先读打包内快照：它与 DSH 自带的 standard preset 逐行一致，
    // 且能保留 !!js 表达式与注释结构。readDocument() 虽然也能拿到，
    // 但那条路径要经过 dump/parse 往返，容易丢默认值。
    for (const candidate of baseSnapshotCandidates()) {
      try {
        if (!existsSync(candidate)) continue
        const text = await fs.readFile(candidate, "utf8")
        const rows = parsePatchRows(text)
        for (const row of rows) {
          const config = row && row.config
          if (!config || !Array.isArray(config.plugins)) continue
          const plugins = rowsToPlugins(config.plugins)
          if (plugins.length > 0) {
            basePluginsCache = plugins
            return basePluginsCache
          }
        }
      } catch (error) {
        log("read base snapshot failed", candidate, String(error?.message || error))
      }
    }

    basePluginsCache = fallbackBasePlugins()
    return basePluginsCache
  }

  /** 基础 preset 快照的候选路径：包内自带优先，其次 DSH 安装目录。 */
  function baseSnapshotCandidates() {
    const here = fileURLToPath(new URL(".", import.meta.url))
    const local = path.join(here, "..", "assets", "standard.patch.yml")
    const out = [local]
    const dsh = process.env.DSH_INSTALL_DIR
    if (dsh) {
      out.push(path.join(dsh, "node_modules", "@deepseek-ai", "dsh-web-app", "presets", "standard.patch.yml"))
    }
    return out
  }
  /** readDocument() 返回的是 YAML 行列表，转成 PresetDefinition.plugins 的普通对象。 */
  function rowsToPlugins(rows) {
    const out = []
    for (const row of rows || []) {
      if (!row || typeof row !== 'object' || typeof row.name !== 'string') continue
      const plugin = { name: row.name }
      if (typeof row.id === 'string' && row.id !== '') plugin.id = row.id
      if (row.group === true) {
        plugin.group = true
        if (row.config !== undefined) plugin.config = rowsToPlugins(row.config)
        if (row.isolate !== undefined) plugin.isolate = row.isolate
      } else if (row.config !== undefined) {
        plugin.config = row.config
      }
      if (row.disabled !== undefined) {
        plugin.disabled = toJsExpr(row.disabled)
      }
      out.push(plugin)
    }
    return out
  }

  /**
   * 统一成 Loader 期望的 { __jsExpr } 形状；字符串仍按表达式包装以兼容旧调用方。
   * 两者的区别很关键：字符串会被当成字面真值，让这一行永远处于禁用状态。
   */
  function toJsExpr(value) {
    if (value && typeof value === 'object' && '__jsExpr' in value) return value
    if (typeof value === 'boolean') return value
    if (typeof value === 'string') return { __jsExpr: value }
    return Boolean(value)
  }

  function projectConnectionConfig(name, source) {
    const entry = normalizeEntry(source)
    entry.name = name
    return configFromEntry(entry)
  }

  /** 项目 preset 的完整定义：标准能力 + 该项目的 MCP 行。 */
  async function buildProjectPreset(project, servers, masked) {
    const base = await basePresetPlugins()
    const plugins = base.map(clonePlugin)
    if (masked.length > 0) plugins.push({
      id: 'project-mcp-mask', name: PROJECT_MASK_PKG, config: { servers: masked },
    })
    for (const server of servers) {
      plugins.push({
        id: 'mcp-' + server.name,
        name: MCP_CLIENT_PKG,
        config: projectConnectionConfig(server.name, server),
      })
    }
    return {
      id: presetIdFor(project.id),
      name: project.name + ' (MCP)',
      description: 'MCP servers declared for ' + project.root,
      plugins,
    }
  }

  /** 深拷贝一个 plugin 行，避免多个 preset 共享同一份 config 对象。 */
  function clonePlugin(plugin) {
    const copy = { name: plugin.name }
    if (plugin.id !== undefined) copy.id = plugin.id
    if (plugin.group !== undefined) copy.group = plugin.group
    if (plugin.isolate !== undefined) copy.isolate = plugin.isolate
    if (plugin.config !== undefined) copy.config = cloneValue(plugin.config)
    if (plugin.disabled !== undefined) copy.disabled = cloneValue(plugin.disabled)
    return copy
  }

  function cloneValue(value) {
    if (Array.isArray(value)) return value.map(cloneValue)
    if (value && typeof value === 'object') {
      const out = {}
      for (const [key, inner] of Object.entries(value)) out[key] = cloneValue(inner)
      return out
    }
    return value
  }

  /** agentPresets 读不到时的回退定义，与 DSH 自带 standard preset 等价。 */
  function fallbackBasePlugins() {
    // 回退表直接读取本包随附的最新版 standard.patch.yml，避免上游每新增一行
    // 基础工具都要在这里再手工抄一遍；内联表只在资源文件异常时兜底。
    try {
      const bundled = readFileSync(fileURLToPath(new URL('../assets/standard.patch.yml', import.meta.url)), 'utf8')
      const presetRow = parsePatchRows(normalizeNewlines(bundled))
        .find((row) => row.name === '@deepseek-ai/dsh-agent-preset')
      if (Array.isArray(presetRow?.config?.plugins)) return rowsToPlugins(presetRow.config.plugins)
    } catch (error) {
      log('bundled standard preset unreadable', String(error?.message || error))
    }
    return [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'You are a coding agent powered by the {{model}} model.' } },
      { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
      { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
      { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: { __jsExpr: "process.platform === 'win32'" } },
      { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', disabled: { __jsExpr: "process.platform !== 'win32'" } },
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
      { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
      { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' },
      { id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' },
      {
        id: 'skill-filesystem',
        name: '@deepseek-ai/dsh-skill-filesystem',
        config: {
          customSkillDirs: [{ __jsExpr: "process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:path').dirname(process.getBuiltinModule('node:module').createRequire(baseUrl).resolve('@deepseek-ai/dsh-agent-preset/package.json')), 'skills')" }],
        },
      },
      { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
      { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
      { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
      { id: 'plan-mode', name: '@deepseek-ai/dsh-plan-mode' },
      { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
      { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
      { id: 'tool-result-pruner', name: '@deepseek-ai/dsh-compaction-tool-result-pruner' },
      { id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control' },
      { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent' },
      { id: 'workflow-ptc', name: '@deepseek-ai/dsh-workflow-ptc' },
      { id: 'tool-workflow', name: '@deepseek-ai/dsh-tool-workflow' },
      { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
      { id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: { allowParallelInProgress: true } },
      { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { fetch: true, searchTimeoutMs: 60000 } },
      { id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' },
      { id: 'present', name: '@deepseek-ai/dsh-tool-present' },
      { id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' },
      { id: 'tool-plugin-manager', name: '@deepseek-ai/dsh-plugin-manager/tools', disabled: { __jsExpr: "!ctx.get('profileContext')" } },
      { id: 'tool-plugin-market', name: '@deepseek-ai/dsh-plugin-market/tools', disabled: true },
    ]
  }

  async function readPresetDiagnostics() {
    const registry = presetRegistry()
    const next = new Map()
    if (typeof registry?.list !== 'function') return null
    try {
      for (const preset of await registry.list()) {
        if (preset && typeof preset.id === 'string' && preset.id.startsWith(PRESET_PREFIX)) {
          next.set(preset.id, preset)
        }
      }
      return next
    } catch (error) {
      log('preset list failed', String(error?.message || error))
      return null
    }
  }

  /** Read live clients from this exact preset revision, not its inherited tool registry. */
  async function readProjectConnections(presetId, servers) {
    const statuses = new Map()
    const registry = presetRegistry()
    if (!servers.length || typeof registry?.acquireScope !== 'function') return statuses
    let lease
    try {
      lease = await registry.acquireScope(presetId)
      // The lease is public; the mounted Loader tree is currently the only way
      // to reach the owning Fiber and its exact module (including after HMR).
      const mount = rawOf(registry).generations?.get(lease.key)?.mount
      if (mount?.presetId !== presetId) return statuses
      for (const server of servers) {
        const { name } = server
        try {
          const entry = mount.tree.resolve('mcp-' + name)
          if (entry.options.name !== MCP_CLIENT_PKG || !entry.fiber) continue
          // Saving can update the store before the previous preset is retired.
          const mounted = entry.options.config
          if (mounted?.serverName !== name || !isDeepStrictEqual(
            projectConnectionConfig(name, mounted), projectConnectionConfig(name, server),
          )) continue
          // 旧版 mcp-client 会向模块命名空间暴露 connectionStatusOf，能拿到完整
          // 状态；DSH 0.3 不再导出它，退化为按该 preset 作用域内可见的
          // mcp__<server>__ 工具数量判断是否已带出工具（零工具时为 unknown）。
          let handle
          try {
            handle = entry.moduleNamespace?.connectionStatusOf?.(entry.fiber)
              || entry.moduleNamespace?.connectionStatusIn?.(entry.fiber)
          } catch {
            handle = undefined
          }
          const current = typeof handle?.current === 'function' ? handle.current() : undefined
          if (current) {
            statuses.set(name, current)
            continue
          }
          const presetTools = safeGet('tools')
          let definitions = []
          if (typeof presetTools?.getAll === 'function') definitions = presetTools.getAll(lease.key) || []
          else if (typeof presetTools?.definitions === 'function') definitions = presetTools.definitions() || []
          const prefix = 'mcp__' + name + '__'
          let toolCount = 0
          for (const definition of definitions) {
            if (String(definition?.name || '').startsWith(prefix)) toolCount += 1
          }
          if (toolCount > 0) statuses.set(name, { state: 'connected', toolCount })
        } catch (error) {
          log('project MCP status unavailable', presetId, name, String(error?.message || error))
        }
      }
    } catch (error) {
      log('project preset scope unavailable', presetId, String(error?.message || error))
    } finally {
      try {
        await lease?.[Symbol.asyncDispose]?.()
      } catch (error) {
        log('project preset scope release failed', presetId, String(error?.message || error))
      }
    }
    return statuses
  }

  function presetStatusFor(projectId, serverEnabled, projectEnabled, preset, live) {
    if (projectEnabled === false) {
      return { state: 'disabled', configured: true, tools: 0, reason: 'project-disabled' }
    }
    if (serverEnabled === false) {
      return { state: 'disabled', configured: true, tools: 0 }
    }
    if (!presetRegistry()) {
      // 没有 agentPresets 时项目级隔离不可能实现，等多久都不会好。
      return {
        state: 'failed',
        configured: true,
        tools: 0,
        rawState: 'no-registry',
        reason: 'agent preset registry unavailable',
      }
    }
    const presetId = presetIdFor(projectId)
    const record = projectPresets.get(presetId)
    if (record && record.failed) {
      return { state: 'failed', configured: true, tools: 0, rawState: 'preset-error', reason: record.failed }
    }
    if (preset === null) {
      return { state: 'unknown', configured: true, rawState: 'status-unavailable', preset: presetId }
    }
    if (!preset) {
      if (warmingFor(presetId)) {
        return { state: 'warming', configured: true, tools: 0, rawState: 'provisioning' }
      }
      return {
        state: 'failed',
        configured: true,
        tools: 0,
        rawState: 'not-provisioned',
        reason: 'preset not registered',
      }
    }
    if (preset.broken) {
      return { state: 'failed', configured: true, tools: 0, rawState: 'preset-broken', reason: String(preset.broken) }
    }
    warmSince.delete(presetId)
    const rawState = live?.state ?? 'status-unavailable'
    const common = { configured: true, rawState, preset: presetId }
    if (rawState === 'connected') {
      return { ...common, state: 'connected', tools: live.toolCount, connectedAt: live.connectedAt }
    }
    const error = live?.lastError || live?.reason || undefined
    if (rawState === 'connecting' || rawState === 'reconnecting') return { ...common, state: 'warming', error }
    if (rawState === 'failed' || rawState === 'closed' || rawState === 'waiting-credentials' || rawState === 'waiting-authorization') {
      return { ...common, state: 'failed', error }
    }
    return { ...common, state: 'unknown' }
  }

  function safeGet(key) {
    try {
      const found = ctx.get(key)
      if (found) return found
    } catch {
      /* 未注入该服务 */
    }
    try {
      return ctx[key]
    } catch {
      return undefined
    }
  }

  /** 从 ctx.tools 里按 mcp__<server>__ 前缀统计每个 MCP 服务器当前注册的工具数。 */
  function countToolsByServer() {
    const counts = new Map()
    const tools = safeGet('tools')
    if (!tools) return counts
    const list = typeof tools.getAll === 'function'
      ? () => tools.getAll()
      : (typeof tools.definitions === 'function' ? () => tools.definitions() : null)
    if (!list) return counts
    let definitions = []
    try {
      definitions = list() || []
    } catch (error) {
      log('tools listing failed', String(error?.message || error))
      return counts
    }
    for (const definition of definitions) {
      const toolName = String(definition?.name || '')
      if (!toolName.startsWith('mcp__')) continue
      const rest = toolName.slice(5)
      const split = rest.indexOf('__')
      if (split <= 0) continue
      const server = rest.slice(0, split)
      counts.set(server, (counts.get(server) || 0) + 1)
    }
    return counts
  }

  function resolveCwd(query) {
    return query.get('cwd') || (() => {
      try {
        return ctx.get('workingDirectory')?.get?.() || process.cwd()
      } catch {
        return process.cwd()
      }
    })()
  }

  async function collectSkills(cwd) {
    let skills = []
    let skillsError
    try {
      const list = await listSkillsEverywhere(cwd)
      skills = list
        .filter((item) => typeof item.path === 'string' && item.path)
        .map((item) => {
          const filePath = item.path
          const layout = skillLayout(filePath)
          return {
            name: item.name,
            description: item.description || '',
            whenToUse: item.whenToUse || '',
            source: item.source,
            provider: item.provider,
            path: filePath,
            dir: layout.dir,
            kind: layout.kind,
            scope: PROJECT_SOURCES.has(item.source) ? 'project' : GLOBAL_SOURCES.has(item.source) ? 'global' : 'other',
            invocation: item.invocation || { modelInvocable: true, userInvocable: true },
            editable: true,
          }
        })
        .sort((a, b) => a.scope.localeCompare(b.scope) || a.name.localeCompare(b.name))
    } catch (error) {
      skillsError = String(error?.message || error)
    }
    return { skills, skillsError }
  }

  // MCP 条目和项目列表。/state 与轮询用的 /mcp/status 共用这一段，
  // 后者不重建技能目录，轮询代价才够低。
  async function collectMcp(cwd) {
    const presetDiagnostics = await readPresetDiagnostics()
    const manager = mcpManager()
    let views = []
    try {
      views = manager ? manager.list() : []
    } catch (error) {
      views = []
      log('mcp list failed', String(error?.message || error))
    }
    const byName = new Map(views.map((view) => [view.name, view]))
    const managerConfigured = managerConfigMap() || {}

    // mcp-client 直接挂载的服务器不经过 mcpManager，其状态只能由已注册的
    // mcp__<server>__* 工具反推：有工具即已连接，否则视为未连接。
    const toolCounts = countToolsByServer()


    const globals = []
    let mcpError
    try {
      const { file, mcpRows } = await readGlobalRows()
      for (const row of mcpRows) {
        const serverName = serverNameOf(row)
        globals.push({
          id: row.id,
          name: serverName,
          scope: 'global',
          ...normalizeEntry(row.config || {}),
          // 必须放在 normalizeEntry 之后：它自带 enabled 默认值，会覆盖前面的判断。
          enabled: row.disabled !== true,
          status: statusOf(byName.get(serverName), toolCounts.get(serverName) || 0, row.disabled !== true, serverName),
          origin: 'patch',
          file,
        })
      }
      for (const view of views) {
        if (globals.some((item) => item.name === view.name)) continue
        if (!view.configured) continue
        const raw = managerConfigured[view.name] && typeof managerConfigured[view.name] === 'object'
          ? managerConfigured[view.name]
          : null
        const enabled = raw ? raw.enabled !== false : view.status?.state !== 'disabled'
        globals.push({
          ...normalizeEntry(raw || {}),
          id: view.name,
          name: view.name,
          scope: 'global',
          enabled,
          status: statusOf(view, toolCounts.get(view.name) || 0, enabled, view.name),
          origin: 'mcp-manager',
          file: undefined,
        })
      }
    } catch (error) {
      mcpError = String(error?.message || error)
    }

    const projects = await collectProjects(cwd)
    const projectServers = []
    const userServers = new Map(globals.map((server) => [server.name, server]))
    for (const project of projects) {
      const presetId = presetIdFor(project.id)
      const preset = presetDiagnostics === null ? null : presetDiagnostics.get(presetId)
      const overrides = new Map((project.servers || []).map((server) => [server.name, server]))
      const live = project.enabled !== false && preset && !preset.broken
        ? await readProjectConnections(presetId, [...overrides.values()].filter((server) =>
          !server.excluded && !server.inherit && server.enabled !== false))
        : new Map()
      for (const name of new Set([...userServers.keys(), ...overrides.keys()])) {
        const baseline = userServers.get(name)
        const override = overrides.get(name)
        if (override?.excluded || (!baseline && override?.inherit)) continue
        const inherited = !override || override.inherit === true
        const server = inherited ? baseline : override
        const enabled = inherited ? baseline.enabled && override?.enabled !== false : server.enabled !== false
        projectServers.push({
          ...normalizeEntry(server),
          id: project.id + ':' + name,
          name,
          scope: 'project',
          projectId: project.id,
          projectName: project.name,
          projectRoot: project.root,
          projectEnabled: project.enabled !== false,
          enabled,
          inherited,
          editable: !inherited || baseline.origin === 'patch',
          status: inherited && enabled ? baseline.status
            : presetStatusFor(project.id, enabled, project.enabled !== false, preset, live.get(name)),
          origin: 'plugin',
        })
      }
    }

    return {
      mcp: [...globals, ...projectServers],
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        root: p.root,
        enabled: p.enabled !== false,
        hasServers: Array.isArray(p.servers) && p.servers.length > 0,
        // 该项目对应的 agent preset：项目级 MCP 就声明在这里，开会话时选中它才可见。
        presetId: presetIdFor(p.id),
        presetName: p.name + ' (MCP)',
        presetRequired: p.enabled !== false && p.servers.some((server) =>
          server.excluded || server.enabled === false || !server.inherit),
        presetReady: projectPresets.has(presetIdFor(p.id))
          && !projectPresets.get(presetIdFor(p.id)).failed
          && Boolean(presetDiagnostics?.has(presetIdFor(p.id)))
          && !presetDiagnostics.get(presetIdFor(p.id)).broken,
      })),
      error: mcpError,
    }
  }

  async function buildState(query) {
    const cwd = resolveCwd(query)
    const { skills, skillsError } = await collectSkills(cwd)
    const { mcp, projects, error } = await collectMcp(cwd)
    return {
      ok: true,
      cwd,
      home: dshHome(),
      patchPath: homePatchPath(),
      skills,
      skillsError: skillsError || error,
      mcp,
      projects,
    }
  }

  // 状态轮询只返回会变的两块；技能目录留给显式刷新。
  async function buildStatus(query) {
    const cwd = resolveCwd(query)
    const { mcp, projects, error } = await collectMcp(cwd)
    return { ok: true, cwd, mcp, projects, mcpError: error || undefined }
  }

  /* -- mutations ---------------------------------------------------------- */

  async function saveGlobalServer(payload) {
    const { originalName, entry } = payload
    const serverName = String(entry?.name || '').trim()
    if (!SERVER_NAME_RE.test(serverName)) {
      throw new Error('MCP 名称只能包含字母、数字、下划线和连字符，长度 1-32')
    }
    const legacyOriginal = originalName ? await legacyGlobalRow(originalName) : undefined
    const legacyTarget = await legacyGlobalRow(serverName)
    // 没有 settings 服务时退回旧版 home patch 写入，方便旧运行时和多版本单测。
    const legacyMode = !settingsService() || Boolean(legacyOriginal)
    if (!legacyMode) {
      // 新版本全局配置走 mcp-manager 的 Settings 通道；旧版 home patch 行保留原样兼容。
      if (legacyTarget) throw new Error(`已存在名为 ${serverName} 的旧版 MCP 行，请换一个名称`)
      if (originalName && originalName !== serverName && managerRawEntry(serverName)) {
        throw new Error(`已存在名为 ${serverName} 的全局 MCP`)
      }
      if (!originalName && managerRawEntry(serverName)) {
        throw new Error(`已存在名为 ${serverName} 的全局 MCP`)
      }
      await saveManagedGlobal(serverName, { ...entry, name: serverName }, originalName || undefined)
      markWarming(serverName)
      if (originalName && originalName !== serverName) warmSince.delete(originalName)
      return { ok: true, restartRequired: false, hot: true, id: serverName, origin: 'mcp-manager' }
    }
    if (settingsService() && managerRawEntry(serverName)) {
      throw new Error(`已存在名为 ${serverName} 的全局 MCP`)
    }

    const existingSource = legacyOriginal?.config || legacyTarget?.config
    const merged = mergeWithExisting({ ...entry, name: serverName }, existingSource)
    merged.name = serverName
    const file = homePatchPath()
    const raw = await readPatchText(file)
    const baseText = raw === undefined ? '# MCP servers shared across DSH profiles.\n- insert: []\n' : normalizeNewlines(raw)
    const lines = baseText.split('\n')

    const rowId = `mcp-${serverName}`
    const row = {
      id: rowId,
      name: MCP_CLIENT_PKG,
      config: configFromEntry(merged),
      disabled: merged.enabled === false,
    }

    let insertIndex = -1
    const insertLine = lines.findIndex((line) => /^\s*-?\s*insert:\s*(#.*)?$/.test(line))
    if (insertLine >= 0) {
      const indent = indentationOf(lines[insertLine])
      insertIndex = lines.length
      for (let i = insertLine + 1; i < lines.length; i += 1) {
        const line = lines[i]
        if (line.trim() === '') continue
        if (indentationOf(line) <= indent) {
          insertIndex = i
          break
        }
      }
    }

    const previousIds = []
    if (originalName) previousIds.push(`mcp-${originalName}`)
    previousIds.push(rowId)
    let existing
    for (const id of previousIds) {
      const range = findRowRange(lines, id)
      if (range) {
        existing = { id, range }
        break
      }
    }
    // also try matching by serverName inside an existing row
    if (!existing) {
      for (let i = 0; i < lines.length; i += 1) {
        if (!/^\s*-\s+id:/.test(lines[i])) continue
        const indent = indentationOf(lines[i])
        let end = lines.length
        for (let j = i + 1; j < lines.length; j += 1) {
          if (lines[j].trim() === '') continue
          const ind = indentationOf(lines[j])
          if (ind < indent || (ind === indent && /^\s*-/.test(lines[j]))) {
            end = j
            break
          }
        }
        const block = lines.slice(i, end).join('\n')
        if (new RegExp(`serverName:\\s*['"]?${serverName}['"]?\\s*$`, 'm').test(block) && block.includes(MCP_CLIENT_PKG)) {
          const idLine = lines[i].trim().replace(/^-\s+id:\s*/, '').replace(/^['"]|['"]$/g, '')
          existing = { id: idLine, range: { start: i, end, indent } }
          break
        }
      }
    }

    const emitted = emitRow(row)
    if (existing) {
      const { start, end } = existing.range
      const stop = trailingBlankTrim(lines, start, end)
      lines.splice(start, stop - start, ...emitted)
    } else {
      if (insertIndex < 0) {
        lines.push('- insert:')
        lines.push(...emitted)
      } else {
        let at = insertIndex
        while (at > 0 && lines[at - 1].trim() === '') at -= 1
        if (/insert:\s*\[\]\s*$/.test(lines[Math.max(0, at - 1)] || '')) {
          lines[Math.max(0, at - 1)] = lines[Math.max(0, at - 1)].replace(/\[\]\s*$/, '')
          lines.splice(at, 0, ...emitted)
        } else {
          lines.splice(at, 0, ...emitted)
        }
      }
    }
    await writeTextAtomic(file, lines.join('\n'))
    markWarming(serverName)
    if (originalName && originalName !== serverName) warmSince.delete(originalName)
    return { ok: true, restartRequired: false, hot: true, id: rowId, origin: 'patch' }
  }

  async function deleteGlobalServer(payload) {
    const serverName = String(payload?.name || '')
    if (!serverName) throw new Error('缺少 MCP 名称')
    if (!(await legacyGlobalRow(serverName)) && settingsService()) {
      const settings = settingsService()
      if (!settings || typeof settings.mutate !== 'function') {
        throw new Error('当前 DSH 未提供 settings 服务，无法删除 mcp-manager 托管配置')
      }
      const descriptor = managerSettings()
      const rawEntry = managerRawEntry(serverName)
      if (!rawEntry) throw new Error(`未找到名为 ${serverName} 的全局 MCP`)
      const baseServers = descriptor?.base?.servers
      if (baseServers && typeof baseServers === 'object'
        && Object.prototype.hasOwnProperty.call(baseServers, serverName)) {
        // 继承自基层组合的服务器无法通过 Settings 真正移除：unset 会恢复基层配置。
        // 对这类条目改为写入 enabled:false，让用户层把它停用。
        await writeManagedEntry(serverName, { ...rawEntry, enabled: false })
        warmSince.delete(serverName)
        return { ok: true, restartRequired: false, hot: true, disabledInstead: true, origin: 'mcp-manager' }
      }
      await settings.mutate('mcp-manager', [{ op: 'unset', path: ['servers', serverName] }])
      warmSince.delete(serverName)
      return { ok: true, restartRequired: false, hot: true, origin: 'mcp-manager' }
    }
    const file = homePatchPath()
    const raw = await readPatchText(file)
    if (raw === undefined) throw new Error('未找到 home 级 cordis.patch.yml')
    const lines = normalizeNewlines(raw).split('\n')
    let removed = false
    for (let pass = 0; pass < 4; pass += 1) {
      let target
      for (let i = 0; i < lines.length; i += 1) {
        if (!/^\s*-\s+id:/.test(lines[i])) continue
        const indent = indentationOf(lines[i])
        let end = lines.length
        for (let j = i + 1; j < lines.length; j += 1) {
          if (lines[j].trim() === '') continue
          const ind = indentationOf(lines[j])
          if (ind < indent || (ind === indent && /^\s*-/.test(lines[j]))) {
            end = j
            break
          }
        }
        const block = lines.slice(i, end).join('\n')
        if (!block.includes(MCP_CLIENT_PKG)) continue
        if (new RegExp(`serverName:\\s*['"]?${serverName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?\\s*$`, 'm').test(block)) {
          target = { start: i, end }
          break
        }
      }
      if (!target) break
      const stop = trailingBlankTrim(lines, target.start, target.end)
      lines.splice(target.start, stop - target.start)
      removed = true
    }
    if (!removed) throw new Error(`未找到名为 ${serverName} 的全局 MCP`)
    await writeTextAtomic(file, lines.join('\n'))
    return { ok: true, restartRequired: false, hot: true }
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  /**
   * 改写一条 home 级 MCP 行的 disabled 状态。
   * toggleGlobalServer 与 reconnectServer 共用，避免行手术逻辑两处漂移。
   */
  async function setGlobalRowDisabled(serverName, disabled) {
    const file = homePatchPath()
    const raw = await readPatchText(file)
    if (raw === undefined) throw new Error('未找到 home 级 cordis.patch.yml')
    const source = normalizeNewlines(raw).split('\n')
    let touched = false
    for (let i = 0; i < source.length; i += 1) {
      if (!/^\s*-\s+id:/.test(source[i])) continue
      const indent = indentationOf(source[i])
      let end = source.length
      for (let j = i + 1; j < source.length; j += 1) {
        if (source[j].trim() === '') continue
        const ind = indentationOf(source[j])
        if (ind < indent || (ind === indent && /^\s*-/.test(source[j]))) {
          end = j
          break
        }
      }
      const blockEnd = trailingBlankTrim(source, i, end)
      const block = source.slice(i, blockEnd)
      const text = block.join('\n')
      if (!text.includes(MCP_CLIENT_PKG)) continue
      const needle = new RegExp('serverName:\\s*[\'"]?' + serverName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\'"]?\\s*$', 'm')
      if (!needle.test(text)) continue
      const kept = block.filter((line) => !/^\s*disabled:/.test(line))
      const at = trailingBlankTrim(kept, 0, kept.length)
      kept.length = at
      kept.push(' '.repeat(indent + 2) + 'disabled: ' + (disabled ? 'true' : 'false'))
      source.splice(i, blockEnd - i, ...kept)
      touched = true
    }
    if (!touched) throw new Error('未找到名为 ' + serverName + ' 的全局 MCP')
    await writeTextAtomic(file, source.join('\n'))
    return true
  }

  async function toggleGlobalServer(payload) {
    const serverName = String(payload?.name || '')
    const enabled = payload?.enabled !== false
    const isLegacy = !settingsService() || Boolean(await legacyGlobalRow(serverName))
    if (isLegacy) {
      await setGlobalRowDisabled(serverName, !enabled)
    } else {
      const rawEntry = managerRawEntry(serverName)
      if (!rawEntry) throw new Error('未找到名为 ' + serverName + ' 的全局 MCP')
      await writeManagedEntry(serverName, { ...rawEntry, enabled })
    }
    // 重新启用后 HMR 要重建 Loader 行、MCP 还要握手，这段时间别急着报「连接失败」。
    if (enabled) markWarming(serverName)
    else warmSince.delete(serverName)
    return { ok: true, restartRequired: false, hot: true, origin: isLegacy ? 'patch' : 'mcp-manager' }
  }

  /**
   * 「重试」：让一条已启用但没连上的 MCP 重新建立连接。
   *  - 项目级：卸载本插件的 live 注册再重新注册；
   *  - mcp-manager 托管：直接调用官方 restart；
   *  - 其余（home patch 里的 mcp-client 行）：翻转 disabled 触发 HMR 重建该行，
   *    这是外部唯一能触发 mcp-client 重新连接的途径。
   */
  async function reconnectServer(payload) {
    const name = String(payload?.name || '')
    if (!name) throw new Error('缺少 MCP 名称')
    if (String(payload?.scope || 'global') === 'project') {
      const projectRoot = String(payload?.projectRoot || '')
      const store = await loadStore()
      const project = store.projects.find((p) => path.resolve(p.root) === path.resolve(projectRoot))
      if (!project) throw new Error('未找到该项目')
      const server = (project.servers || []).find((s) => s.name === name)
      if (!server || server.inherit || server.excluded || server.enabled === false || project.enabled === false) {
        throw new Error('该项目没有启用独立连接；共享连接请在用户配置中重试')
      }
      // preset 重注册：先注销该项目的 preset，再按最新配置重新注册。
      const presetId = presetIdFor(project.id)
      const existing = projectPresets.get(presetId)
      if (existing) {
        projectPresets.delete(presetId)
        try {
          await existing.dispose()
        } catch (error) {
          log('preset dispose failed', presetId, String(error?.message || error))
        }
      }
      markWarming(presetId)
      await syncLive()
      return { ok: true, hot: true, scope: 'project', via: 'preset', preset: presetId }
    }
    const manager = mcpManager()
    const legacyRow = await legacyGlobalRow(name)
    if (manager && !legacyRow) {
      let managed
      try {
        managed = manager.list().find((view) => view.name === name)
      } catch {
        managed = undefined
      }
      if (managed) {
        await manager.restart(name)
        return { ok: true, hot: true, scope: 'global', via: 'mcp-manager' }
      }
    }
    await setGlobalRowDisabled(name, true)
    await delay(900)
    await setGlobalRowDisabled(name, false)
    markWarming(name)
    return { ok: true, hot: true, scope: 'global', via: 'patch-reload' }
  }

  function getProject(store, root, create = false) {
    if (typeof root !== 'string' || !root.trim()) throw new Error('缺少项目路径')
    const resolved = path.resolve(root)
    let project = store.projects.find((p) => path.resolve(p.root) === resolved)
    if (!project && create) {
      project = {
        id: (slugify(path.basename(resolved)) || 'project') + '-' + shortHash(resolved),
        name: path.basename(resolved) || resolved,
        root: resolved,
        enabled: true,
        servers: [],
      }
      store.projects.push(project)
    }
    return project
  }

  async function userServer(name) {
    const row = await legacyGlobalRow(name)
    if (row) return { ...normalizeEntry({ ...(row.config || {}), name }), enabled: row.disabled !== true }
    const raw = managerRawEntry(name)
    if (raw) return { ...normalizeEntry({ ...raw, name }), enabled: raw.enabled !== false, managed: true }
    const managed = mcpManager()?.list().find((view) => view.configured && view.name === name)
    return managed ? { name, enabled: managed.status?.state !== 'disabled', managed: true } : undefined
  }

  async function saveProjectServer(payload) {
    const store = await loadStore()
    const project = getProject(store, payload?.projectRoot, true)
    const entry = payload?.entry || {}
    const serverName = String(entry.name || '').trim()
    if (!SERVER_NAME_RE.test(serverName)) {
      throw new Error('MCP 名称只能包含字母、数字、下划线和连字符，长度 1-32')
    }
    const original = String(payload?.originalName || serverName)
    if (!SERVER_NAME_RE.test(original)) throw new Error('原 MCP 名称无效')
    const baseline = await userServer(original)
    const merged = mergeWithExisting(
      { ...entry, name: serverName },
      baseline && original === serverName ? baseline : undefined,
    )
    merged.name = serverName
    const { enabled, managed: _managed, name: _name, ...config } = normalizeEntry(merged)
    if (original !== serverName && (await userServer(serverName)
      || project.servers.some((s) => s.name === serverName && !s.excluded))) {
      throw new Error('该项目中已有同名 MCP')
    }
    project.servers = project.servers.filter((s) => s.name !== serverName && s.name !== original)
    if (original !== serverName && baseline) project.servers.push({ name: original, excluded: true })
    // Saving only the enabled checkbox must not copy the user connection settings.
    const baselineNormalized = baseline ? normalizeEntry(baseline) : null
    const baselineConfig = baselineNormalized
      ? (({ enabled: _e, managed: _m, name: _n, ...rest }) => rest)(baselineNormalized)
      : null
    const baselineEnabled = baseline?.enabled !== false
    // 0.3 的 mcp-manager 配置现在能被完整读出；和旧 patch 行一样参与结构比较，
    // 这样只切换启用状态时不会把全局配置复制成项目级副本。
    const sameConfig = Boolean(baseline) && original === serverName
      && isDeepStrictEqual(config, baselineConfig)
    if (!sameConfig || (enabled && !baselineEnabled)) project.servers.push({ ...config, name: serverName, enabled })
    else if (!enabled && baselineEnabled) project.servers.push({ name: serverName, inherit: true, enabled: false })
    await saveStore(store)
    await syncLive()
    return { ok: true, restartRequired: false }
  }

  async function deleteProjectServer(payload) {
    const store = await loadStore()
    const name = String(payload?.name || '')
    const baseline = await userServer(name)
    const project = getProject(store, payload?.projectRoot, Boolean(baseline))
    const previous = project?.servers.find((server) => server.name === name)
    if (!baseline && !previous) throw new Error('未找到名为 ' + name + ' 的项目 MCP')
    project.servers = project.servers.filter((server) => server.name !== name)
    if (baseline) project.servers.push({ name, excluded: true })
    await saveStore(store)
    await syncLive()
    return { ok: true, restartRequired: false }
  }

  async function toggleProjectServer(payload) {
    const store = await loadStore()
    const name = String(payload?.name || '')
    const enabled = payload?.enabled !== false
    const baseline = await userServer(name)
    const project = getProject(store, payload?.projectRoot, Boolean(baseline))
    const previous = project?.servers.find((server) => server.name === name)
    if (!baseline && (!previous || previous.excluded)) throw new Error('未找到名为 ' + name + ' 的项目 MCP')
    if (previous && !previous.inherit && !previous.excluded) {
      previous.enabled = enabled
    } else {
      const next = project.servers.filter((server) => server.name !== name)
      if (!enabled) next.push({ name, inherit: true, enabled: false })
      else if (!baseline.enabled) {
        const { enabled: _e, managed: _m, name: _n, ...baselineConfig } = normalizeEntry(baseline)
        next.push({ ...baselineConfig, name, enabled: true })
      }
      project.servers = next
    }
    await saveStore(store)
    await syncLive()
    return { ok: true, restartRequired: false }
  }

  async function registerProject(payload) {
    const store = await loadStore()
    const resolved = path.resolve(String(payload?.projectRoot || ''))
    if (!resolved) throw new Error('缺少项目路径')
    let project = store.projects.find((p) => path.resolve(p.root) === resolved)
    if (!project) {
      project = {
        id: `${slugify(path.basename(resolved)) || 'project'}-${shortHash(resolved)}`,
        name: path.basename(resolved) || resolved,
        root: resolved,
        enabled: payload?.enabled !== false,
        servers: [],
      }
      store.projects.push(project)
    } else {
      project.enabled = payload?.enabled !== false
    }
    await saveStore(store)
    await syncLive()
    return { ok: true }
  }

  // 两个项目共享一个存储文件，可以一次替换。跨全局/项目时涉及两种存储，
  // 先保存目标，再清理来源；清理失败不回滚目标，以免丢失唯一可用副本。
  async function moveServer(payload) {
    const { scopeOriginal: from, scope: to, originalName, entry } = payload
    const name = String(entry?.name || '').trim()
    if (![from, to].every(s => s === 'project' || s === 'global') || (from === 'global' && to === 'global')) {
      throw new Error('迁移必须指定不同的来源和目标作用域')
    }
    if (!SERVER_NAME_RE.test(name) || typeof originalName !== 'string' || !SERVER_NAME_RE.test(originalName)) throw new Error('MCP 名称无效')
    const store = await loadStore()
    const sourceProject = from === 'project' ? getProject(store, payload.projectRootOriginal) : null
    const destProject = to === 'project' ? getProject(store, payload.projectRoot, true) : null
    if (sourceProject && destProject && path.relative(sourceProject.root, destProject.root) === '') throw new Error('来源与目标为同一项目')
    const baseline = await userServer(originalName)
    const source = from === 'project' ? sourceProject?.servers.find(s => s.name === originalName && !s.excluded && !s.inherit) : baseline
    if (!source || !source.transport) throw new Error('找不到可迁移的来源配置')
    const destGlobal = name === originalName ? baseline : await userServer(name)
    if (destProject?.servers.some(s => s.name === name && !s.excluded)
      || (destGlobal && !(from === 'global' && name === originalName))) throw new Error(`目标已有同名 MCP：${name}`)
    const config = mergeWithExisting({ ...entry, name }, source)
    if (destProject) {
      destProject.servers = destProject.servers.filter(s => s.name !== name)
      destProject.servers.push(config) // 必须写入独立副本，不能折叠成对即将删除的来源的继承。
    } else {
      await saveGlobalServer({ entry: config })
    }
    if (sourceProject) {
      sourceProject.servers = sourceProject.servers.filter(s => s.name !== originalName)
      if (baseline) sourceProject.servers.push({ name: originalName, excluded: true })
    }
    try {
      await saveStore(store)
    } catch (error) {
      if (to === 'global') throw new Error(`全局目标已写入，但来源项目未清理：${error.message}`)
      throw error
    }
    if (from === 'global') {
      try { await deleteGlobalServer({ name: originalName }) }
      catch (error) { throw new Error(`项目目标已写入，但全局来源未清理：${error.message}`) }
    }
    await syncLive()
    return { ok: true, restartRequired: false }
  }

  async function restartServer(payload) {
    const manager = mcpManager()
    if (!manager) throw new Error('mcpManager 不可用')
    await manager.restart(String(payload?.name || ''))
    return { ok: true }
  }

  /* -- routing ------------------------------------------------------------ */

  // All project writes share one JSON document, even when the projects differ.
  let pendingProjectChange = Promise.resolve()
  function queueProjectChange(change) {
    const result = pendingProjectChange.then(change)
    pendingProjectChange = result.catch(() => {})
    return result
  }
  function projectRoute(change) {
    return async (req, res) => {
      const payload = await readBody(req)
      sendJson(res, 200, await queueProjectChange(() => change(payload)))
    }
  }

  const routes = [
    ['GET', '/state', async (req, res, url) => sendJson(res, 200, await buildState(url.searchParams))],
    ['GET', '/mcp/status', async (req, res, url) => sendJson(res, 200, await buildStatus(url.searchParams))],
    ['POST', '/mcp/save', projectRoute(saveGlobalServer)],
    ['POST', '/mcp/delete', projectRoute(deleteGlobalServer)],
    ['POST', '/mcp/toggle', projectRoute(toggleGlobalServer)],
    ['POST', '/mcp/move', projectRoute(moveServer)],
    ['POST', '/mcp/restart', async (req, res) => sendJson(res, 200, await restartServer(await readBody(req)))],
    ['POST', '/mcp/reconnect', async (req, res) => {
      const payload = await readBody(req)
      const reconnect = () => reconnectServer(payload)
      sendJson(res, 200, await queueProjectChange(reconnect))
    }],
    ['POST', '/project/save', projectRoute(saveProjectServer)],
    ['POST', '/project/delete', projectRoute(deleteProjectServer)],
    ['POST', '/project/toggle', projectRoute(toggleProjectServer)],
    ['POST', '/project/register', projectRoute(registerProject)],
    ['GET', '/skills/detail', async (req, res, url) => {
      const file = assertManageable(String(url.searchParams.get('path') || ''), url.searchParams.get('cwd') || undefined)
      const layout = skillLayout(file)
      const manifest = layout.kind === 'dir' ? path.join(layout.dir, 'SKILL.md') : file
      const raw = await fs.readFile(manifest, 'utf8')
      const { frontmatter, body } = splitFrontmatter(raw)
      let files = []
      if (layout.kind === 'dir') {
        try {
          const names = await fs.readdir(layout.dir, { withFileTypes: true })
          files = names
            .map((item) => ({ name: item.name, dir: item.isDirectory() }))
            .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
        } catch {
          files = []
        }
      }
      sendJson(res, 200, {
        ok: true,
        path: file,
        dir: layout.dir,
        kind: layout.kind,
        manifest,
        size: Buffer.byteLength(raw, 'utf8'),
        frontmatter,
        body,
        content: raw,
        files,
      })
    }],
    ['POST', '/skills/rename', async (req, res) => {
      const body = await readBody(req)
      const file = assertManageable(String(body.path || ''), body.cwd)
      const target = await moveSkill(file, String(body.name || ''), false)
      sendJson(res, 200, { ok: true, path: target })
    }],
    ['POST', '/skills/duplicate', async (req, res) => {
      const body = await readBody(req)
      const file = assertManageable(String(body.path || ''), body.cwd)
      const target = await moveSkill(file, String(body.name || ''), true)
      sendJson(res, 200, { ok: true, path: target })
    }],
    ['POST', '/skills/delete', async (req, res) => {
      const body = await readBody(req)
      const file = assertManageable(String(body.path || ''), body.cwd)
      const layout = skillLayout(file)
      // A directory skill is deleted as a whole directory, not just its SKILL.md.
      if (layout.kind === 'dir') await fs.rm(layout.dir, { recursive: true, force: true })
      else await fs.rm(file, { force: true })
      sendJson(res, 200, { ok: true })
    }],
  ]

  const disposeRoute = ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    // The host admits the request before it calls the handler: with 'required' it
    // applies its Host/Origin check and credential verifier, then passes the Peer.
    auth: 'required',
    handler: async (req, res, peer) => {
      try {
        // Hosts before 0.3.0-rc.3 left the trust check to the route and exposed it
        // as ctx.connection.requestRejection(req); they call the handler without a Peer.
        if (peer === undefined && typeof ctx.connection?.requestRejection === 'function') {
          const rejection = ctx.connection.requestRejection(req)
          if (rejection !== undefined) {
            sendJson(res, rejection, { ok: false, error: rejection === 401 ? 'DSH authentication required' : 'DSH request origin or host is not trusted' })
            return
          }
        }
        const url = new URL(req.url || '/', 'http://127.0.0.1')
        const suffix = url.pathname.slice(API_PREFIX.length) || '/'
        const method = (req.method || 'GET').toUpperCase()
        for (const [verb, routePath, handler] of routes) {
          if (verb !== method || routePath !== suffix) continue
          await handler(req, res, url)
          return
        }
        sendJson(res, 404, { ok: false, error: `未知接口 ${method} ${suffix}` })
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error?.message || error) })
      }
    },
  })

  disposers.set('route', disposeRoute)
  rememberRoute(API_PREFIX, disposeRoute)

  // Keep project-scoped servers live from the moment the plugin loads.
  void queueProjectChange(async () => {
    await reclaimPresets()
    await syncLive()
  }).catch((error) => log('initial sync failed', String(error?.message || error)))

  // `ctx.effect` ties every resource above to this entry's fiber, so disabling,
  // reloading or reloading-with-changes always releases the route and the
  // project-owned MCP registrations instead of leaking them.
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => disposeAll(), 'mcp-skills-manager: resources')
  } else {
    ctx.on('dispose', () => disposeAll())
  }
}
