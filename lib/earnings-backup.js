// Dates are US market dates. Each day's collection time is independent of BLS.
const day = 86400000
export function readEarningsSnapshot(snapshot, now) {
  const dates = {}
  for (const [date, record] of Object.entries(snapshot?.earningsByDate || {})) {
    const at = Date.parse(record?.checkedAt)
    if (!Number.isFinite(at) || at > now + 60000 || now - at > 7 * day ||
      !Array.isArray(record.rows) || !record.rows.length || record.rows.length > 3000 ||
      !record.rows.every(row => Array.isArray(row) && /^[A-Z0-9.-]{1,16}$/.test(row[0]) &&
        typeof row[1] === 'string' && ['pre', 'post', 'unknown'].includes(row[2]))) continue
    dates[date] = { at, state: now - at > day ? 'stale' : 'snapshot',
      rows: record.rows.map(([symbol, name, session]) => ({ symbol, name,
        time: session === 'pre' ? 'time-pre-market' : session === 'post' ? 'time-after-hours' : '' })) }
  }
  if (!Object.keys(dates).length) throw new Error('invalid_earnings_snapshot')
  return { dates, at: Math.max(...Object.values(dates).map(d => d.at)) }
}
