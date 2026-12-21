import type { Map } from 'maplibre-gl'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LegOption } from '../model'
import type { PlaceEntry } from '../places/data'
import { buildSketch, manualDuration, MAX_SKETCH_STATIONS, sketchInterior, updateSketchHistory, type SketchEdit, type SketchPoint } from './route-sketch'
import { RouteSketchMap } from './RouteSketchMap'
import { formatDistance, modeLabels } from './route-view'
import { ActionButton, BottomSheet, FormTopBar, GroupCard, Icon, TopBar, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'

type ManualMode = NonNullable<LegOption['manualMode']>
const manualModes = ['walk', 'transit', 'taxi', 'other'] as const

export function RouteSketch({ map, from, to, option, cancel, save }: {
  map?: Map; from: PlaceEntry; to: PlaceEntry; option?: LegOption; cancel: () => void;
  save: (fields: ReturnType<typeof buildSketch>, manual?: { durationMin: number | null; manualMode: ManualMode }) => void;
}) {
  const [history, setHistory] = useState<SketchPoint[][]>(() => [option ? sketchInterior(option.segments) : []])
  const [selected, setSelected] = useState<number>()
  const [form, setForm] = useState<'station' | 'details'>()
  const [error, setError] = useState('')
  const [manualMode, setManualMode] = useState<ManualMode>()
  // Undefined follows the travel mode. An empty string is an explicitly cleared estimate.
  const [durationInput, setDuration] = useState<string>()
  const [stationName, setStationName] = useState('')
  const turns = history[history.length - 1]
  const selectedTurn = selected === undefined ? undefined : turns[selected]
  const walking = option?.kind === 'walk' || option?.manualMode === 'walk'
  const built = useMemo(() => buildSketch(from, to, turns, walking), [from, to, turns, walking])
  const durationText = manualDuration(manualMode, built.distanceM, durationInput)
  const dismiss = useFormDismiss(form === 'station' ? stationName : form === 'details' ? [manualMode, durationText] : '',
    form === 'station' ? selectedTurn?.station ?? '' : form === 'details' ? [undefined, ''] : '')
  const atStationLimit = turns.filter(point => point.station).length >= MAX_SKETCH_STATIONS
  const workspace = map?.getContainer().closest('.trip-workspace')

  function backToSketch() {
    dismiss.request(() => {
      setForm(undefined)
      setError('')
      setManualMode(undefined)
      setDuration(undefined)
    })
  }

  function edit(action: SketchEdit) {
    setHistory(current => updateSketchHistory(current, action))
    setSelected(undefined)
    setError('')
  }

  function finish(manual?: { durationMin: number | null; manualMode: ManualMode }) {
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
    {workspace && createPortal(<TopBar className="trip-header sketch-top" leading={<ActionButton className="ui-text" onClick={() => dismiss.request(cancel)}>取消</ActionButton>}
      title={<h2>{from.name} → {to.name}</h2>} actions={<ActionButton variant="icon" aria-label="復原" disabled={history.length === 1 || !!form}
        onClick={() => edit({ type: 'undo' })}><Icon name="undo" /></ActionButton>} />, workspace)}
    {form === 'station' ? <form onSubmit={event => {
      event.preventDefault()
      if (selected === undefined) return
      const name = stationName.trim()
      if (!name) { setError('請輸入站名。'); return }
      edit({ type: 'station', index: selected, name })
      setSelected(selected)
      setForm(undefined)
    }}>
      <FormTopBar title={selectedTurn?.station ? '修改站名' : '標記為站點'} cancel={backToSketch} submit="儲存" disabled={!stationName.trim()} />
      <GroupCard rows><label className="ui-field-row"><span>站名</span><input value={stationName} onChange={event => setStationName(event.target.value)}
        maxLength={200} required /></label></GroupCard>
    </form> : form === 'details' ? <BottomSheet title="新增手動方案" backLabel="返回描線" close={backToSketch}>
      <form className="place-form" onSubmit={event => {
        event.preventDefault()
        if (manualMode) finish({ durationMin: durationText ? Number(durationText) : null, manualMode })
      }}>
        <div className="choice-tags" role="group" aria-label="交通方式">{manualModes.map(mode =>
          <ActionButton key={mode} aria-pressed={manualMode === mode} onClick={() => {
            if (mode !== manualMode && durationInput === '') setDuration(undefined)
            setManualMode(mode)
          }}>{modeLabels[mode]}</ActionButton>)}</div>
        <GroupCard rows>
          <div>
            <label className="ui-field-row"><span>時間（分鐘）</span><input name="durationMin" type="number" min="0" step="any" inputMode="decimal"
              value={durationText} onChange={event => setDuration(event.target.value)} aria-describedby="manual-time-hint" /></label>
            <small id="manual-time-hint" className="ui-fine-print">可參考 Google Maps</small>
          </div>
          <div className="ui-field-row"><span>路線距離</span><span>{formatDistance(built.distanceM)}</span></div>
        </GroupCard>
        {error && <WarningLine>{error}</WarningLine>}
        <ActionButton variant="primary" type="submit" disabled={!manualMode}>儲存方案</ActionButton>
      </form>
    </BottomSheet> : selected !== undefined && selectedTurn ? <>
      <header><strong>轉折點</strong><ActionButton variant="icon" aria-label="取消選取轉折點" onClick={() => setSelected(undefined)}><Icon name="close" /></ActionButton></header>
      <div className="buttons">
        {(!atStationLimit || selectedTurn.station) && <button onClick={() => { setStationName(selectedTurn.station ?? ''); setForm('station') }}>
          {selectedTurn.station ? '修改站名' : '標記為站點'}</button>}
        {selectedTurn.station && <button onClick={() => {
          edit({ type: 'station', index: selected })
          setSelected(selected)
        }}>取消站點</button>}
        <button className="danger" onClick={() => edit({ type: 'delete', index: selected })}>刪除</button>
      </div>
      {atStationLimit && !selectedTurn.station && <p>最多可標記 15 個中途站點。</p>}
    </> : <>
      <p>{!option && '點地圖繼續描線。'}在線上點一下（觸控時按住）可插點，轉折點可直接拖曳。</p>
      <p className="route-meta">路線距離 {formatDistance(built.distanceM)}</p>
      <ActionButton variant="primary" disabled={!map || (option !== undefined && history.length === 1)} onClick={() => {
        if (option) finish()
        else setForm('details')
      }}>完成</ActionButton>
    </>}
    {error && form !== 'details' && <WarningLine>{error}</WarningLine>}
    {dismiss.confirmation}
  </section>
}
