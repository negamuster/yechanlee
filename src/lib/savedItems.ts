import { parseTheses } from './thesis.ts'
import { parseEvidence } from './evidence.ts'
import type { Thesis } from './thesis.ts'
export const SAVED_KEY = 'anthracite:saved:v3'
export const PREVIOUS_SAVED_KEY = 'anthracite:saved:v2'
export const LEGACY_SAVED_KEY = 'anthracite:saved:v1'
export interface SavedStock { ticker: string; name: string }
export interface SavedArticle { article_url: string; title: string; publisher: string; published_utc: string }
export interface SavedItems { version: 1; stocks: SavedStock[]; articles: SavedArticle[]; theses?: Thesis[] }
export const emptySaved = (): SavedItems => ({ version: 1, stocks: [], articles: [] })
export function articleKey(value: string): string {
  try { const url = new URL(value); if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ''; url.hash = ''; return url.href } catch { return '' }
}
function short(value: unknown, max: number): value is string { return typeof value === 'string' && value.length > 0 && value.length <= max }
export function parseSaved(raw: string | null): SavedItems {
  if (!raw) return emptySaved()
  const data = JSON.parse(raw)
  if (data?.version !== 1 || !Array.isArray(data.stocks) || !Array.isArray(data.articles)) throw new Error('invalid storage')
  const stocks = new Map<string, SavedStock>(), articles = new Map<string, SavedArticle>()
  for (const row of data.stocks) if (row && short(row.ticker, 20) && /^[A-Z0-9][A-Z0-9.-]*$/.test(row.ticker) && short(row.name, 300)) stocks.set(row.ticker, { ticker: row.ticker, name: row.name })
  for (const row of data.articles) if (row && short(row.article_url, 4000) && articleKey(row.article_url) && short(row.title, 1000) && short(row.publisher, 200) && short(row.published_utc, 50) && Number.isFinite(Date.parse(row.published_utc))) {
    const key = articleKey(row.article_url)
    articles.set(key, { article_url: key, title: row.title, publisher: row.publisher, published_utc: row.published_utc })
  }
  return { version: 1, stocks: [...stocks.values()], articles: [...articles.values()], ...(data.theses !== undefined ? { theses: parseTheses(data.theses) } : {}) }
}
export function readSaved(storage: Pick<Storage, 'getItem'>): SavedItems {
  return parseSaved(storage.getItem(SAVED_KEY) ?? storage.getItem(PREVIOUS_SAVED_KEY) ?? storage.getItem(LEGACY_SAVED_KEY))
}
// Read before each change so sequential changes from another tab are preserved.
// Only report success after the browser has accepted the write.
export function updateSaved(storage: Pick<Storage, 'getItem' | 'setItem'>, change: (value: SavedItems) => SavedItems): SavedItems {
  const next = parseSaved(JSON.stringify(change(readSaved(storage))))
  if (next.stocks.length > 200 || next.articles.length > 500) throw new Error('limit')
  if (new TextEncoder().encode(JSON.stringify(next)).length > 4 * 1024 * 1024) throw new Error('저장 용량 한도(4MB)를 초과했습니다.')
  storage.setItem(SAVED_KEY, JSON.stringify(next))
  return next
}


