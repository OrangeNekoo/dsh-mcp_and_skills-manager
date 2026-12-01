/**
 * Minimal reader/writer for DSH `cordis.patch.yml` files.
 *
 * The DSH patch files are hand-written YAML that mixes comments, `!!js` scalar
 * expressions and nested `config:` maps. Re-emitting them through a generic YAML
 * serializer destroys all three, so writing is done as *line surgery* on the rows
 * this plugin owns, and reading uses the small indentation-aware parser below.
 *
 * The parser deliberately understands only the subset those files use:
 *   - sequences of mappings (`- id: …`)
 *   - nested mappings and scalar sequences
 *   - single/double quoted scalars, `!!js` expressions, booleans, numbers
 *
 * Keeping it dependency-free means the plugin behaves identically whether it runs
 * from a checkout or from a profile's `node_modules`.
 */

export function normalizeNewlines(text) {
  return String(text).replace(/\r\n/g, '\n')
}

export function indentationOf(line) {
  const match = /^(\s*)/.exec(line)
  return match ? match[1].length : 0
}

function isBlank(line) {
  return line === undefined || line.trim() === '' || /^\s*#/.test(line)
}

function stripComment(text) {
  const marker = text.indexOf(' #')
  return marker === -1 ? text : text.slice(0, marker)
}

function unquoteKey(text) {
  const value = text.trim()
  if (value.length > 1 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value)
    } catch {
      return value.slice(1, -1)
    }
  }
  return value
}

/**
 * Parse a YAML flow collection (`[a, 'b']`) or flow mapping (`{a: 1}`).
 * Returns undefined when `text` is not a flow collection.
 */
function parseFlow(text) {
  const trimmed = String(text).trim()
  if (trimmed.length < 2) return undefined
  const open = trimmed[0]
  const close = trimmed[trimmed.length - 1]
  if (!((open === '[' && close === ']') || (open === '{' && close === '}'))) return undefined

  const items = []
  let depth = 0
  let quote = ''
  let current = ''
  for (let i = 1; i < trimmed.length - 1; i += 1) {
    const char = trimmed[i]
    if (quote) {
      current += char
      if (char === quote && trimmed[i - 1] !== '\\') quote = ''
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      current += char
      continue
    }
    if (char === '[' || char === '{') depth += 1
    if (char === ']' || char === '}') depth -= 1
    if (char === ',' && depth === 0) {
      items.push(current)
      current = ''
      continue
    }
    current += char
  }
  if (current.trim() !== '') items.push(current)

  if (open === '[') return items.map((item) => parseScalar(item))

  const out = {}
  for (const item of items) {
    const entry = matchKeyLine(item.trim())
    if (!entry) continue
    out[entry.key] = entry.rest.trim() === '' ? '' : parseScalar(entry.rest)
  }
  return out
}

export function parseScalar(raw) {
  const text = String(raw).trim()
  if (text === '') return ''
  if (text === '~' || text === 'null') return null
  if (text === 'true') return true
  if (text === 'false') return false
  if (text.startsWith('!!js ')) return text.slice(5)
  if (/^-?\d+$/.test(text)) return Number(text)
  if (/^-?\d+\.\d+$/.test(text)) return Number(text)
  if (text.length > 1 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1).replace(/''/g, "'")
  }
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text)
    } catch {
      return text.slice(1, -1)
    }
  }
  // `args: ['-y', '@scope/name']` and `env: {A: b}` appear in real DSH files.
  const flow = parseFlow(stripComment(text))
  if (flow !== undefined) return flow
  return stripComment(text).trim()
}

/**
 * Split `"key: rest"` into its parts. Returns undefined when the text is not a
 * mapping entry (so plain scalars such as `postgresql://host/db` fall through).
 */
export function matchKeyLine(text) {
  if (!text) return undefined
  const match = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s:#][^:#]*?)\s*:(?:\s(.*))?$/.exec(text)
  if (!match) return undefined
  return { key: unquoteKey(match[1]), rest: match[2] === undefined ? '' : match[2] }
}

const LIST_ITEM = /^-(?:\s|$)/

function parseNodeAt(lines, start, parentIndent) {
  let i = start
  while (i < lines.length && isBlank(lines[i])) i += 1
  if (i >= lines.length) return { node: null, next: i }
  const indent = indentationOf(lines[i])
  if (indent <= parentIndent) return { node: null, next: i }
  if (LIST_ITEM.test(lines[i].slice(indent))) return parseListAt(lines, i, indent)
  return parseMapAt(lines, i, indent)
}

function parseListAt(lines, start, indent) {
  const out = []
  let i = start
  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) {
      i += 1
      continue
    }
    const current = indentationOf(line)
    if (current !== indent) {
      if (current < indent) break
      i += 1
      continue
    }
    if (!LIST_ITEM.test(line.slice(indent))) break
    const rest = line.slice(indent + 1).replace(/^\s+/, '')
    if (rest === '') {
      const child = parseNodeAt(lines, i + 1, indent)
      out.push(child.node)
      i = child.next
      continue
    }
    if (matchKeyLine(rest)) {
      // `- id: x` starts a mapping item: rewrite it as an indented map and parse.
      lines[i] = ' '.repeat(indent + 2) + rest
      const child = parseMapAt(lines, i, indent + 2)
      out.push(child.node)
      i = child.next
      continue
    }
    out.push(parseScalar(rest))
    i += 1
  }
  return { node: out, next: i }
}

