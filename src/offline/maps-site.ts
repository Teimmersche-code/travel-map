export const mapsOrigin = 'https://travel-map-ba5ce-tiles.web.app'
export const mapsProxy = '/__maps_site/'
export const mapsFileUrl = (file: string) => (import.meta.env?.DEV ? mapsProxy : mapsOrigin + '/') + file
