// Foolproof on-device model storage, shared by Mat's offline AI apps.
// Model files are hosted on this app's own GitHub Pages origin (./models/), split into small parts.
// Each part is downloaded once, checked with SHA-256, and kept in the Cache API, so:
//  - a dropped connection only loses the part in flight (resume where it left off),
//  - failed parts retry automatically with back-off,
//  - a broken or partial file can never be used (integrity check per part + total size),
//  - the site, the installed app (PWA) and the Android APK (Chrome) all share the same origin and cache.
export type Part = { url: string; size: number; sha256: string }
export type MFile = { key: string; size: number; sha256: string; parts: Part[] }
export type Manifest = { version: string; total: number; files: MFile[] }
export type Progress = { got: number; total: number; phase: 'check' | 'download' | 'retry' | 'ready'; wait?: number; attempt?: number }

const CACHE = 'ai-models-v2'
// Inside Mat's Android APKs the model parts are packed in the app itself: read them directly, never download.
// appassets.androidplatform.net = Photo to Text APK (WebViewAssetLoader); 127.0.0.1:8774 = the offline-apps WebView shell.
export const BUNDLED = typeof location !== 'undefined' && (location.hostname === 'appassets.androidplatform.net' || location.host === '127.0.0.1:8774')
const isWin = typeof document !== 'undefined'
// Workers are bundled into ./assets/, so ../models/ is the app's models folder in both cases.
export const MODELS_BASE = new URL(isWin ? 'models/' : '../models/', isWin ? document.baseURI : self.location.href).href

let manP: Promise<Manifest> | null = null
export function manifest(): Promise<Manifest> {
  if (manP) return manP
  manP = (async () => {
    const url = MODELS_BASE + 'manifest.json'
    const cache = await caches.open(CACHE)
    try {
      const r = await fetch(url, { cache: 'no-cache' })
      if (!r.ok) throw new Error('manifest ' + r.status)
      const m = (await r.clone().json()) as Manifest
      await cache.put(url, r)
      return m
    } catch (e) {
      const hit = await cache.match(url)
      if (hit) return (await hit.json()) as Manifest
      throw e
    }
  })()
  manP.catch(() => (manP = null))
  return manP
}

const sel = (m: Manifest, keys?: string[]) => (keys ? m.files.filter((f) => keys.some((k) => f.key === k || f.key.startsWith(k))) : m.files)
const abs = (u: string) => new URL(u, MODELS_BASE).href

async function hex(buf: ArrayBuffer) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Bytes already stored (and verified) for the selected files. */
export async function status(keys?: string[]): Promise<{ ready: boolean; got: number; total: number }> {
  const m = await manifest()
  if (BUNDLED) { const total = sel(m, keys).reduce((a, f) => a + f.size, 0); return { ready: true, got: total, total } }
  const cache = await caches.open(CACHE)
  let got = 0, total = 0
  for (const f of sel(m, keys)) for (const p of f.parts) { total += p.size; if (await cache.match(abs(p.url))) got += p.size }
  return { ready: total > 0 && got === total, got, total }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const online = () => (typeof navigator === 'undefined' || navigator.onLine !== false)

async function fetchPart(p: Part, onBytes: (n: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  const r = await fetch(abs(p.url), { cache: 'no-store', signal })
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
  const buf = new Uint8Array(p.size)
  const rd = r.body.getReader()
  let got = 0
  for (;;) {
    const { done, value } = await rd.read()
    if (done) break
    if (got + value.length > p.size) throw new Error('too big')
    buf.set(value, got); got += value.length; onBytes(got)
  }
  if (got !== p.size) throw new Error(`short ${got}/${p.size}`)
  if ((await hex(buf.buffer)) !== p.sha256) throw new Error('checksum')
  return buf.buffer
}

let ensureP: Promise<void> | null = null
/** Download everything missing, with resume, integrity checks and automatic retry. Safe to call many times. */
export function ensure(onProgress: (p: Progress) => void = () => {}, keys?: string[], signal?: AbortSignal): Promise<void> {
  if (ensureP) return ensureP.then(() => ensure(onProgress, keys, signal))
  ensureP = (async () => {
    const m = await manifest()
    if (BUNDLED) { const total = sel(m, keys).reduce((a, f) => a + f.size, 0); onProgress({ got: total, total, phase: 'ready' }); return }
    const cache = await caches.open(CACHE)
    const files = sel(m, keys)
    const total = files.reduce((a, f) => a + f.size, 0)
    let done = 0
    const todo: Part[] = []
    onProgress({ got: 0, total, phase: 'check' })
    for (const f of files) for (const p of f.parts) { if (await cache.match(abs(p.url))) done += p.size; else todo.push(p) }
    for (const p of todo) {
      for (let attempt = 1; ; attempt++) {
        if (signal?.aborted) throw new Error('cancelled')
        try {
          const buf = await fetchPart(p, (n) => onProgress({ got: done + n, total, phase: 'download', attempt }), signal)
          await cache.put(abs(p.url), new Response(buf, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(p.size) } }))
          done += p.size
          break
        } catch (e) {
          if (signal?.aborted) throw e
          await cache.delete(abs(p.url)).catch(() => false)
          if (String(e).includes('QuotaExceeded')) throw new Error('storage-full')
          // Back off 2 s, 4 s, 8 s… (max 30 s); if offline, wait for the connection to return.
          const wait = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5))
          onProgress({ got: done, total, phase: 'retry', wait, attempt })
          if (!online()) await new Promise<void>((res) => addEventListener('online', () => res(), { once: true }))
          else await sleep(wait)
          if (attempt >= 12) throw e
        }
      }
    }
    onProgress({ got: total, total, phase: 'ready' })
    void cleanup()
  })()
  const p = ensureP
  p.finally(() => { if (ensureP === p) ensureP = null }).catch(() => {})
  return p
}

