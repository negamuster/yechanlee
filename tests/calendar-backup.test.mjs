import test from 'node:test'
import assert from 'node:assert/strict'
import { createCalendarHandler, SOURCES } from '../lib/calendar.js'
import { refreshCalendarSnapshots, refreshEarnings } from '../lib/calendar-refresh.js'
import { FRED_RELEASES, FRED_URL } from '../lib/fred-calendar.js'

const now = () => Date.parse('2026-12-31T15:00:00Z')
const record = { checkedAt: '2026-12-31T12:00:00.000Z', rows: [['AAA', 'A, Inc', 'pre']] }
const blsSnapshot = { earningsByDate: { '2027-01-04': record, '2027-01-05': record, '2027-01-06': record } }
const request = mode => new Request('https://example.com/api/calendar?from=2027-01-04&to=2027-01-07&mode=' + mode)
test('snapshot fills only failed days and keeps failure provenance, never overwrites verified empty days', async () => {
  const handler = createCalendarHandler({ now, blsSnapshot, earningsBackup: true, fetchImpl: async url => {
    if (url.endsWith('01-05')) return Response.json({ data: { rows: null } })
    if (url.endsWith('01-06')) return Response.json({ data: { rows: [{ symbol: 'DDD', name: 'D' }] } })
    throw new Error('timeout')
  } })
  const body = await (await handler(request('earnings-week'))).json()
  assert.equal(body.sources[0].updatedAt, record.checkedAt)
  assert.ok(body.sources[0].error)
  assert.deepEqual(body.events.map(e => e.ticker), ['AAA', 'DDD'])
  assert.equal(body.events[0].title, 'AAA · A, Inc')
  assert.equal(body.events[0].estimated, true)
  assert.equal(body.events[0].session, 'pre')
  assert.equal(body.sources.filter(s => s.state === 'unavailable').length, 1)
})
test('expired Nasdaq records never turn failure into empty results', async () => {
  for (const [days, status] of [[2, 200], [8, 503]]) {
    const handler = createCalendarHandler({ now: () => now() + days * 86400000, blsSnapshot, earningsBackup: true, fetchImpl: async () => new Response('{}') })
    const response = await handler(request('earnings-week'))
    assert.equal(response.status, status)
    if (days === 2) assert.equal((await response.json()).sources[0].state, 'stale')
  }
})
test('refresh keeps failed dates at original time and removes confirmed empty days', async () => {
  const { days, verified } = await refreshEarnings({ now, previous: blsSnapshot.earningsByDate, log: { warn() {} }, fetchImpl: async url => {
    if (url.endsWith('01-05')) return Response.json({ data: { rows: null } })
    if (url.endsWith('01-06')) return Response.json({ data: { rows: [{ symbol: 'DDD', name: 'D' }] } })
    throw new Error('offline')
  } })
  assert.equal(verified, 2)
  const status = await refreshCalendarSnapshots({ now, earningsVerified: verified > 0, log: { warn() {} }, download: async () => { throw new Error("offline") } })
  assert.equal(status.bls.status, "unavailable")
  assert.equal(status.fred.status, "unavailable")
  assert.deepEqual(days['2027-01-04'], record)
  assert.equal(days['2027-01-05'], undefined)
  assert.deepEqual(days['2027-01-06'].rows, [['DDD', 'D', 'unknown']])
})
test('a newer FRED snapshot ending in December cannot erase January BLS dates', async () => {
  const handler = createCalendarHandler({ now, fetchImpl: async () => { throw new Error('offline') },
    blsSnapshot: { version: 1, sourceUrl: SOURCES.bls.url, checkedAt: '2026-12-30T12:00:00Z', ics: 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20270105T133000Z\nSUMMARY:Consumer Price Index\nEND:VEVENT\nEND:VCALENDAR' },
    fredSnapshot: { version: 1, sourceUrl: FRED_URL, checkedAt: '2026-12-31T12:00:00.000Z', from: '2026-11-01', to: '2027-03-01', releaseIds: Object.keys(FRED_RELEASES).map(Number), events: [{ rid: 10, date: '2026-12-10', startAt: '2026-12-10T13:30:00.000Z' }] } })
  const body = await (await handler(request('month'))).json()
  assert.equal(body.events[0].source, 'BLS')
})
