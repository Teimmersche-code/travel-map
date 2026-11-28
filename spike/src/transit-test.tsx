import { useEffect, useRef, useState } from 'react'
import type { FeatureCollection, LineString } from 'geojson'
import { PublicMap, type Point } from './public-map'
import { describeRequestError, useOnline } from './search-support'

const fixtures = [
  ['慕尼黑市區', 'München Hauptbahnhof', 'Olympiapark', '48.14023,11.55865', '48.17493,11.54969'],
  ['薩爾斯堡市區', 'Salzburg Hauptbahnhof', 'Schloss Hellbrunn', '47.81310,13.04587', '47.76253,13.06045'],
  ['維也納市區', 'Wien Hauptbahnhof', 'Schloss Schönbrunn', '48.18530,16.37657', '48.18580,16.30866'],
  ['慕尼黑 → 薩爾斯堡', 'München Hauptbahnhof', 'Salzburg Hauptbahnhof', '48.14023,11.55865', '47.81310,13.04587'],
  ['薩爾斯堡 → 維也納', 'Salzburg Hauptbahnhof', 'Wien Hauptbahnhof', '47.81310,13.04587', '48.18530,16.37657']
] as const

type Leg = {
  mode: string
  duration: number
  displayName?: string
  routeShortName?: string
  routeLongName?: string
  headsign?: string
  from: { name?: string }
  to: { name?: string }
  legGeometry?: { points: string, precision: number }
}
type Journey = { legs: Leg[] }
type Segment = { mode: string, service: string, stops: string, metrics: string, coordinates: Point[] }
const modes: Record<string, string> = {
  WALK: '步行', BUS: '公車', TRAM: '路面電車', SUBWAY: '地鐵', SUBURBAN: '市郊鐵路',
  HIGHSPEED_RAIL: '高速鐵路', LONG_DISTANCE: '長途列車', COACH: '長途巴士',
  REGIONAL_RAIL: '區域鐵路', REGIONAL_FAST_RAIL: '區域快車', RAIL: '鐵路',
  FUNICULAR: '纜索鐵路', AERIAL_LIFT: '空中纜車', FERRY: '渡輪'
}

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  minute: '2-digit', hourCycle: 'h23'
})
function dateParts(date: Date) {
  return Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, Number(value)]))
}
function nextWeekday() {
  const { year, month, day } = dateParts(new Date())
  const date = new Date(Date.UTC(year, month - 1, day + 1, 10))
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1)
  const { hour, minute } = dateParts(date)
  date.setUTCMinutes(date.getUTCMinutes() - ((hour - 10) * 60 + minute))
  return date
}

export function decodePolyline({ points, precision }: NonNullable<Leg['legGeometry']>): Point[] {
  if (precision !== 6 && precision !== 7) throw new Error('不支援的路徑精度')
  const scale = 10 ** precision
  let index = 0
  let lat = 0
  let lng = 0
  const coordinates: Point[] = []
  function readDelta() {
    let value = 0
    for (let shift = 0; shift <= 30 && index < points.length; shift += 5) {
      const byte = points.charCodeAt(index++) - 63
      if (byte < 0 || byte > 63) break
      value += (byte & 31) * 2 ** shift
      if (byte < 32) return value % 2 ? -(value + 1) / 2 : value / 2
    }
    throw new Error('無法解碼不完整的路徑')
  }
  while (index < points.length) {
    lat += readDelta()
    lng += readDelta()
    if (Math.abs(lat) > 90 * scale || Math.abs(lng) > 180 * scale) throw new Error('路徑座標超出範圍')
    coordinates.push([lng / scale, lat / scale])
  }
  return coordinates
}

function routeDistance(points: Point[]) {
  if (points.length < 2) return
  const radians = Math.PI / 180
  let meters = 0
  for (let index = 1; index < points.length; index++) {
    const [lng1, lat1] = points[index - 1].map(n => n * radians)
    const [lng2, lat2] = points[index].map(n => n * radians)
    const a = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2
    meters += 12_742_000 * Math.asin(Math.min(1, Math.sqrt(a)))
  }
  return Math.round(meters)
}

export function TransitTest({ record }: { record: (message: string) => void }) {
  const [time] = useState(nextWeekday)
  const request = useRef<AbortController>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [segments, setSegments] = useState<Segment[]>([])
  const online = useOnline()
  useEffect(() => () => request.current?.abort(), [])

  async function search([label, start, end, from, to]: typeof fixtures[number]) {
    if (request.current) return
    if (!navigator.onLine) {
      setMessage('查詢需要網路。')
      return
    }
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setSegments([])
    setMessage(label + ' 查詢中')
    try {
      const params = new URLSearchParams({ fromPlace: from, toPlace: to, time: time.toISOString(),
        transitModes: 'TRANSIT', directModes: '', detailedLegs: 'true', detailedTransfers: 'true' })
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
      const response = await fetch('https://api.transitous.org/api/v6/plan?' + params, { signal })
      record(label + '，CORS 可讀，HTTP ' + response.status + '，出發 ' + time.toISOString())
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const { itineraries }: { itineraries?: Journey[] } = await response.json()
      const result = itineraries?.find(item => item.legs.some(leg => leg.mode !== 'WALK'))
      if (!result) {
        const detail = label + ' 查無大眾運輸路線'
        setMessage(detail)
        record(detail)
        return
      }
      const lines = result.legs.map(leg => {
        const coordinates = leg.legGeometry ? decodePolyline(leg.legGeometry) : []
        const meters = routeDistance(coordinates)
        const route = leg.displayName || leg.routeShortName || leg.routeLongName
        const service = [modes[leg.mode] ?? leg.mode, route, leg.headsign && '往 ' + leg.headsign].filter(Boolean).join('　')
        return {
          mode: leg.mode, service, coordinates,
          stops: (leg.from.name && leg.from.name !== 'START' ? leg.from.name : start) + ' → ' +
            (leg.to.name && leg.to.name !== 'END' ? leg.to.name : end),
          metrics: (leg.duration / 60).toFixed(1) + ' 分 · ' +
            (meters === undefined ? '無路徑距離' : meters.toLocaleString() + ' 公尺')
        }
      })
      setSegments(lines)
      const detail = label + '，' + lines.length + ' 段，' + lines.filter(line => line.coordinates.length >= 2).length + ' 段含路徑'
      setMessage(detail)
      record([detail, ...lines.map(line => [line.service, line.stops, line.metrics].join('｜'))].join('\n'))
    } catch (error) {
      if (controller.signal.aborted) return
      const detail = label + ' 查詢失敗：' + describeRequestError(error)
      setMessage(detail)
      record(detail)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const route: FeatureCollection<LineString> = { type: 'FeatureCollection', features: segments.flatMap(({ coordinates, mode }) =>
    coordinates.length >= 2 ? [{ type: 'Feature', properties: { mode },
      geometry: { type: 'LineString', coordinates } }] : []) }

  return <section>
    <p>出發時間 {clock.format(time)}（慕尼黑、薩爾斯堡、維也納當地時間）。<a href="https://transitous.org/sources/">Transitous 資料來源</a></p>
    <ul>{fixtures.map(item => <li key={item[0]}>
      <button disabled={!online || busy} onClick={() => void search(item)}>{item[0]}</button> {item[1]} → {item[2]}
    </li>)}</ul>
    <p role="status">{online ? message : '查詢需要網路。'}</p>
    {segments.length > 0 && <ol>{segments.map((leg, index) =>
      <li key={index}>{leg.service}<br/>{leg.stops}　{leg.metrics}</li>
    )}</ol>}
    {online && <PublicMap route={route}/>}
  </section>
}