/** Remove parts that belong to older model versions, plus the old pre-v2 caches. */
export async function cleanup(legacy: string[] = []) {
  try {
    const m = await manifest()
    const keep = new Set(m.files.flatMap((f) => f.parts.map((p) => abs(p.url))))
    keep.add(MODELS_BASE + 'manifest.json')
    const cache = await caches.open(CACHE)
    for (const req of await cache.keys()) if (req.url.startsWith(MODELS_BASE) && !keep.has(req.url)) await cache.delete(req)
    for (const name of legacy) await caches.delete(name)
  } catch { /* best effort */ }
}

/** Delete this app's downloaded model files (frees space; they can be downloaded again). */
export async function remove() {
  const cache = await caches.open(CACHE)
  for (const req of await cache.keys()) if (req.url.startsWith(MODELS_BASE)) await cache.delete(req)
}

/** Whole file as a Blob, assembled from verified parts. Throws if anything is missing. */
export async function blob(key: string): Promise<Blob> {
  const m = await manifest()
  const f = m.files.find((x) => x.key === key)
  if (!f) throw new Error('unknown model file ' + key)
  const cache = await caches.open(CACHE)
  const parts: Blob[] = []
  for (const p of f.parts) {
    const r = BUNDLED ? await fetch(abs(p.url)) : await cache.match(abs(p.url))
    if (!r || !r.ok) throw new Error('missing part of ' + key)
    parts.push(await r.blob())
  }
  const b = new Blob(parts)
  if (b.size !== f.size) throw new Error('size mismatch ' + key)
  return b
}
export const bytes = async (key: string) => new Uint8Array(await (await blob(key)).arrayBuffer())

/** A transformers.js custom cache that serves files from this store (no network, no CDN). */
export function transformersCache() {
  return {
    async match(req: string | Request) {
      const u = typeof req === 'string' ? req : req.url
      const m = await manifest()
      const clean = decodeURIComponent(u.split('?')[0]).replace('/resolve/main/', '/')
      const f = m.files.find((x) => clean.endsWith('/' + x.key))
      if (!f) return undefined
      try {
        const b = await blob(f.key)
        return new Response(b, { headers: { 'content-length': String(b.size), 'content-type': f.key.endsWith('.json') ? 'application/json' : 'application/octet-stream' } })
      } catch { return undefined }
    },
    async put() { /* files are stored by ensure() */ },
  }
}

export const mb = (n: number) => (n / 1e6 < 10 ? (n / 1e6).toFixed(1) : String(Math.round(n / 1e6)))
