import type { DayEntry } from '../days/schedule'
import type { PlaceEntry } from '../places/data'
import { candidate } from '../places/itinerary'
import { legId, type LegEntry } from './data'
import { draftLabel, modeIcons, optionMode, primaryOption, relocationHint, routeMetrics, routeNeedsRefresh } from './route-view'
import type { Routes } from './useRoutes'

export function PlaceTransport({ place, days, routes, editable, open }: {
  place: PlaceEntry; days: DayEntry[]; routes: Routes; editable: boolean; open: (leg: LegEntry) => void;
}) {
  const rows = routes.connections.flatMap(leg => {
    const outgoing = leg.fromPlaceId === place.id
    if (!outgoing && leg.toPlaceId !== place.id) return []
    const from = routes.placeById.get(leg.fromPlaceId)!
    const to = routes.placeById.get(leg.toPlaceId)!
    const other = outgoing ? to : from
    const options = routes.optionsFor(leg.id)
    const primary = primaryOption(leg, options)
    const time = primary ? primary.durationMin : leg.draftDurationMin
    return [{ leg, from, to, other, outgoing, options, primary, time }]
  }).sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || a.other.name.localeCompare(b.other.name, 'zh-TW'))

  return <section className="place-transport" aria-label="交通">
    <header><h3>交通</h3>
      {editable && <button disabled={!routes.ready || routes.busy} onClick={() => routes.begin(place)}>
        {routes.busy ? '查詢中' : '從這裡出發 →'}</button>}
    </header>
    {!!rows.length && <ul>{rows.map(({ leg, from, to, other, outgoing, options, primary }) => {
      const color = other.category === 'lodging' ? '#414c4a' : days.find(day => other.dayId === day.id)?.color
      const hollow = other.category !== 'lodging' && candidate(other, days)
      const reverseExists = routes.connections.some(item => item.id === legId(to.id, from.id))
      const summary = primary ? `${modeIcons[optionMode(primary)]} ${routeMetrics(primary.durationMin, primary.distanceM)} · ${options.length} 個方案`
        : (leg.draftKind === 'walk' ? '🚶 ' : '') + draftLabel(leg, from, to)
      return <li key={leg.id} className="transport-row">
        <button className="transport-open" onClick={() => open(leg)} aria-expanded={routes.openId === leg.id}>
          <strong><span aria-label={outgoing ? '出發' : '到達'}>{outgoing ? '→' : '←'}</span>
            <i aria-hidden="true" className={hollow ? 'transport-dot hollow' : 'transport-dot'} style={{ backgroundColor: hollow ? undefined : color }} />
            {other.name}</strong>
          <span>{summary}</span>
          {routeNeedsRefresh(leg, options, from, to) && <span className="route-warning">{relocationHint}</span>}
        </button>
        {editable && !reverseExists && <button disabled={routes.busy} onClick={() => routes.returnTrip(leg)}>
          {routes.busy ? '查詢中' : '建立回程'}</button>}
      </li>
    })}</ul>}
  </section>
}
