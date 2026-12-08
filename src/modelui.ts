// One clear "get the offline AI" card: size, progress bar, automatic retry, and a ready state.
import { ensure, status, remove, mb, BUNDLED, type Progress } from './modelstore'

const TXT = {
  en: {
    title: 'Offline AI', size: 'One-time download: {mb} MB', built: 'Built into this app: {mb} MB', get: '⬇️ Download offline AI ({mb} MB)', ready: '✅ Ready. Works offline.',
    dl: 'Downloading… {got} / {total} MB', check: 'Checking…', retry: 'Connection problem. Trying again in {s} s (attempt {n})…',
    failed: 'Download stopped. Tap to continue where it left off.', resume: '⬇️ Continue download', full: 'Not enough storage on this device. Free some space, then try again.',
    wifi: 'Wi-Fi recommended. If the connection drops, it continues where it left off.', del: 'Remove AI data', delAsk: 'Remove the downloaded AI data? You can download it again later.',
  },
  ja: {
    title: 'オフラインAI', size: '初回のみダウンロード：{mb} MB', built: 'アプリに内蔵：{mb} MB', get: '⬇️ オフラインAIをダウンロード（{mb} MB）', ready: '✅ 準備完了。オフラインで使えます。',
    dl: 'ダウンロード中… {got} / {total} MB', check: '確認中…', retry: '接続の問題。{s}秒後にもう一度試します（{n}回目）…',
    failed: 'ダウンロードが止まりました。タップすると続きから再開します。', resume: '⬇️ 続きからダウンロード', full: '端末の空き容量が足りません。容量をあけてから、もう一度お試しください。',
    wifi: 'Wi-Fiがおすすめです。途中で切れても、続きから再開します。', del: 'AIデータを削除', delAsk: 'ダウンロードしたAIデータを削除しますか？あとでまたダウンロードできます。',
  },
}
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''))

export type ModelCard = { el: HTMLElement; ready: () => Promise<boolean>; get: () => Promise<void>; refresh: () => void }

/** keys: subset of manifest file keys (prefix match) this feature needs; omit for all. */
export function modelCard(lang: () => 'en' | 'ja', keys?: string[], onReady?: () => void): ModelCard {
  const el = document.createElement('div'); el.className = 'ai-card'
  const head = document.createElement('div'); head.className = 'ai-head'
  const line = document.createElement('div'); line.className = 'ai-line'
  const bar = document.createElement('progress'); bar.max = 1; bar.className = 'ai-bar'
  const btn = document.createElement('button'); btn.className = 'primary ai-btn'
  const note = document.createElement('div'); note.className = 'ai-note small'
  const del = document.createElement('button'); del.className = 'ghost ai-del'
  el.append(head, line, bar, btn, note, del)
  let busy = false, last: Progress | null = null, err = '', isReady = false, total = 0
  const T = () => TXT[lang()]
  function paint() {
    const t = T()
    head.textContent = `${t.title} · ${fill(BUNDLED ? t.built : t.size, { mb: mb(total) })}`
    bar.hidden = isReady || (!busy && !last)
    del.textContent = t.del; del.hidden = !isReady || busy || BUNDLED
    btn.hidden = isReady || busy; btn.disabled = busy
    btn.textContent = last && last.got > 0 ? t.resume : fill(t.get, { mb: mb(total) })
    note.textContent = isReady ? '' : t.wifi
    el.dataset.state = isReady ? 'ready' : busy ? 'busy' : err ? 'error' : 'idle'
    if (isReady) { line.textContent = t.ready; return }
    if (err) { line.textContent = err === 'storage-full' ? t.full : t.failed; return }
    if (!last) { line.textContent = ''; return }
    bar.value = last.total ? last.got / last.total : 0
    line.textContent = last.phase === 'check' ? t.check : last.phase === 'retry' ? fill(t.retry, { s: Math.round((last.wait ?? 0) / 1000), n: last.attempt ?? 1 })
      : fill(t.dl, { got: mb(last.got), total: mb(last.total) })
  }
  async function refresh() {
    try { const s = await status(keys); total = s.total; isReady = s.ready; if (!busy && s.got && !s.ready) last = { got: s.got, total: s.total, phase: 'download' } } catch { /* offline, no manifest yet */ }
    paint()
  }
  async function get() {
    if (isReady) return
    busy = true; err = ''; paint()
    try {
      await navigator.storage?.persist?.().catch(() => false)
      await ensure((p) => { last = p; total = p.total; paint() }, keys)
      isReady = true; onReady?.()
    } catch (e) { err = String((e as Error)?.message ?? e) }
    busy = false; paint()
    if (!isReady) throw new Error(err || 'download failed')
  }
  btn.onclick = () => { void get().catch(() => {}) }
  del.onclick = async () => { if (!confirm(T().delAsk)) return; await remove(); isReady = false; last = null; await refresh() }
  // Resume automatically if a download was interrupted and the connection comes back.
  addEventListener('online', () => { if (!isReady && !busy && last && last.got > 0) void get().catch(() => {}) })
  void refresh()
  return { el, ready: async () => { await refresh(); return isReady }, get, refresh: paint }
}

export const CARD_CSS = `
.ai-card{border:2px solid #C9A3A8;border-radius:14px;padding:12px 14px;margin:12px 0;background:rgba(157,174,152,.12)}
.ai-card[data-state=ready]{border-color:#9DAE98}
.ai-head{font-weight:700;margin-bottom:6px}
.ai-line{margin:4px 0}
.ai-bar{width:100%;height:14px;accent-color:#9DAE98}
.ai-btn{margin-top:8px}
.ai-del{margin-top:6px;font-size:.85em;opacity:.8}
.ai-note{opacity:.8;margin-top:4px}
`
