import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const DIST_DIR = path.resolve('dist')
const MANIFEST_PATH = path.join(DIST_DIR, '.vite', 'manifest.json')
const MAX_INITIAL_GZIP_BYTES = 250 * 1024
const MAX_SINGLE_GZIP_BYTES = 120 * 1024
const MAX_WORKBENCH_INITIAL_GZIP_BYTES = 220 * 1024

if (!fs.existsSync(MANIFEST_PATH)) {
  throw new Error('缺少 dist/.vite/manifest.json，请先执行 npm run build')
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
const keys = Object.keys(manifest)
const entryKey =
  keys.find((key) => manifest[key].isEntry)
const landingKey = keys.find((key) =>
  key.endsWith('src/pages/landing/LandingPage.tsx'),
)
const rootLayoutKey = keys.find((key) =>
  key.endsWith('src/components/layout/root-layout.tsx'),
)
const todayKey = keys.find((key) =>
  key.endsWith('src/pages/agent-work/TodayPage.tsx'),
)

if (!entryKey || !landingKey || !rootLayoutKey || !todayKey) {
  throw new Error(
    `无法定位入口或页面 chunk：entry=${entryKey || 'missing'}, landing=${
      landingKey || 'missing'
    }, root=${rootLayoutKey || 'missing'}, today=${todayKey || 'missing'}`,
  )
}

function collectStaticImports(key, target) {
  if (target.has(key) || !manifest[key]) return
  target.add(key)
  for (const imported of manifest[key]?.imports || []) {
    collectStaticImports(imported, target)
  }
}

const selected = new Set()
collectStaticImports(entryKey, selected)
collectStaticImports(landingKey, selected)

const files = new Set()
for (const key of selected) {
  const item = manifest[key]
  if (item.file) files.add(item.file)
  for (const css of item.css || []) files.add(css)
}

const fontFiles = [
  'fonts/inter-latin-variable.woff2',
  'fonts/jetbrains-mono-latin.woff2',
].filter((file) => fs.existsSync(path.join(DIST_DIR, file)))

let initialGzipBytes = 0
let largestGzipBytes = 0
let largestFile = ''
const rows = []

for (const file of files) {
  const filePath = path.join(DIST_DIR, file)
  if (!fs.existsSync(filePath)) continue
  const raw = fs.readFileSync(filePath)
  const gzip = zlib.gzipSync(raw, { level: 9 }).length
  initialGzipBytes += gzip
  rows.push({ file, raw: raw.length, gzip })
  if (gzip > largestGzipBytes) {
    largestGzipBytes = gzip
    largestFile = file
  }
}

for (const file of fontFiles) {
  const raw = fs.readFileSync(path.join(DIST_DIR, file))
  initialGzipBytes += raw.length
  rows.push({ file, raw: raw.length, gzip: raw.length })
}

rows.sort((a, b) => b.gzip - a.gzip)
console.log('Initial landing JavaScript/CSS/font budget:')
for (const row of rows.slice(0, 12)) {
  console.log(
    `  ${String(Math.round(row.gzip / 1024)).padStart(4)} KB gzip  ${row.file}`,
  )
}
console.log(
  `  ${String(Math.round(initialGzipBytes / 1024)).padStart(4)} KB gzip  TOTAL`,
)

if (initialGzipBytes > MAX_INITIAL_GZIP_BYTES) {
  throw new Error(
    `首屏资源 ${initialGzipBytes} bytes 超过预算 ${MAX_INITIAL_GZIP_BYTES} bytes`,
  )
}
if (largestGzipBytes > MAX_SINGLE_GZIP_BYTES) {
  throw new Error(
    `单文件 ${largestFile} 为 ${largestGzipBytes} bytes，超过预算 ${MAX_SINGLE_GZIP_BYTES} bytes`,
  )
}

const workbenchSelected = new Set()
for (const key of [entryKey, rootLayoutKey, todayKey]) {
  collectStaticImports(key, workbenchSelected)
}

const workbenchFiles = new Set()
for (const key of workbenchSelected) {
  const item = manifest[key]
  if (item.file) workbenchFiles.add(item.file)
  for (const css of item.css || []) workbenchFiles.add(css)
}

let workbenchGzipBytes = 0
for (const file of workbenchFiles) {
  const filePath = path.join(DIST_DIR, file)
  if (!fs.existsSync(filePath)) continue
  workbenchGzipBytes += zlib.gzipSync(fs.readFileSync(filePath), {
    level: 9,
  }).length
}

console.log(
  `Workbench initial JS/CSS budget: ${workbenchFiles.size} files, ${(
    workbenchGzipBytes / 1024
  ).toFixed(0)} KB gzip`,
)
if (workbenchGzipBytes > MAX_WORKBENCH_INITIAL_GZIP_BYTES) {
  throw new Error(
    `工作台首屏资源 ${workbenchGzipBytes} bytes 超过预算 ${MAX_WORKBENCH_INITIAL_GZIP_BYTES} bytes`,
  )
}

const builtHtmlPath = path.join(DIST_DIR, 'index.html')
const builtHtml = fs.readFileSync(builtHtmlPath, 'utf8')
if (!builtHtml.includes('data-inlined-critical-css')) {
  throw new Error('index.html 缺少内联关键 CSS')
}
if (
  /<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="\/assets\/)/i.test(
    builtHtml,
  )
) {
  throw new Error('index.html 仍包含阻塞首屏的外部应用 CSS')
}
if (!builtHtml.includes('data-app-shell-preload')) {
  throw new Error('index.html 缺少 /app/* 条件预加载脚本')
}
if (builtHtml.includes('/assets/assets/')) {
  throw new Error('index.html 包含重复 assets 前缀的预加载路径')
}
