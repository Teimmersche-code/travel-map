export function backupFilename(name: string, suffix: string, date = new Date()) {
  const safeName = name.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-').trim().replace(/[. ]+$/, '') || '行程'
  return safeName + '-' + new Intl.DateTimeFormat('sv-SE').format(date).replaceAll('-', '') + suffix
}

export async function saveBackup(file: File) {
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return }
    catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      // A browser may recognize the file type without exposing a share target.
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
