'use client'

import { useState } from 'react'
import { Phone, Ellipsis } from 'lucide-react'
import type { DirectDial } from './AtlasGeminiOwnerEntry'
import css from './AtlasDirectDial.module.css'

export function AtlasDialButton({ dial, local }: { dial: DirectDial['start']; local: () => void }) {
  const [more, setMore] = useState(false)
  return (
    <div className={css.dial}>
      <div className={css.row}>
        <button type="button" className={css.start} onClick={(event) => dial(event)}>
          <Phone size={18} aria-hidden="true" /> Starta samtal
        </button>
        <button
          type="button"
          aria-label="Fler samtalsval"
          title="Fler samtalsval"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </button>
      </div>
      {more ? (
        <div className={css.options}>
          <button type="button" onClick={(event) => dial(event, 'audio')}>
            Ring med enbart röst
          </button>
          <button type="button" onClick={local}>
            Dator och mejl lokalt på Hultgren
          </button>
          <a className="py-2 text-center text-cyan-200 underline underline-offset-4" href="/atlas/projektunderlag">
            Visa Atlas projektunderlag
          </a>
          <small>
            Betalt via Google Gemini. Ljud och aktuell vy delas i samtalet. Projektuppgifter och utdrag ur
            minnet och chattar hämtas på begäran. Du väljer själv om du vill dela skärmen. Google får en separat sökfråga vid webbsökning och sparar sökunderlaget i 30 dagar. Kraken tar emot valda kryptopar.
          </small>
        </div>
      ) : (
        <small>Gemini Live · Omnira, minne och webbsökning på begäran</small>
      )}
    </div>
  )
}
