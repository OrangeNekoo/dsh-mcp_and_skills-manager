import { existsSync, readFileSync } from 'node:fs'

const SRC = '.ref/src/fe-index.css'
const client = readFileSync('packages/dsh-mcp-skills-manager/lib/client.js', 'utf8')

const used = new Set()
for (const m of client.matchAll(/--dsw-[a-z0-9-]+/g)) used.add(m[0])

// 主题 token 清单来自解包出来的 DSH 前端 CSS；它不在仓库里，
// 缺这份参考时只报告数量、不判失败，避免 clone 后首次校验无端红。
if (!existsSync(SRC)) {
  console.log(`参考文件 ${SRC} 不存在，跳过 token 存在性比对（共使用 ${used.size} 个 token）`)
  process.exit(0)
}

const css = readFileSync(SRC, 'utf8')

const missing = []
for (const token of [...used].sort()) {
  const ok = css.includes(token)
  if (!ok) missing.push(token)
  console.log((ok ? 'OK      ' : 'MISSING ') + token)
}
console.log('---')
console.log('used:', used.size, 'missing:', JSON.stringify(missing))
process.exit(missing.length === 0 ? 0 : 1)
