import { useEffect, useRef, useState } from 'react'
import maplibregl, { type StyleSpecification } from 'maplibre-gl'
import { FileSource, PMTiles, Protocol } from 'pmtiles'
import 'maplibre-gl/dist/maplibre-gl.css'
import positron from './positron.json'

const places = {
  '薩爾斯堡': [13.045, 47.8],
  'Freilassing（德國側）': [12.981, 47.841]
} satisfies Record<string, [number, number]>

const protocol = new Protocol()
let nextArchiveId = 0

class LocalFileSource extends FileSource {
  private readonly key = 'local-' + ++nextArchiveId

  override getKey() {
    return this.key
  }
}

maplibregl.addProtocol('pmtiles', async (request, controller) => {
  const key = request.url.match(/^pmtiles:\/\/(local-\d+)(?:\/\d+\/\d+\/\d+)?$/)?.[1]
  if (!key || !protocol.get(key)) throw new Error('請先選擇本機 PMTiles 檔案')
  return protocol.tile(request, controller)
})

function style(archive?: string): StyleSpecification {
  const original = structuredClone(positron) as unknown as StyleSpecification
  // Positron declares an unused raster source. None of its 55 layers uses it.
  const vector = original.sources.openmaptiles
  original.sources = { openmaptiles: archive ? { type: 'vector', url: 'pmtiles://' + archive } : vector }
  original.glyphs = location.origin + '/basemap/fonts/{fontstack}/{range}.pbf'
  original.sprite = location.origin + '/basemap/sprites/ofm'
  return original
}

export function Comparison({ record }: { record: (result: string) => void }) {
  const onlineBox = useRef<HTMLDivElement>(null)
  const localBox = useRef<HTMLDivElement>(null)
  const maps = useRef<maplibregl.Map[]>([])
  const [file, setFile] = useState<File>()
  const [online, setOnline] = useState(navigator.onLine)
  const [archive, setArchive] = useState<string>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!file) return
    const source = new LocalFileSource(file)
    const reader = new PMTiles(source)
    let active = true
    reader.getHeader().then(header => {
      if (!active) return
      if (header.tileType !== 1) throw new Error('檔案未含 MVT 向量圖磚')
      protocol.add(reader)
      setArchive(source.getKey())
      record('本機檔案 ' + file.name + '，' + file.size + ' bytes，縮放層級 ' + header.minZoom + '–' + header.maxZoom)
    }).catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false; protocol.tiles.delete(source.getKey()) }
  }, [file, record])

  useEffect(() => {
    const instances: maplibregl.Map[] = []
    let syncing = false
    const attach = (box: HTMLDivElement, label: string, source?: string) => {
      const map = new maplibregl.Map({
        container: box, style: style(source), center: places['薩爾斯堡'], zoom: 13,
        attributionControl: false
      })
      instances.push(map)
      map.on('load', () => record(label + '已載入'))
      map.on('error', event => {
        const message = label + '：' + event.error.message
        setError(message)
        record(message)
      })
      map.on('move', () => {
        if (syncing) return
        syncing = true
        try {
          for (const other of instances) {
            if (other !== map) other.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() })
          }
        } finally { syncing = false }
      })
    }
    try {
      if (online && onlineBox.current) attach(onlineBox.current, '線上底圖')
      if (archive && localBox.current) attach(localBox.current, '檔案底圖', archive)
    } catch (reason) { setError(String(reason)) }
    maps.current = instances
    return () => { maps.current = []; for (const map of instances) map.remove() }
  }, [archive, online, record])

  function recordViewport() {
    for (const map of maps.current) {
      const label = map.getContainer() === localBox.current ? '檔案底圖' : '線上底圖'
      if (!map.loaded()) {
        record(label + '尚在載入，請稍後再次記錄')
        continue
      }
      const center = map.getCenter()
      const features = map.queryRenderedFeatures()
      const roads = features.filter(feature => feature.sourceLayer === 'transportation')
      const buildings = features.filter(feature => feature.sourceLayer === 'building')
      const names = features.filter(feature => feature.sourceLayer === 'transportation_name')
        .map(feature => feature.properties.name).filter(Boolean)
      record(label + '，中心 ' + center.lng.toFixed(4) + ', ' + center.lat.toFixed(4) +
        '，縮放 ' + map.getZoom().toFixed(1) + '；畫面內交通圖徵 ' + roads.length +
        '、建築圖徵 ' + buildings.length + '、街道標籤 ' + [...new Set(names)].slice(0, 4).join('、'))
    }
  }

  function selectFile(selected?: File) {
    setError('')
    setArchive(undefined)
    setFile(selected)
  }

  return <section>
    <p>選擇已存在裝置上的 PMTiles。拖曳或縮放其中一張圖，另一張會跟著移動。</p>
    <p>如果裝置上還沒有檔案，請先<a href="/tiles/salzburg-bayern.pmtiles" download>下載跨境比對檔（約 10 MB）</a>，再從本機選取。</p>
    <label>本機 PMTiles <input type="file" accept=".pmtiles" onChange={e => selectFile(e.target.files?.[0])}/></label>
    <label><input type="checkbox" checked={online} onChange={e => setOnline(e.target.checked)}/> 顯示線上底圖</label>
    <div>{Object.entries(places).map(([name, center]) => <button key={name} onClick={() => maps.current[0]?.jumpTo({ center, zoom: 14 })}>{name}</button>)}</div>
    <button onClick={recordViewport}>記錄目前視角與圖徵</button>
    {error && <p role="alert">{error}</p>}
    <div className="maps">
      {online && <div><h3>OpenFreeMap 線上底圖</h3><div ref={onlineBox} className="map"/></div>}
      <div><h3>Planetiler 底圖</h3>{!archive && <p>請先選取檔案。</p>}<div ref={localBox} className="map" hidden={!archive}/></div>
    </div>
  </section>
}
