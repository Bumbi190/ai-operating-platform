import {it, expect} from 'vitest'
import {createWebsiteMockups, validateMockupReference} from './mockups'
import type {PlanContent} from './types'
import {websiteRasterContext, resolveWebsiteModelRasters} from '../model-rasters'
import {compileWebsiteArtifact} from '../artifact'
import type {BuildSnapshot} from '../types'

const plan:PlanContent={
  title:'Test & Bilvård', purpose:'Skapa en exklusiv webbplats för bilvård.', audience:'Intern målgrupp',
  pages:[{key:'home',title:'Startsida',purpose:'Presentera varumärket'},{key:'compare',title:'Före och efter',purpose:'Visa bilder'}],
  design:{style:'Svart premium',reference:null}, features:[], architecture:'Handtvätt och rekond',steps:[],domain:{registrar:'strato',requestedName:null}
}

it('keeps reference photos available through the model handoff without embedding them in the plan',()=>{
  const options=createWebsiteMockups(plan)
  expect(new Set(options.map(o=>o.draft.pages[0].bodyHtml)).size).toBe(3)
  for(const option of options){
    const snapshot={designReference:{canonicalDraft:option.canonicalDraft,sha256:option.sha256,mockupId:'test'}} as BuildSnapshot
    const draft=validateMockupReference(snapshot.designReference)
    expect(option.canonicalDraft).not.toMatch(/data:image|Intern målgrupp|Skapa en/)
    expect(option.canonicalDraft).toContain('Test &amp; Bilvård')
    expect(draft.css).toContain('prefers-reduced-motion')
    expect(websiteRasterContext(snapshot).assets).toHaveLength(2)
    const result=compileWebsiteArtifact(resolveWebsiteModelRasters(draft,snapshot))
    expect(result.pages[0].html.match(/data:image\/webp;base64/g)).toHaveLength(2)
  }
})
it('avoids publishing instructions and avoids using car photos outside detailing plans',()=>{
  for(const o of createWebsiteMockups({...plan,title:'Ljus',purpose:'Bygg en hemsida åt Ljus'})){
    expect(o.draft.pages[0].bodyHtml).not.toMatch(/Bygg en|Intern målgrupp|Presentera varumärket|atlas-asset:/)
    expect(o.draft.css).not.toContain('#e2bf7a')
  }
})
