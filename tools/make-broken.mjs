// 生成一份"还原 bug"的副本：删掉 McpPane 里的 retrying 声明，用于验证测试脚本能抓到崩溃。
import { readFileSync, writeFileSync } from 'node:fs'

const src = readFileSync('packages/dsh-mcp-skills-manager/lib/client.js', 'utf8')
const LINE = "      const [retrying, setRetrying] = useState('')\n"
const count = src.split(LINE).length - 1
console.log('occurrences of retrying declaration:', count)
if (count !== 1) throw new Error('expected exactly 1 occurrence, got ' + count)

// 确认这次删掉的确实在 McpPane 体内
const paneStart = src.indexOf('function McpPane')
const lineAt = src.indexOf(LINE)
console.log('McpPane starts at', paneStart, '| declaration at', lineAt, '| inside McpPane:', lineAt > paneStart)
if (lineAt <= paneStart) throw new Error('declaration is not inside McpPane')

writeFileSync('.tmp/client-broken.js', src.replace(LINE, ''))
const after = readFileSync('.tmp/client-broken.js', 'utf8')
console.log('after removal occurrences:', after.split(LINE).length - 1)
console.log('file sizes:', src.length, '->', after.length, '(delta', src.length - after.length, ')')
