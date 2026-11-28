import { useEffect, useState } from 'react'
import maplibregl, { type StyleSpecification } from 'maplibre-gl'
import { FileSource, PMTiles, Protocol } from 'pmtiles'
import 'maplibre-gl/dist/maplibre-gl.css'
import positron from './positron.json'

export const salzburg: [number, number] = [13.045, 47.8]
export const freilassing: [number, number] = [12.981, 47.841]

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

export function basemapStyle(archive?: string): StyleSpecification {
  const original = structuredClone(positron) as unknown as StyleSpecification
  // Positron declares an unused raster source. None of its 55 layers uses it.
  const vector = original.sources.openmaptiles
  original.sources = { openmaptiles: archive ? { type: 'vector', url: 'pmtiles://' + archive } : vector }
  original.glyphs = location.origin + '/basemap/fonts/{fontstack}/{range}.pbf'
  original.sprite = location.origin + '/basemap/sprites/ofm'
  return original
}

export function useLocalArchive(file: File | undefined, record: (result: string) => void, onError: (message: string) => void) {
  const [archive, setArchive] = useState<{ file: File, key: string }>()
  useEffect(() => {
    if (!file) return
    const source = new LocalFileSource(file)
    const reader = new PMTiles(source)
    let active = true
    reader.getHeader().then(header => {
      if (!active) return
      if (header.tileType !== 1) throw new Error('檔案未含 MVT 向量圖磚')
      protocol.add(reader)
      setArchive({ file, key: source.getKey() })
      record('本機檔案 ' + file.name + '，' + file.size + ' bytes，縮放層級 ' + header.minZoom + '–' + header.maxZoom)
    }).catch(reason => { if (active) onError(String(reason)) })
    return () => {
      active = false
      protocol.tiles.delete(source.getKey())
    }
  }, [file, record, onError])
  return archive?.file === file ? archive?.key : undefined
}
