// Mounted only inside a project preset. The global MCP connection stays shared.
export const inject = ['tools']

export function apply(ctx, config) {
  const prefixes = (config.servers || []).map((name) => `mcp__${name}__`)
  if (!prefixes.length) return
  let active = true
  let scheduled = false
  let current = ''
  let release

  function refresh() {
    if (!active) return
    const definitions = typeof ctx.tools.getAll === 'function'
      ? ctx.tools.getAll()
      : typeof ctx.tools.definitions === 'function' ? ctx.tools.definitions() : []
    const deny = definitions.map(({ name }) => name)
      .filter((name) => prefixes.some((prefix) => name.startsWith(prefix))).sort()
    const signature = JSON.stringify(deny)
    if (signature === current) return
    current = signature
    const next = deny.length ? ctx.tools.restrict({ deny }) : undefined
    release?.()
    release = next
  }

  // Registration and restriction both emit tools/change. Defer/coalesce to
  // avoid recursion and to pick up MCP tools that arrive after the preset.
  const unsubscribe = ctx.on('tools/change', () => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      refresh()
    })
  })
  ctx.effect(() => () => {
    active = false
    unsubscribe()
    release?.()
  })
  refresh()
}
