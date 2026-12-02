import type { Map } from 'maplibre-gl'
import { useMemo, useState } from 'react'
import type { LegOption } from '../model'
import type { PlaceEntry } from '../places/data'
import { buildSketch, MAX_SKETCH_STATIONS, sketchInterior, updateSketchHistory, type SketchEdit, type SketchPoint } from './route-sketch'
import { RouteSketchMap } from './RouteSketchMap'
import { formatDistance, modeLabels } from './route-view'

type ManualMode = NonNullable<LegOption['manualMode']>
const manualModes = ['walk', 'transit', 'taxi', 'other'] as const

export function RouteSketch({ map, from, to, option, cancel, save }: {
  map?: Map; from: PlaceEntry; to: PlaceEntry; option?: LegOption; cancel: () => void;
  save: (fields: ReturnType<typeof buildSketch>, manual?: { durationMin: number; manualMode: ManualMode }) => void;
}) {
  const [history, setHistory] = useState<SketchPoint[][]>(() => [option ? sketchInterior(option.segments) : []])
  const [selected, setSelected] = useState<number>()
  const [form, setForm] = useState<'station' | 'details'>()
  const [error, setError] = useState('')
  const turns = history[history.length - 1]
  const selectedTurn = selected === undefined ? undefined : turns[selected]
  const atStationLimit = turns.filter(point => point.station).length >= MAX_SKETCH_STATIONS
  const walking = option?.kind === 'walk' || option?.manualMode === 'walk'
  const built = useMemo(() => buildSketch(from, to, turns, walking), [from, to, turns, walking])

  function edit(action: SketchEdit) {
    setHistory(current => updateSketchHistory(current, action))
    setSelected(undefined)
    setError('')
  }

  function finish(manual?: { durationMin: number; manualMode: ManualMode }) {
    try {
      const result = buildSketch(from, to, turns, walking || manual?.manualMode === 'walk')
      if (option?.kind === 'walk' && result.segments.length === 1) {
        result.segments[0].durationMin = option.segments.length === 1 ? option.segments[0].durationMin : option.durationMin
      }
      save(result, manual)
    } catch (error) {
      setError(error instanceof Error ? error.message : '無法儲存路線。')
    }
  }

  return <section className="place-detail route-sketch" aria-label={option ? '修改路線' : '手動描線'}>
    <RouteSketchMap map={map} from={from} to={to} turns={turns} walking={walking}
      complete={!!option || form === 'details'} editable={!form} selected={selected} edit={edit}
      select={index => { setSelected(index); setError('') }} />
    <header><h2>{option ? '修改路線' : '手動描線'}</h2><button onClick={cancel}>取消</button></header>
    <p>{from.name} → {to.name}</p>
    {form === 'station' ? <form onSubmit={event => {
      event.preventDefault()
      if (selected === undefined) return
      const name = String(new FormData(event.currentTarget).get('station')).trim()
      if (!name) { setError('請輸入站名。'); return }
      edit({ type: 'station', index: selected, name })
      setSelected(selected)
      setForm(undefined)
    }}>
      <label>站名<input name="station" defaultValue={selectedTurn?.station} maxLength={200} required /></label>
      <div className="buttons"><button type="button" onClick={() => { setForm(undefined); setError('') }}>返回描線</button>
        <button className="primary">儲存站點</button></div>
    </form> : form === 'details' ? <form onSubmit={event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const mode = manualModes.find(mode => mode === fields.get('mode'))
      const durationMin = (event.currentTarget.elements.namedItem('durationMin') as HTMLInputElement).valueAsNumber
      if (mode && Number.isFinite(durationMin) && durationMin >= 0) finish({ durationMin, manualMode: mode })
    }}>
      <label>交通方式<select name="mode" defaultValue="" required><option value="" disabled>選擇方式</option>
        {manualModes.map(mode => <option key={mode} value={mode}>{modeLabels[mode]}</option>)}
      </select></label>
      <label>時間（分鐘）<input name="durationMin" type="number" min="0" step="any" inputMode="decimal" required /></label>
      <div className="buttons"><button type="button" onClick={() => { setForm(undefined); setError('') }}>返回描線</button>
        <button className="primary">儲存方案</button></div>
    </form> : <>
      <p>{!option && '點地圖繼續描線。'}{option ? '在線上' : '在實線上'}
        點一下（觸控時按住）可插點，轉折點可直接拖曳。</p>
      <div className="buttons">
        <button disabled={history.length === 1} onClick={() => edit({ type: 'undo' })}>復原</button>
        <button className="primary" disabled={!map || (option !== undefined && history.length === 1)} onClick={() => {
          if (option) finish()
          else setForm('details')
        }}>完成</button>
      </div>
      {selected !== undefined && selectedTurn && <div className="buttons">
        <button disabled={!selectedTurn.station && atStationLimit} onClick={() => setForm('station')}>
          {selectedTurn.station ? '修改站名' : '標記站點'}</button>
        {selectedTurn.station && <button onClick={() => {
          edit({ type: 'station', index: selected })
          setSelected(selected)
        }}>取消站點</button>}
        <button onClick={() => edit({ type: 'delete', index: selected })}>刪除轉折點</button>
      </div>}
      {atStationLimit && <p>最多可標記 15 個中途站點（16 段）。</p>}
    </>}
    <p className="route-meta">路線距離 {formatDistance(built.distanceM)}</p>
    {error && <p role="alert">{error}</p>}
  </section>
}
