import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { compileWebsiteArtifact, makePreviewDocument } from '../artifact'
import { assembleProjectExport } from '../project-export'
import {
  defaults,
  compose,
  insertScene,
  sources,
  validate,
  type Kind,
} from './scene'
import { packageWithScene } from './export'

const site = compileWebsiteArtifact({
  format: 'static-website.v1',
  title: 'Kund',
  pages: [
    {
      key: 'index',
      title: 'Hem',
      bodyHtml: '<h1>Hem</h1>',
      css: '',
      behaviors: [],
    },
    {
      key: 'info',
      title: 'Om',
      bodyHtml: '<p>Text</p>',
      css: '',
      behaviors: [],
    },
  ],
})
const image = 'data:image/webp;base64,UkI='
function scene(kind: Kind) {
  const s = defaults(kind, '</script><img src=x onerror=alert(1)>$&')
  return compose(s, Object.fromEntries(sources(s).map((k) => [k, image])))
}
describe('WebBuilder start page effects', () => {
  it.each(['drive', 'coffee', 'product'] as const)(
    'adds only the selected %s script to the sandbox',
    async (kind) => {
      const effect = await scene(kind)
      const doc = insertScene(
        makePreviewDocument(site, 'index', 'token'),
        effect,
      )
      const hash = createHash('sha256').update(effect.script).digest('base64')
      expect(doc).toContain(
        'script-src &#39;sha256-' + hash + '&#39; &#39;nonce-',
      )
      expect(doc).toContain('connect-src &#39;none&#39;')
      expect(doc).not.toContain('<img src=x')
      expect(doc).toContain(
        '&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;$&amp;',
      )
      expect(doc.match(/data:image\/webp/g)).toHaveLength(
        { drive: 4, coffee: 1, product: 38 }[kind],
      )
      expect(() => insertScene(doc, effect)).toThrow()
      expect(() => insertScene('<body>unsafe</body>', effect)).toThrow()
    },
  )
  it('rejects invalid local settings and remote URLs', () => {
    expect(() =>
      validate({
        ...defaults('product', ''),
        frames: ['https://example.org/a', image],
      }),
    ).toThrow()
    expect(() =>
      validate({ ...defaults('coffee', ''), frames: [image, image] }),
    ).toThrow()
    expect(() =>
      validate({ ...defaults('coffee', ''), kind: 'constructor' as Kind }),
    ).toThrow()
  })
  it('preserves revision history and hashes while adding a portable scene only to src/index.html', async () => {
    const data = await assembleProjectExport({
      projectId: 'p',
      projectName: 'Kund',
      folderName: 'kund',
      sessionId: 's',
      revisionId: 'r',
      revisionNumber: 1,
      brief: 'Kund',
      location: null,
      planRevision: null,
      artifact: site,
    })
    const url = '/api/website-builds/s/revisions/r/export?projectId=p'
    const effect = await scene('coffee')
    const bytes = new Uint8Array(data).buffer
    await expect(packageWithScene(bytes, url + '2', effect)).rejects.toThrow(
      'WRONG_REVISION',
    )
    const customer = await packageWithScene(bytes, url, effect, true)
    const delivery = await JSZip.loadAsync(await customer.blob.arrayBuffer())
    expect(Object.keys(delivery.files).sort()).toEqual([
      'index.html',
      'info.html',
      'website.js',
    ])
    expect(await delivery.file('index.html')!.async('string')).toBe(
      insertScene(site.pages[0].html, effect),
    )
    const { blob } = await packageWithScene(bytes, url, effect)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const read = (path: string) => zip.file('kund/' + path)!.async('string')
    expect(await read('previews/v1/index.html')).toBe(site.pages[0].html)
    expect(await read('src/info.html')).toBe(site.pages[1].html)
    expect(await read('src/index.html')).toBe(
      insertScene(site.pages[0].html, effect),
    )
    const manifest = JSON.parse(await read('project.json'))
    expect(manifest.preview.artifactSha256).toBe(site.sha256)
    for (const entry of manifest.files) {
      const file = await zip.file('kund/' + entry.path)!.async('uint8array')
      expect(entry.sha256).toBe(createHash('sha256').update(file).digest('hex'))
      expect(entry.bytes).toBe(file.length)
    }
  })
})
