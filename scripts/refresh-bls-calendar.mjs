import { readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { refreshCalendarSnapshots, refreshEarnings } from '../lib/calendar-refresh.js'
const headers = { 'User-Agent': 'RAKUCalendar/1.0 (+https://github.com/negamuster/yechanlee)' }
async function download(url) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.text()).replace(/^\uFEFF/, '')
}
async function save(name, snapshot) {
  const directory = new URL('../data/', import.meta.url)
  await mkdir(directory, { recursive: true })
  const destination = new URL(name, directory), temporary = `${fileURLToPath(destination)}.tmp`
  await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n')
  await rename(temporary, destination)
}
const previous = JSON.parse(await readFile(new URL('../data/bls-calendar.json', import.meta.url), 'utf8'))
const { days: earningsByDate, verified } = await refreshEarnings({ previous: previous.earningsByDate })
let official = previous
try {
  await refreshCalendarSnapshots({ download, earningsVerified: verified > 0, save: async (name, snapshot) => {
    if (name === 'bls-calendar.json') official = snapshot
    else await save(name, snapshot)
  } })
} finally {
  await save('bls-calendar.json', { ...official, earningsByDate })
}
