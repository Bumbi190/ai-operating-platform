import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { describe, expect, it } from 'vitest'
import { AtlasSearchResult, type LiveSearchResult } from '../../components/platform/vnext/AtlasSearchResult'

const sample: LiveSearchResult = {
  answer: 'Senaste stängning\n<img src=x> & "test"',
  suggestions:
    '<style>.chip {color:blue}</style><a class="chip" href="https://www.google.com/search?q=OMX" target="_blank">OMX</a>',
  links: [{ title: 'Börsen <script>test</script>', url: 'https://nasdaq.com/example?q=OMX&x=2' }],
  asOf: '2026-12-20T08:13:00Z',
}

function render(patch: Partial<LiveSearchResult> = {}) {
  const html = renderToStaticMarkup(
    React.createElement(AtlasSearchResult, { result: { ...sample, ...patch } }),
  )
  const root = parseFragment(html)
  const attributes = (tag: string) => {
    const matches: Array<Record<string, string>> = []
    function visit(node: DefaultTreeAdapterMap['node']) {
      if ('tagName' in node && node.tagName === tag)
        matches.push(Object.fromEntries(node.attrs.map((a) => [a.name, a.value])))
      if ('childNodes' in node) node.childNodes.forEach(visit)
    }
    visit(root)
    return matches
  }
  return { html, attributes }
}

describe('Atlas Live web result', () => {
  it('displays the literal answer and the unchanged suggestions in a network-isolated, scriptless frame', () => {
    const { html, attributes } = render()
    expect(html).toContain('Senaste stängning\n&lt;img src=x&gt; &amp; &quot;test&quot;')
    expect(attributes('img')).toEqual([])
    expect(attributes('script')).toEqual([])
    const frames = attributes('iframe')
    expect(frames).toHaveLength(1)
    expect(frames[0].sandbox).toBe('allow-popups allow-popups-to-escape-sandbox')
    expect(frames[0].referrerpolicy).toBe('no-referrer')
    expect(frames[0].srcdoc).toContain('<base target="_blank">')
    expect(frames[0].srcdoc).toContain('<body>' + sample.suggestions + '</body>')
    for (const policy of [
      "default-src 'none'",
      "script-src 'none'",
      "form-action 'none'",
      "connect-src 'none'",
      "base-uri 'none'",
    ]) {
      expect(frames[0].srcdoc).toContain(policy)
    }
    expect(attributes('time')[0].datetime).toBe(sample.asOf)
  })

  it('links directly to HTTPS sources without exposing the opener or referrer', () => {
    const invalid = [
      'javascript:alert(1)',
      'data:text/html,test',
      'http://example.org',
      'https://user:pass@example.org',
      'https://localhost',
      'https://127.0.0.1',
      'https://[::1]',
      '//example.org',
      'https://a.internal',
      'https://host.local',
    ]
    const { attributes } = render({
      links: [...sample.links, ...invalid.map((url) => ({ title: 'Invalid', url }))],
    })
    expect(attributes('a')).toEqual([
      {
        href: sample.links[0].url,
        target: '_blank',
        rel: 'noopener noreferrer',
        referrerpolicy: 'no-referrer',
      },
    ])
  })

  it('never displays an unpaired answer', () => {
    for (const value of [
      { suggestions: '' },
      { answer: ' ' },
      { links: [] },
      { links: [{ title: 'Test', url: 'file:///test' }] },
    ]) {
      expect(render(value).html).toBe('')
    }
  })
})
