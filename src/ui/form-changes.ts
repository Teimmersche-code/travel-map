// Form snapshots contain plain, serializable values in a stable field order.
export function hasFormChanges(opened: unknown, current: unknown) {
  return JSON.stringify(opened) !== JSON.stringify(current)
}
