export async function savePhoto(blob: Blob) {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('photoclone', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { autoIncrement: true })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
  await new Promise<void>((ok, no) => {
    const t = db.transaction('photos', 'readwrite')
    t.objectStore('photos').add({ blob, date: Date.now() })
    t.oncomplete = () => ok()
    t.onerror = t.onabort = () => no(t.error)
  }).finally(() => db.close())
}

export async function share(blob: Blob) {
  const file = new File([blob], `photoclone-${Date.now()}.jpg`, { type: 'image/jpeg' })
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return }
    catch (e) { if ((e as DOMException).name === 'AbortError') return }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file); a.download = file.name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
