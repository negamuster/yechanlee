
export const backupSource = { name: 'Alpha Vantage (공개 예시)', page: 'https://www.alphavantage.co/documentation/#earnings-calendar' }
export const sampleUrl = 'https://www.alphavantage.co/query?function=EARNINGS_CALENDAR&horizon=3month&apikey=demo'

// The public sample is partial. No matching row never establishes an empty day.
export function parseSample(csv, validDate) {
  const [header, ...lines] = csv.trim().split(/\r?\n/)
  if (header !== 'symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay') throw new Error('invalid_sample')
  const events = new Map()
  for (const line of lines) {
    const row = /^([A-Z][A-Z0-9.-]{0,14}),("(?:[^"]|"")*"|[^",]*),(\d{4}-\d{2}-\d{2}),[^,]*,[^,]*,USD,([^,]*)$/.exec(line)
    if (!row || !validDate(row[3])) continue
    const [, ticker, rawName, date, time] = row
    const name = rawName.replace(/^"|"$/g, '').replaceAll('""', '"').trim()
    const id = `earnings:${date}:${ticker}`
    events.set(id, { id, ticker, date, title: name ? `${ticker} · ${name}` : ticker, category: 'Earnings', startAt: null,
      session: time === 'pre-market' ? 'pre' : time === 'post-market' ? 'post' : 'unknown',
      source: backupSource.name, sourceUrl: backupSource.page, estimated: true, major: false })
  }
  if (!events.size) throw new Error('empty_sample')
  return [...events.values()]
}
