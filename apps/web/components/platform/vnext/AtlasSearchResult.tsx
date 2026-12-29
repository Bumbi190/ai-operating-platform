'use client'

import React from 'react'
import css from './AtlasSearchResult.module.css'

export type LiveSearchResult = {
  answer: string
  suggestions: string
  links: Array<{ title: string; url: string }>
  asOf: string
}

// Google's renderedContent must remain intact, next to its associated answer.
// The frame has an opaque origin, cannot execute code or navigate Omnira, and
// cannot fetch resources. Only the user's click can open a search destination.
const searchDocument = `<!doctype html><html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; frame-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<base target="_blank">
<style>body{margin:0}</style></head><body>`

function publicLink(link: LiveSearchResult['links'][number]) {
  if (typeof link?.title !== 'string' || !link.title.trim() || typeof link.url !== 'string') return false
  try {
    const url = new URL(link.url)
    const host = url.hostname.replace(/\.$/, '')
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      host.includes('.') &&
      !host.startsWith('[') &&
      !/\.(?:\d+|local|localhost|internal)$/i.test(host)
    )
  } catch {
    return false
  }
}

export function AtlasSearchResult({ result }: { result: LiveSearchResult }) {
  if (
    !result ||
    typeof result.answer !== 'string' ||
    !result.answer.trim() ||
    typeof result.suggestions !== 'string' ||
    !result.suggestions.trim() ||
    !Array.isArray(result.links)
  )
    return null
  const links = result.links.filter(publicLink)
  if (!links.length) return null
  const timestamp = Date.parse(result.asOf)
  return (
    <article aria-label="Webbsvar från Atlas" className={css.result}>
      <header>
        <strong>Webbsvar</strong>
        {Number.isFinite(timestamp) && (
          <time dateTime={result.asOf}>
            Hämtat{' '}
            {new Date(timestamp).toLocaleString('sv-SE', {
              timeZone: 'Europe/Stockholm',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        )}
      </header>
      <p className={css.answer} tabIndex={0}>
        {result.answer}
      </p>
      <iframe
        title="Sökförslag från Google"
        className={css.suggestions}
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={searchDocument + result.suggestions + '</body></html>'}
      />
      <ul aria-label="Källor">
        {links.map(({ title, url }, index) => (
          <li key={index}>
            <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
              {title}
            </a>
          </li>
        ))}
      </ul>
    </article>
  )
}
