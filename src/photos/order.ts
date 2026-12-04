import { photoLimit } from './process.ts'

type OrderedPhoto = { id: string; order: number }

export function photoOrderChanges(photos: OrderedPhoto[]) {
  return photos.flatMap((photo, order) => photo.order === order ? [] : [{ id: photo.id, order }])
}

export function appendPhotoOrders(photos: OrderedPhoto[], amount: number) {
  if (amount < 1 || photos.length + amount > photoLimit) throw new Error('每個地點最多可加入 5 張照片')
  const start = Math.max(-1, ...photos.map(photo => photo.order)) + 1
  const normalize = start + amount > photoLimit
  return {
    changes: normalize ? photoOrderChanges(photos) : [],
    orders: Array.from({ length: amount }, (_, index) => (normalize ? photos.length : start) + index),
  }
}
