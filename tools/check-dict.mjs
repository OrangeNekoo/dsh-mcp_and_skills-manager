import fs from 'node:fs'

const file = 'packages/dsh-mcp-skills-manager/lib/client.js'
const src = fs.readFileSync(file, 'utf8')

const dictStart = src.indexOf('const DICT = {')
const dictEnd = src.indexOf('\n    }', dictStart)
const dictBlock = src.slice(dictStart, dictEnd)

// split by language blocks: lines like "      zh: {" / "      en: {"
const langs = {}
let current = null
for (const line of dictBlock.split('\n')) {
  const langMatch = line.match(/^\s{6}([a-zA-Z]{2}):\s*\{\s*$/)
  if (langMatch) { current = langMatch[1]; langs[current] = new Map(); continue }
  if (/^\s{6}\},?\s*$/.test(line)) { current = null; continue }
  if (!current) continue
  const keyMatch = line.match(/^\s{8}'([^']+)':\s*(.*),?\s*$/)
  if (keyMatch) langs[current].set(keyMatch[1], keyMatch[2])
}

const used = new Set()
for (const m of src.matchAll(/\bt\(\s*'([^']+)'/g)) used.add(m[1])
for (const m of src.matchAll(/\bt\('([a-z0-9._]+)'/g)) used.add(m[1])

const langNames = Object.keys(langs)
console.log('languages:', langNames, langNames.map((l) => `${l}=${langs[l].size}`).join(' '))

for (const lang of langNames) {
  const missing = [...used].filter((k) => !langs[lang].has(k)).sort()
  console.log(`\n[${lang}] missing ${missing.length}:`, JSON.stringify(missing))
}

// key set parity
const a = langNames[0]
for (const lang of langNames.slice(1)) {
  const onlyA = [...langs[a].keys()].filter((k) => !langs[lang].has(k))
  const onlyB = [...langs[lang].keys()].filter((k) => !langs[a].has(k))
  console.log(`\nparity ${a} vs ${lang}: only-${a}=${JSON.stringify(onlyA)} only-${lang}=${JSON.stringify(onlyB)}`)
}

// dynamic scope keys
console.log('\nhas scope.all:', langs[langNames[0]].has('scope.all'), langs[langNames[1]].has('scope.all'))
