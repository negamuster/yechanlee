import test from 'node:test'
import assert from 'node:assert/strict'
import { createCalendarHandler, SOURCES } from '../lib/calendar.js'
import { sampleUrl } from '../lib/earnings-backup.js'
import { FRED_RELEASES, FRED_URL } from '../lib/fred-calendar.js'

const now = () => Date.parse('2026-12-31T15:00:00Z')
const csv = 'symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay\nAAA,"A, Inc",2027-01-04,,,USD,pre-market\nBBB,B,2027-01-05,,,USD,\nCCC,C,2027-01-06,,,USD,'
const request = mode => new Request('https://example.com/api/calendar?from=2027-01-04&to=2027-01-07&mode=' + mode)
test('sample fills only failed days and keeps failure provenance, never overwrites verified empty days', async () => {
  let calls = 0
  const handler = createCalendarHandler({ now, earningsBackup: true, fetchImpl: async url => {
    if (url === sampleUrl) { calls++; return new Response(csv) }
    if (url.endsWith('01-05')) return Response.json({ data: { rows: null } })
    if (url.endsWith('01-06')) return Response.json({ data: { rows: [{ symbol: 'DDD', name: 'D' }] } })
    throw new Error('timeout')
  } })
  const body = await (await handler(request('earnings-week'))).json()
  assert.equal(calls, 1)
  assert.deepEqual(body.events.map(e => e.ticker), ['AAA', 'DDD'])
  assert.equal(body.events[0].title, 'AAA · A, Inc')
  assert.equal(body.events[0].estimated, true)
  assert.equal(body.events[0].session, 'pre')
  assert.equal(body.sources.filter(s => s.state === 'unavailable').length, 2)
})
test('invalid and out-of-window samples never convert outage to success', async () => {
  for (const body of ['{}', csv.replaceAll('2027-01', '2027-02')]) {
    const handler = createCalendarHandler({ now, earningsBackup: true, fetchImpl: async () => new Response(body) })
    assert.equal((await handler(request('earnings-week'))).status, 503)
  }
})
test('a newer FRED snapshot ending in December cannot erase January BLS dates', async () => {
  const handler = createCalendarHandler({ now, fetchImpl: async () => { throw new Error('offline') },
    blsSnapshot: { version: 1, sourceUrl: SOURCES.bls.url, checkedAt: '2026-12-30T12:00:00Z', ics: 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20270105T133000Z\nSUMMARY:Consumer Price Index\nEND:VEVENT\nEND:VCALENDAR' },
    fredSnapshot: { version: 1, sourceUrl: FRED_URL, checkedAt: '2026-12-31T12:00:00Z', from: '2026-11-01', to: '2027-03-01', releaseIds: Object.keys(FRED_RELEASES).map(Number), events: [{ rid: 10, date: '2026-12-10', startAt: '2026-12-10T13:30:00.000Z' }] } })
  const body = await (await handler(request('month'))).json()
  assert.equal(body.events[0].source, 'BLS')
})
