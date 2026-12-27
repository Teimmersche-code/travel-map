import { addProtocol, type Map as TravelMap, type VectorTileSource, type MapSourceDataEvent } from 'maplibre-gl'
import { PMTiles, FileSource } from 'pmtiles'
import { listStored, readBlob, watchArchives } from '../offline/storage'
import { regionsForTile } from './offline-tiles'
import { onlineSource } from './style'

const localUrl = 'localmaps://catalog'
const onlineUrl = onlineSource.url!
async function openMaps() {
  const rows = await listStored()
  return (await Promise.all(rows.map(async item => {
    try {
      const file = await readBlob(item)
      const archive = new PMTiles(new FileSource(file instanceof File ? file : new File([file], item.key)))
      const header = await archive.getHeader()
      return { region: item.region, archive, header }
    } catch { return undefined }
  }))).filter(item => item !== undefined)
}
let archives: ReturnType<typeof openMaps> | undefined
addProtocol('localmaps', async ({ url }, { signal }) => {
  const items = await (archives ??= openMaps().catch(() => []))
  signal.throwIfAborted()
  if (url === localUrl) return { data: {
    tilejson: '3.0.0', tiles: ['localmaps://tiles/{z}/{x}/{y}'], minzoom: 0,
    maxzoom: items.length ? Math.max(...items.map(item => item.header.maxZoom)) : 14,
    bounds: [-180, -85.051129, 180, 85.051129],
  } }
  const match = /^localmaps:\/\/tiles\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
  if (!match) throw new Error('無法讀取離線圖磚。')
  const [z, x, y] = match.slice(1).map(Number)
  for (const item of regionsForTile(items, z, x, y)) {
    const tile = await item.archive.getZxy(z, x, y, signal)
    if (tile) return { data: tile.data }
  }
  return { data: new ArrayBuffer(0) }
})
export const initialBasemap = () => navigator.onLine ? onlineSource : { ...onlineSource, url: localUrl }

export function monitorBasemap(map: TravelMap) {
  let local = !navigator.onLine
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let checking: AbortController | undefined
  let mounted = true
  function switchSource(useLocal: boolean, force = false) {
    if (!mounted || (local === useLocal && !force)) return
    local = useLocal
    failures = 0
    clearTimeout(timer)
    checking?.abort()
    if (useLocal) archives = undefined
    map.getSource<VectorTileSource>('openmaptiles')?.setUrl(local ? localUrl : onlineUrl)
    if (local && navigator.onLine) timer = setTimeout(probe, 30_000)
  }
  // While falling back, check only the tile currently under the map centre.
  async function probe() {
    if (!mounted || !navigator.onLine || !local) return
    const controller = new AbortController()
    checking = controller
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      const response = await fetch(onlineUrl, { signal: controller.signal, cache: 'no-store' })
      if (!response.ok) throw new Error()
      const info = await response.json()
      const z = Math.max(info.minzoom ?? 0, Math.min(info.maxzoom ?? 14, Math.floor(map.getZoom())))
      const n = 2 ** z, { lng, lat } = map.getCenter().wrap()
      const x = Math.min(n - 1, Math.max(0, Math.floor((lng + 180) / 360 * n)))
      const y = Math.min(n - 1, Math.max(0, Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)))
      const url = new URL(info.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y), onlineUrl)
      const tile = await fetch(url, { signal: controller.signal })
      if (tile.ok && (await tile.arrayBuffer()).byteLength && mounted && !controller.signal.aborted) switchSource(false)
    } catch { /* Retry from the local map while the device reports a connection. */ }
    finally {
      clearTimeout(timeout)
      if (checking === controller) {
        checking = undefined
        if (mounted && local && navigator.onLine) { clearTimeout(timer); timer = setTimeout(probe, 30_000) }
      }
    }
  }
  const offline = () => switchSource(true, true)
  const online = () => switchSource(false, true)
  const visible = () => {
    if (document.visibilityState !== 'visible') return
    if (!navigator.onLine) offline()
    else if (local) { clearTimeout(timer); if (!checking) void probe() }
    else online()
  }
  const changed = () => { archives = undefined; if (local) switchSource(true, true) }
  const sourceError = (event: { sourceId?: string; tile?: unknown }) => {
    if (local || event.sourceId !== 'openmaptiles') return
    // Failed TileJSON prevents all tile requests. Tile errors require three consecutive failures.
    if (!event.tile || ++failures >= 3) switchSource(true)
  }
  const success = (event: MapSourceDataEvent) => {
    if (event.sourceId === 'openmaptiles' && event.sourceDataType === 'content' && event.tile) failures = 0
  }
  const sync = () => map.getSource<VectorTileSource>('openmaptiles')?.url !== (local ? localUrl : onlineUrl) && switchSource(local, true)
  map.on('style.load', sync)
  map.on('error', sourceError)
  map.on('sourcedata', success)
  window.addEventListener('offline', offline)
  window.addEventListener('online', online)
  document.addEventListener('visibilitychange', visible)
  const stop = watchArchives(changed)
  return () => {
    mounted = false
    archives = undefined
    clearTimeout(timer); checking?.abort(); stop()
    map.off('style.load', sync); map.off('error', sourceError); map.off('sourcedata', success)
    window.removeEventListener('offline', offline); window.removeEventListener('online', online)
    document.removeEventListener('visibilitychange', visible)
  }
}
