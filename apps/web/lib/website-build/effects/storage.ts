import { validate, type Settings } from './scene'

// Per operator and project, including local product photos. Never write into a build revision.
export async function selection(
  key: string,
  value?: Settings | null,
): Promise<Settings | null> {
  if (value) validate(value)
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('webbuilder-effects', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('selections')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise<Settings | null>((resolve, reject) => {
      const tx = db.transaction(
        'selections',
        value === undefined ? 'readonly' : 'readwrite',
      )
      const store = tx.objectStore('selections')
      const req =
        value === undefined
          ? store.get(key)
          : value === null
            ? store.delete(key)
            : store.put(value, key)
      tx.oncomplete = () =>
        resolve(value === undefined ? (req.result ?? null) : value)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export async function importFrames(files: File[], minimum = 2) {
  if (files.length < minimum || files.length > 40) throw Error('FRAME_COUNT')
  const urls: string[] = []
  let aspect = 0,
    total = 0
  for (const file of files.sort((a, b) =>
    a.name.localeCompare(b.name, 'sv', { numeric: true }),
  )) {
    if (
      !['image/webp', 'image/jpeg', 'image/png'].includes(file.type) ||
      file.size > 8000000
    )
      throw Error('BAD_FILE')
    const bitmap = await createImageBitmap(file)
    try {
      const ratio = bitmap.width / bitmap.height
      if (
        (aspect && Math.abs(aspect - ratio) > 0.005) ||
        bitmap.width * bitmap.height > 25000000
      )
        throw Error('SIZE_MISMATCH')
      aspect = ratio
      const c = document.createElement('canvas'),
        scale = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height))
      c.width = Math.round(bitmap.width * scale)
      c.height = Math.round(bitmap.height * scale)
      c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height)
      const url = c.toDataURL('image/webp', 0.88)
      total += url.length
      if (!url.startsWith('data:image/webp;') || total > 12000000)
        throw Error('LIMIT')
      urls.push(url)
    } finally {
      bitmap.close()
    }
  }
  return urls
}
