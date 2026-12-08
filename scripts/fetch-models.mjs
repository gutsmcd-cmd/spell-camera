// Build step: download the pinned open-source model files (Hugging Face, fixed revision),
// verify them, split them into <=24 MB parts and write dist/models/ + manifest.json.
// The app then downloads them from its own origin (no third-party CDN at runtime).
// Usage: node scripts/fetch-models.mjs   (reads models.json; MODEL_CACHE=dir to reuse downloads)
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync, createWriteStream, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const cfg = JSON.parse(readFileSync('models.json', 'utf8'))
const PART = (cfg.partMB ?? 24) * 1e6
const cacheDir = process.env.MODEL_CACHE || '.model-cache'
const out = join('dist', 'models')
const sha = (b) => createHash('sha256').update(b).digest('hex')

async function download(url, dest) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { redirect: 'follow' })
      if (!r.ok) throw new Error(`${r.status} ${url}`)
      mkdirSync(dirname(dest), { recursive: true })
      await pipeline(Readable.fromWeb(r.body), createWriteStream(dest + '.tmp'))
      renameSync(dest + '.tmp', dest)
      return
    } catch (e) {
      if (i >= 6) throw e
      console.warn(`retry ${i}: ${e.message}`)
      await new Promise((r) => setTimeout(r, 5000 * i))
    }
  }
}

const files = []
let total = 0
for (const f of cfg.files) {
  const key = `${f.repo}/${f.path}`
  const url = f.url ?? `https://huggingface.co/${f.repo}/resolve/${f.rev}/${f.path}`
  const local = join(cacheDir, f.repo, f.rev ?? 'x', f.path)
  if (!f.local && (!existsSync(local) || (f.size && statSync(local).size !== f.size))) { console.log('download', key); await download(url, local) }
  const buf = readFileSync(f.local ?? local)
  const h = sha(buf)
  if (f.size && buf.length !== f.size) throw new Error(`size mismatch ${key}: ${buf.length} != ${f.size}`)
  if (f.sha256 && h !== f.sha256) throw new Error(`sha256 mismatch ${key}`)
  const parts = []
  const n = Math.max(1, Math.ceil(buf.length / PART))
  for (let i = 0; i < n; i++) {
    const chunk = buf.subarray(i * PART, Math.min(buf.length, (i + 1) * PART))
    const rel = n === 1 ? key : `${key}.part${String(i).padStart(2, '0')}`
    mkdirSync(dirname(join(out, rel)), { recursive: true })
    writeFileSync(join(out, rel), chunk)
    parts.push({ url: rel, size: chunk.length, sha256: sha(chunk) })
  }
  files.push({ key, size: buf.length, sha256: h, parts })
  total += buf.length
  console.log(`${key}  ${(buf.length / 1e6).toFixed(1)} MB  ${n} part(s)`)
}
const version = sha(Buffer.from(JSON.stringify(files.map((f) => f.sha256)))).slice(0, 12)
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ version, total, files }, null, 1))
console.log(`TOTAL ${(total / 1e6).toFixed(1)} MB  version ${version}`)