export function exportSaved(items: SavedItems, now = new Date()) {
  // Keep the backup format identifier stable for existing exports and older clients.
  const backup = { app: 'Anthracite', backupVersion: 3, exportedAt: now.toISOString(), data: parseSaved(JSON.stringify(items)) }
  const readable = JSON.stringify(backup, null, 2)
  return new TextEncoder().encode(readable).length <= 5 * 1024 * 1024 ? readable : JSON.stringify(backup)
}
export function importSaved(raw: string): SavedItems {
  if (new TextEncoder().encode(raw).length > 5 * 1024 * 1024) throw new Error('백업 파일은 5MB 이하만 불러올 수 있습니다.')
  let backup
  try { backup = JSON.parse(raw.replace(/^\uFEFF/, '')) } catch { throw new Error('JSON 백업 파일을 읽을 수 없습니다.') }
  if (backup?.app !== 'Anthracite' || ![1, 2, 3].includes(backup.backupVersion) || backup.data?.version !== 1 || !Array.isArray(backup.data.stocks) || !Array.isArray(backup.data.articles)) throw new Error('지원되는 RAKU 백업 파일이 아닙니다.')
  const data = backup.data
  if (data.stocks.length > 200 || data.articles.length > 500) throw new Error('백업의 항목 수가 저장 한도를 초과합니다.')
  // Reject a damaged file as a whole rather than silently dropping records.
  for (const stock of data.stocks) if (parseSaved(JSON.stringify({ version: 1, stocks: [stock], articles: [] })).stocks.length !== 1) throw new Error('백업에 올바르지 않은 종목이 있습니다.')
  for (const article of data.articles) if (parseSaved(JSON.stringify({ version: 1, stocks: [], articles: [article] })).articles.length !== 1) throw new Error('백업에 올바르지 않은 기사 또는 링크가 있습니다.')
  return parseSaved(JSON.stringify(data))
}
export function mergeSaved(current: SavedItems, imported: SavedItems): SavedItems {
  const stocks = new Set(current.stocks.map(s => s.ticker))
  const articles = new Set(current.articles.map(a => articleKey(a.article_url)))
  const merged: SavedItems = { version: 1, stocks: [...current.stocks, ...imported.stocks.filter(s => !stocks.has(s.ticker))], articles: [...current.articles, ...imported.articles.filter(a => !articles.has(articleKey(a.article_url)))] }
  if (current.theses !== undefined || imported.theses !== undefined) {
    const notes = [...(current.theses || [])]
    for (const incoming of imported.theses || []) {
      const index = notes.findIndex(n => n.ticker === incoming.ticker)
      if (index < 0) { notes.push(incoming); continue }
      const existing = notes[index], evidence = [...(existing.evidence || [])]
      for (const e of incoming.evidence || []) {
        const prior = evidence.find(p => p.id === e.id)
        if (prior && JSON.stringify({ ...prior, archivedAt: undefined }) !== JSON.stringify({ ...e, archivedAt: undefined })) throw new Error('같은 식별자의 근거 내용이 다릅니다. 기존 자료를 보존하기 위해 백업 합치기를 중단했습니다.')
        if (!prior) evidence.push(e)
      }
      if (evidence.length !== (existing.evidence?.length ?? 0)) notes[index] = { ...existing, evidence: parseEvidence(evidence) }
    }
    merged.theses = parseTheses(notes)
  }
  if (merged.stocks.length > 200 || merged.articles.length > 500) throw new Error('합친 목록이 한도를 초과합니다. 관심 종목 200개·기사 500개 이내로 정리한 뒤 다시 불러와 주세요.')
  return merged
}

export function removeSaved(items: SavedItems, kind: 'stocks' | 'articles', ids: string[]): SavedItems {
  const selected = new Set(ids)
  return kind === 'stocks' ? { ...items, stocks: items.stocks.filter(row => !selected.has(row.ticker)) } : { ...items, articles: items.articles.filter(row => !selected.has(row.article_url)) }
}

export function removedItems(before: SavedItems, after: SavedItems): SavedItems {
  return { version: 1, stocks: before.stocks.filter(s => !after.stocks.some(row => row.ticker === s.ticker)), articles: before.articles.filter(a => !after.articles.some(row => row.article_url === a.article_url)) }
}
export function restoreRemoved(current: SavedItems, before: SavedItems, removed: SavedItems): SavedItems {
  function restore<T>(rows: T[], original: T[], deleted: T[], key: (row: T) => string) {
    const result = [...rows]
    for (const row of deleted) if (!result.some(value => key(value) === key(row))) result.splice(Math.min(original.findIndex(value => key(value) === key(row)), result.length), 0, row)
    return result
  }
  const result: SavedItems = { ...current, version: 1, stocks: restore(current.stocks, before.stocks, removed.stocks, s => s.ticker), articles: restore(current.articles, before.articles, removed.articles, a => a.article_url) }
  if (result.stocks.length > 200 || result.articles.length > 500) throw new Error('limit')
  return result
}
