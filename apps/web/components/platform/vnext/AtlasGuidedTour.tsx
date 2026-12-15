'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { GUIDED_TOUR, tourHref } from '@/lib/atlas/demo/guided-tour.mjs'

/** Strictly local narration and navigation through an immutable list of views. */
export function AtlasGuidedTour() {
  const router = useRouter()
  const path = usePathname()
  const [index, setIndex] = useState<number|null>(null)
  const [quiet, setQuiet] = useState(false)
  const [last, setLast] = useState(false)
  const entered = useRef<string|null>(null)
  const step = index === null ? null : GUIDED_TOUR[index]
  const speech = useRef<SpeechSynthesisUtterance|null>(null)

  function stop() {
    setIndex(null)
    entered.current = null
  }

  function go(to:number) {
    const next = GUIDED_TOUR[to]
    if (!next) {
      stop()
      setLast(true)
      return
    }
    const href = tourHref(next)
    if (!href) return
    entered.current = path
    setIndex(to)
    if (path !== next.path) router.push(href)
  }

  useEffect(() => {
    if (index === null || !step) return
    if (path !== step.path) {
      if (path !== entered.current) {
        setIndex(null)
        entered.current = null
        return
      }
      const deadline = window.setTimeout(() => {
        setIndex(null)
        entered.current = null
      }, 12000)
      return () => window.clearTimeout(deadline)
    }

    entered.current = path
    const synth = window.speechSynthesis
    let disposed = false
    let timer: number|undefined
    const advance = () => {
      if (disposed) return
      const next = GUIDED_TOUR[index + 1]
      const href = next && tourHref(next)
      if (!href) {
        entered.current = null
        setIndex(null)
        setLast(true)
        return
      }
      entered.current = path
      setIndex(index + 1)
      router.push(href)
    }
    const readTime = Math.max(6500, step.narration.split(/\s+/).length * 480)
    const voice = quiet ? undefined : synth?.getVoices().find(v => v.localService && /^sv(?:-|$)/i.test(v.lang))
    if (voice && typeof window.SpeechSynthesisUtterance === 'function') {
      const phrase = new SpeechSynthesisUtterance(step.narration)
      speech.current = phrase
      phrase.voice = voice
      phrase.lang = voice.lang
      phrase.rate = 0.96
      const finish = (delay:number) => {
        if (disposed) return
        window.clearTimeout(timer)
        timer = window.setTimeout(advance, delay)
      }
      phrase.onend = () => finish(750)
      phrase.onerror = () => finish(readTime)
      timer = window.setTimeout(advance, Math.max(17000, readTime * 2))
      try { synth.speak(phrase) } catch { finish(readTime) }
    } else {
      timer = window.setTimeout(advance, readTime)
    }
    return () => {
      disposed = true
      window.clearTimeout(timer)
      if (speech.current) {
        speech.current = null
        synth?.cancel()
      }
    }
  }, [index, step, path, quiet, router])

  if (!step && path !== '/atlas' && !last) return null
  return (
    <aside id="guidad-rundtur" aria-label="Guidad rundtur" className={step || last
      ? 'fixed bottom-20 left-3 right-3 z-50 mx-auto max-w-xl rounded-2xl border border-cyan-400/40 bg-slate-950/95 p-4 text-white shadow-xl sm:left-6 sm:right-auto'
      : 'mx-4 mb-8 mt-4 rounded-xl border border-cyan-400/30 bg-slate-950/75 p-4 text-white'}>
      {step ? <>
        <p className="text-sm text-cyan-200">Rundtur {index! + 1}/{GUIDED_TOUR.length} · enhetens svenska röst om den finns</p>
        <p className="mt-1 font-semibold">{step.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-200" aria-live="polite">{step.narration}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="min-h-11 rounded-lg border px-3" onClick={stop}>Avsluta</button>
          <button type="button" className="min-h-11 rounded-lg bg-cyan-300 px-3 text-slate-950" onClick={() => go(index! + 1)}>Nästa</button>
        </div>
      </> : last ? <>
        <p role="status">Rundturen är klar.</p>
        <button type="button" className="mt-2 min-h-11 rounded-lg border px-3" onClick={() => setLast(false)}>Stäng</button>
      </> : <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="min-h-11 rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950" onClick={() => go(0)}>Starta guidad rundtur</button>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={quiet} onChange={e => setQuiet(e.target.checked)} /> Endast text</label>
        <p className="basis-full text-sm text-slate-300">Öppnar de riktiga sidorna i Omnira. Separat från Gemini Live.</p>
      </div>}
    </aside>
  )
}