function parseMapAt(lines, start, indent) {
  const node = {}
  let i = start
  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) {
      i += 1
      continue
    }
    const current = indentationOf(line)
    if (current !== indent) {
      if (current < indent) break
      i += 1
      continue
    }
    const entry = matchKeyLine(line.slice(indent))
    if (!entry) break
    if (entry.rest.trim() === '') {
      const child = parseNodeAt(lines, i + 1, indent)
      node[entry.key] = child.node
      i = child.next
      continue
    }
    node[entry.key] = parseScalar(entry.rest)
    i += 1
  }
  return { node, next: i }
}

/**
 * Parse a whole patch document and return every row that carries a string
 * `name`, in document order. Supports both `- insert: [ … ]` wrappers and bare
 * top-level row lists.
 */
export function parsePatchRows(text) {
  const lines = normalizeNewlines(text).split('\n')
  const rows = []
  const collect = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const item of node) collect(item)
      return
    }
    if (Array.isArray(node.insert)) {
      for (const item of node.insert) {
        if (item && typeof item === 'object' && typeof item.name === 'string') rows.push(item)
        else collect(item)
      }
    }
    for (const key of ['patch', 'patches', 'rows']) {
      if (node[key] !== undefined) collect(node[key])
    }
  }

  let i = 0
  const topLevel = []
  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) {
      i += 1
      continue
    }
    if (indentationOf(line) !== 0) {
      i += 1
      continue
    }
    if (LIST_ITEM.test(line)) {
      const rest = line.slice(1).replace(/^\s+/, '')
      lines[i] = '  ' + rest
      const child = parseMapAt(lines, i, 2)
      topLevel.push(child.node)
      i = child.next
      continue
    }
    // A document that is a single mapping (no leading `- `).
    const child = parseMapAt(lines, i, 0)
    topLevel.push(child.node)
    i = child.next
  }

  collect(topLevel)
  return rows
}

/* ------------------------------------------------------------------ writing */

const YAML_INDICATORS = /^[-?:,[\]{}#&*!|>'"%@`]/

export function quoteScalar(value) {
  const text = String(value)
  if (text === '') return "''"
  // Plain scalars are safe unless they start with an indicator, contain a
  // `key:` / `#` sequence, or carry leading/trailing whitespace. URLs such as
  // `https://host/path` therefore stay unquoted, exactly as DSH writes them.
  const unsafe =
    YAML_INDICATORS.test(text) ||
    /: /.test(text) ||
    /\s#/.test(text) ||
    /:$/.test(text) ||
    text !== text.trim() ||
    /[\n\r\t]/.test(text)
  if (!unsafe) return text
  return `'${text.replace(/'/g, "''")}'`
}

export function looksLikeJsExpression(value) {
  return typeof value === 'string' && /(^|\s)(ctx|process|require)\b|=>|===|!==/.test(value)
}

export function emitValue(lines, indent, key, value) {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      lines.push(`${indent}${key}: []`)
      return
    }
    lines.push(`${indent}${key}:`)
    for (const item of value) lines.push(`${indent}  - ${quoteScalar(item)}`)
    return
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    if (entries.length === 0) {
      lines.push(`${indent}${key}: {}`)
      return
    }
    lines.push(`${indent}${key}:`)
    for (const [name, item] of entries) emitValue(lines, `${indent}  `, name, item)
    return
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    lines.push(`${indent}${key}: ${value}`)
    return
  }
  if (value === null) {
    lines.push(`${indent}${key}: null`)
    return
  }
  lines.push(`${indent}${key}: ${quoteScalar(value)}`)
}

/** Serialize one patch row with the 4-space list indent the DSH files use. */
export function emitRow(row, indent = '    ') {
  const lines = [`${indent}- id: ${quoteScalar(row.id)}`, `${indent}  name: ${quoteScalar(row.name)}`]
  if (row.config && typeof row.config === 'object') {
    const entries = Object.entries(row.config).filter(([, value]) => value !== undefined)
    if (entries.length === 0) {
      lines.push(`${indent}  config: {}`)
    } else {
      lines.push(`${indent}  config:`)
      for (const [key, value] of entries) emitValue(lines, `${indent}    `, key, value)
    }
  }
  if (row.disabled !== undefined) {
    const raw = row.disabled === true ? 'true' : row.disabled === false ? 'false' : String(row.disabled)
    lines.push(`${indent}  disabled: ${looksLikeJsExpression(raw) ? `!!js ${raw}` : raw}`)
  }
  return lines
}

/**
 * Locate the row range for `id` inside a patch file.
 * Returns `{ start, end, indent }` with `end` exclusive, or undefined.
 */
export function findRowRange(lines, id) {
  const marker = new RegExp(`^(\\s*)-\\s+id:\\s*['"]?${String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?\\s*$`)
  let start = -1
  let indent = 0
  for (let i = 0; i < lines.length; i += 1) {
    const match = marker.exec(lines[i])
    if (!match) continue
    start = i
    indent = match[1].length
    break
  }
  if (start < 0) return undefined
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.trim() === '') continue
    const current = indentationOf(line)
    if (current < indent) {
      end = i
      break
    }
    if (current === indent && LIST_ITEM.test(line.slice(current))) {
      end = i
      break
    }
  }
  return { start, end, indent }
}

export function trailingBlankTrim(lines, start, end) {
  let stop = end
  while (stop > start && lines[stop - 1].trim() === '') stop -= 1
  return stop
}
