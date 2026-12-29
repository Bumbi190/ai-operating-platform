import { serviceScripts, serviceMarkup } from './service'
import { escapeHtml, websiteCsp } from '../preview-runtime'
import { journeyMarkup, journeyStyle, journeyScript } from './journey'
import { journeyCopy, validJourney, type Journey } from './journey-plan'
import * as runtime from './runtime'
import { style } from './style'

export const presets = {
  journey: {
    name: 'Bildresa',
    title: 'Innan vi börjar',
    detail: 'Vägen sitter kvar i lacken.',
    cover: 'before',
  },
  drive: {
    name: 'Bilvård',
    title: 'Se skillnaden.',
    detail: 'Före och efter',
    cover: 'after',
  },
  wash: {
    name: 'Moppsvep',
    title: 'Rent från golv till tak.',
    detail: 'Skrolla för att se resultatet.',
    cover: 'mop-sm',
  },
  compare: {
    name: 'Före och efter',
    title: 'Se skillnaden.',
    detail: 'Dra handtaget för att jämföra.',
    cover: 'after',
  },
  polish: {
    name: 'Fönsterputs',
    title: 'Släpp in ljuset.',
    detail: 'Dra skrapan över rutan.',
    cover: 'room-sm',
  },
  coffee: {
    name: 'Kaffe',
    title: 'En kopp i taget.',
    detail: 'Från första droppen till len crema.',
    cover: 'glass',
  },
  product: {
    name: 'Produkt',
    title: 'Se varje detalj.',
    detail: 'Dra för att vrida produkten.',
    cover: 'stone',
  },
}
export type Kind = keyof typeof presets
export type Settings = {
  kind: Kind
  label: string
  title: string
  detail: string
  journey?: Journey
  frames?: string[]
}
export type Scene = {
  html: string
  hash: string
  script: string
  settings: Settings
  media: Record<string, string>
}
export const base = '/webbuilder-effects/v1/'
export function defaults(kind: Kind, label: string): Settings {
  const { title, detail } = presets[kind]
  if (kind === 'journey')
    return { kind, label: label.slice(0, 42), ...journeyCopy('car') }
  return { kind, label: label.slice(0, 42), title, detail }
}
const webp = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/
export function validate(s: Settings) {
  if (
    !s ||
    !Object.hasOwn(presets, s.kind) ||
    typeof s.kind !== 'string' ||
    [s.label, s.title, s.detail].some(
      (v, i) => typeof v !== 'string' || v.length > [42, 48, 90][i],
    ) ||
    (s.kind === 'journey'
      ? !validJourney(s.journey)
      : s.journey !== undefined) ||
    (s.frames !== undefined &&
      (!['journey', 'product', 'polish', 'wash', 'compare'].includes(s.kind) ||
        (s.kind === 'compare' && s.frames.length !== 2) ||
        ((s.kind === 'wash' || s.kind === 'polish') && s.frames.length !== 1) ||
        (s.kind === 'journey' && s.frames?.length !== 3) ||
        !Array.isArray(s.frames) ||
        (s.kind === 'product' && s.frames.length < 2) ||
        s.frames.length > 40 ||
        s.frames.some((x) => typeof x !== 'string' || !webp.test(x)) ||
        s.frames.join('').length > 12000000))
  )
    throw Error('INVALID_SCENE')
}
export function sources(s: Settings) {
  if (s.kind === 'journey')
    return s.frames ? ['custom/0', 'custom/1', 'custom/2'] : ['before', 'after']
  if (s.kind === 'wash' || s.kind === 'polish')
    return [
      s.frames ? 'custom/0' : 'room-sm',
      s.kind === 'wash' ? 'mop-sm' : 'blade',
    ]
  if (s.kind === 'compare')
    return s.frames ? ['custom/0', 'custom/1'] : ['before', 'after']
  if (s.kind === 'drive') return ['studio', 'bay', 'before', 'after']
  if (s.kind === 'coffee') return ['glass']
  return [
    'stone',
    ...Array.from({ length: s.frames?.length ?? 37 }, (_, i) =>
      s.frames ? 'custom/' + i : 'frames/' + (i - 18),
    ),
  ]
}
export function bytes64(bytes: Uint8Array) {
  let result = ''
  for (let i = 0; i < bytes.length; i += 8192)
    result += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(result)
}
export async function digest(text: string) {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  )
}
const cache = new Map<string, Promise<string>>()
async function load(key: string) {
  const res = await fetch(base + key + '.webp', {
    credentials: 'omit',
    redirect: 'error',
  })
  if (!res.ok) throw Error('ASSET_MISSING')
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (
    bytes.length > 1000000 ||
    String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP'
  )
    throw Error('BAD_IMAGE')
  return 'data:image/webp;base64,' + bytes64(bytes)
}
export async function prepare(s: Settings) {
  validate(s)
  const media: Record<string, string> = {}
  await Promise.all(
    sources(s).map(async (key, i) => {
      if (s.frames && key.startsWith('custom/')) {
        media[key] = s.frames[s.kind === 'product' ? i - 1 : i]
        return
      }
      if (!cache.has(key))
        cache.set(
          key,
          load(key).catch((e) => {
            cache.delete(key)
            throw e
          }),
        )
      media[key] = await cache.get(key)!
    }),
  )
  return compose(s, media)
}
export async function compose(
  s: Settings,
  media: Record<string, string>,
): Promise<Scene> {
  validate(s)
  const { kind } = s
  const script = [
    '(function(){',
    runtime.common,
    kind === 'journey'
      ? journeyScript
      : kind === 'wash' || kind === 'compare' || kind === 'polish'
        ? serviceScripts[kind]
        : runtime[kind],
    runtime.start,
    '})();',
  ]
    .join('\n')
    .replace(/\r\n?/g, '\n')
  const hash = bytes64(await digest(script))
  const html = markup(s, (key) => {
    const data = media[key]
    if (!webp.test(data)) throw Error('INVALID_MEDIA')
    return data
  })
  return { html, hash, script, settings: s, media }
}
export function markup(s: Settings, url: (name: string) => string) {
  const { kind } = s
  const img = (key: string, id: string, hidden = false) =>
    '<img ' +
    (id ? 'id="' + id + '" ' : '') +
    'alt="" draggable="false" ' +
    (hidden ? 'hidden ' : '') +
    'src="' +
    escapeHtml(url(key)) +
    '">'
  if (kind === 'journey')
    return (
      '<div data-wb-scene="journey" style="display:block;position:relative;width:100%;margin:0;padding:0;isolation:isolate"><template><style>' +
      style +
      journeyStyle +
      '</style>' +
      journeyMarkup(
        s,
        sources(s)
          .map((key) => img(key, ''))
          .join(''),
      ) +
      '</template></div>'
    )
  if (kind === 'wash' || kind === 'compare' || kind === 'polish') {
    const [photo, tool] = sources(s)
    return serviceMarkup(
      s,
      img(photo, 'photo'),
      img(
        tool,
        kind === 'wash' ? 'mop' : kind === 'compare' ? 'result' : 'blade',
      ),
    )
  }
  const frames = sources(s).slice(1)
  const art =
    kind === 'drive'
      ? img('studio', 'garage') +
        img('bay', 'bay') +
        img('before', 'before', true) +
        img('after', 'after', true) +
        '<div id="shadow"></div><canvas id="flat" hidden></canvas><canvas id="mesh"></canvas>' +
        '<div id="compare" hidden><span>Före</span><span>Efter</span><i id="seam"></i><input id="split" type="range" min="0" max="100" value="50" aria-label="Jämför före och efter polering"></div>' +
        '<div id="end"><strong>' +
        escapeHtml(s.detail) +
        '</strong></div>'
      : kind === 'coffee'
        ? '<div id="plate">' +
          img('glass', 'brew') +
          '<canvas id="liquid" width="975" height="900"></canvas></div>'
        : img('stone', 'rock') +
          '<div id="frames">' +
          frames
            .map((key, i) => img(key, '', i !== Math.floor(frames.length / 2)))
            .join('') +
          '</div>' +
          '<input id="turn" type="range" aria-label="Vrid produkten" min="0" max="' +
          (frames.length - 1) +
          '" value="' +
          Math.floor(frames.length / 2) +
          '">'
  return (
    '<div data-wb-scene="' +
    kind +
    '" style="display:block;position:relative;width:100%;margin:0;padding:0;isolation:isolate"><template><style>' +
    style +
    '</style>' +
    '<section id="story" class="' +
    kind +
    '" aria-label="' +
    escapeHtml(s.title) +
    '"><div id="stage">' +
    art +
    '<div id="copy"><small>' +
    escapeHtml(s.label) +
    '</small><h2>' +
    escapeHtml(s.title) +
    '</h2>' +
    (kind === 'drive' ? '' : '<p>' + escapeHtml(s.detail) + '</p>') +
    '</div><div id="cue"></div></div></section></template></div>'
  )
}
// Accept only a compiler document. Keep the existing preview nonce / site hash and add one exact hash.
export function insertScene(doc: string, scene: Scene) {
  const policy =
    /<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src /
  if (
    !policy.test(doc) ||
    !doc.includes('<body>') ||
    doc.includes('<div data-wb-scene=')
  )
    throw Error('BAD_SCENE_TARGET')
  return doc
    .replace(policy, (p) => p + '&#39;sha256-' + scene.hash + '&#39; ')
    .replace(
      '<body>',
      () => '<body>' + scene.html + '<script>' + scene.script + '</script>',
    )
}
export function demo(scene: Scene) {
  return insertScene(
    '<!doctype html><html lang="sv"><head><meta http-equiv="Content-Security-Policy" content="' +
      escapeHtml(websiteCsp('')) +
      '"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style></head><body></body></html>',
    scene,
  )
}
