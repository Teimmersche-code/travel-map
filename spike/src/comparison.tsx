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
maplibregl.addProtocol('pmtiles', protocol.tile)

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
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const inputVersion = useRef(0)

  useEffect(() => {
    if (!file) return
    const reader = new PMTiles(new FileSource(file))
    let active = true
    reader.getHeader().then(header => {
      if (!active) return
      if (header.tileType !== 1) throw new Error('檔案未含 MVT 向量圖磚')
      protocol.add(reader)
      setArchive(reader.source.getKey())
      record('本機檔案 ' + file.name + '，' + file.size + ' bytes，縮放層級 ' + header.minZoom + '–' + header.maxZoom)
    }).catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false }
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
    inputVersion.current++
    setLoading(false)
    setError('')
    setArchive(undefined)
    setFile(selected)
  }

  async function loadHosted(name: 'salzburg' | 'salzburg-bayern') {
    const version = ++inputVersion.current
    setLoading(true)
    setError('')
    try {
      const listing = await fetch('/tiles/manifest.json')
      if (!listing.ok) throw new Error('無法讀取離線檔清單')
      const regions: { name: string, file: string, sizeBytes: number }[] = await listing.json()
      const region = regions.find(entry => entry.name === name)
      if (!region || region.file !== name + '.pmtiles') throw new Error('清單內沒有 ' + name + '.pmtiles')
      if (version !== inputVersion.current) return
      // Range requests on explicit selection. Use a local file for the offline comparison.
      const url = location.origin + '/tiles/' + region.file
      const header = await new PMTiles(url).getHeader()
      if (version !== inputVersion.current) return
      if (header.tileType !== 1) throw new Error('檔案未含 MVT 向量圖磚')
      setFile(undefined)
      setArchive(url)
      record('Hosting 檔案 ' + region.file + '，清單大小 ' + region.sizeBytes + ' bytes')
    } catch (reason) { if (version === inputVersion.current) setError(String(reason)) }
    finally { if (version === inputVersion.current) setLoading(false) }
  }
  return <section>
    <p>選擇本機產生的 PMTiles，拖曳或縮放其中一張圖，另一張會跟著移動。也可以讀取 Hosting 上的檔案比對。</p>
    <label>本機 PMTiles <input type="file" accept=".pmtiles" onChange={e => selectFile(e.target.files?.[0])}/></label>
    <button disabled={loading} onClick={() => loadHosted('salzburg-bayern')}>讀取 Hosting 跨境比對檔</button>
    <button disabled={loading} onClick={() => loadHosted('salzburg')}>讀取 Hosting 奧地利基準檔</button>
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
