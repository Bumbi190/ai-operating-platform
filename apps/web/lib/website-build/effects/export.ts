import { digest, insertScene, markup, type Scene } from './scene'
async function sha(text: string) {
  return Array.from(await digest(text), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}
type Entry = { path: string; type: string; sha256: string; bytes: number }
export async function packageWithScene(
  bytes: ArrayBuffer,
  href: string,
  scene: Scene,
  customerOnly = false,
) {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
  const manifests = zip.file(/^[a-z0-9][a-z0-9_-]{0,99}\/project\.json$/)
  if (manifests.length !== 1) throw Error('BAD_MANIFEST')
  const manifest = manifests[0]
  const data = JSON.parse(await manifest.async('string'))
  const root = data.folderName + '/'
  const url = new URL(href, 'https://local.invalid')
  if (
    data.format !== 'atlas-project.v1' ||
    manifest.name !== root + 'project.json' ||
    data.projectId !== url.searchParams.get('projectId') ||
    url.pathname !==
      '/api/website-builds/' +
        data.sessionId +
        '/revisions/' +
        data.preview.revisionId +
        '/export'
  )
    throw Error('WRONG_REVISION')
  const index = 'src/index.html'
  const original = await zip.file(root + index)!.async('string')
  const files: Entry[] = data.files
  if (files.find((f) => f.path === index)?.sha256 !== (await sha(original)))
    throw Error('BAD_HASH')
  async function write(path: string, content: string, type: string) {
    const entry = {
      path,
      type,
      sha256: await sha(content),
      bytes: new TextEncoder().encode(content).length,
    }
    const i = files.findIndex((f) => f.path === path)
    if (i >= 0) files[i] = entry
    else files.push(entry)
    zip.file(root + path, content)
  }
  // Preserve the server's artifact and its digest in previews/vN. Only src is deliverable.
  await write(index, insertScene(original, scene), 'text/html')
  const { frames, ...settings } = scene.settings
  data.startPageEffect = {
    version: 1,
    ...settings,
    customFrameCount: frames?.length ?? 0,
  }
  if (customerOnly) {
    // Whitelist only compiler-generated site paths. No brief, project identifiers or revision history.
    const site = new JSZip()
    for (const entry of files) {
      if (!/^src\/(?:[a-z][a-z0-9-]{0,49}\.html|website\.js)$/.test(entry.path))
        continue
      const text = await zip.file(root + entry.path)!.async('string')
      if ((await sha(text)) !== entry.sha256) throw Error('BAD_HASH')
      site.file(entry.path.slice(4), text)
    }
    return {
      name: data.folderName + '-webb.zip',
      blob: await site.generateAsync({ type: 'blob', compression: 'DEFLATE' }),
    }
  }
  await write('effects/scene.js', scene.script, 'application/javascript')
  await write(
    'effects/scene.html',
    markup(scene.settings, (name) => 'media/' + name + '.webp'),
    'text/html',
  )
  for (const [name, url] of Object.entries(scene.media)) {
    const path = 'effects/media/' + name + '.webp'
    const raw = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
    files.push({
      path,
      type: 'image/webp',
      bytes: raw.length,
      sha256: Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join(''),
    })
    zip.file(root + path, raw)
  }
  await write(
    'effects/README.md',
    [
      '# Startsidan',
      'Öppna src/index.html. Leverera endast innehållet i src till kunden.',
      'Originalversionen ligger i previews. Arbetsfilerna här är en separat kopia av startsidans effekt.',
      'Ändra text och bilder i WebBuilder och exportera på nytt. Skriptet är låst med SHA-256 i den exporterade sidans säkerhetspolicy.',
      'Projektfilen innehåller inställningarna. Kontrollera alltid bildrättigheter innan publicering.',
    ].join('\n\n'),
    'text/markdown',
  )
  zip.file(manifest.name, JSON.stringify(data, null, 2))
  return {
    name: data.folderName + '.zip',
    blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }),
  }
}
