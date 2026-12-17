import {it,expect} from 'vitest'
import {createWebsiteMockups} from './mockups'
import {validatePlanContent,compileStaticBrief,hashPlanContent} from './validation'
import {compileWebsiteArtifact} from '../artifact'
import {websiteUserMessage} from '../prompt'
import {resolveWebsiteModelRasters} from '../model-rasters'
import {renderPreviewDocument} from '../preview-runtime'
import type {PlanContent} from './types'
import type {BuildSnapshot} from '../types'
import {WEBSITE_PLANNING_TOOLS} from './chat-tools'

const plan:PlanContent={
 title:'Exempel Bilvård',purpose:'Bygg en sida för bilvård.',audience:'Bilägare',
 pages:[{key:'home',title:'Startsida',purpose:'Visa handtvätt'},{key:'compare',title:'Före och efter',purpose:'Visa resultat'}],
 design:{style:'Svart premium',reference:'Frostad glasyta och snedskurna bilder',composition:{headline:'Ny lyster.',intro:'Tvätt för hand.',action:'Se handtvätt',type:'contrast',model:'concept-car'}},
 features:[],architecture:'Statiskt sidpaket',steps:['Visa handtvätt'],domain:{registrar:'strato',requestedName:null}
}
it('offers bounded choices to Atlas, preserves composition through approval and keeps fonts out of model history',()=>{
 expect(JSON.stringify(WEBSITE_PLANNING_TOOLS)).toContain('"composition"')
 const p=validatePlanContent(plan)
 expect(compileStaticBrief(p)).toContain('Ny lyster.')
 const changed={...p,design:{...p.design,composition:{...p.design.composition,frame:'arch' as const}}}
 expect(hashPlanContent(p)).not.toBe(hashPlanContent(changed))
 for(const o of createWebsiteMockups(p)){
  expect(o.canonicalDraft).toContain('os-mark monogram')
  expect(o.canonicalDraft).toContain('backdrop-filter')
  expect(o.canonicalDraft).not.toContain('base64,')
  expect(o.draft.pages[0].behaviors.map(b=>b.kind)).toEqual(['spin','model3d'])
  const snapshot={brief:compileStaticBrief(p),feedback:[],designReference:{mockupId:'test',approvedPages:p.pages,canonicalDraft:o.canonicalDraft,sha256:o.sha256}} as unknown as BuildSnapshot
  const request=JSON.parse(websiteUserMessage(snapshot,null))
  expect(request.assets).toHaveLength(14)
  const built=compileWebsiteArtifact(resolveWebsiteModelRasters(request.designReference.draft,snapshot))
  expect(built.assets?.some(a=>a.kind==='vehicle3d-glb')).toBe(true)
  expect(renderPreviewDocument(built,'index','test')).toContain('data:font/woff')
  const history=websiteUserMessage({...snapshot,previousArtifact:built},null)
  expect(history).not.toContain('data:font/woff')
 }
})
it('adapts to a different project and honors explicit opt-outs without inventing products',()=>{
 const coffee={...plan,title:'Lilla Rosteri',purpose:'Kaffe',design:{style:'varmt',reference:'sigill',composition:{motion:'none' as const,headline:'Lokalt kaffe'}}}
 const options=createWebsiteMockups(coffee)
 for(const o of options){
  expect(o.canonicalDraft).toContain('os-mark seal')
  expect(o.canonicalDraft).toContain('Kaffeutrustning')
  expect(o.canonicalDraft).not.toMatch(/Exempel Bilvård|os-vehicle|@keyframes|Din bild här/)
 }
 const no3d={...plan,design:{...plan.design,style:'3D',composition:{model:'none' as const}}}
 expect(createWebsiteMockups(no3d)[0].draft.pages[0].behaviors).toEqual([])
})
it('offers a labelled photo sequence for fragrance without inventing a model',()=>{
 const scent={...plan,title:'Studio',purpose:'Parfym',design:{style:'elegant',reference:null}}
 const o=createWebsiteMockups(scent)[0]
 expect(o.draft.pages[0].behaviors.map(x=>x.kind)).toEqual(['spin'])
 expect(o.canonicalDraft).toContain('fem bildvinklar')
})
it.each([{logo:'url(x)'},{media:'atlas-asset:any'},{type:'<script>'},{headline:'<img>'},{action:'A'.repeat(33)},{approve:true},null])('rejects unknown composition data %j',composition=>{
 expect(()=>validatePlanContent({...plan,design:{...plan.design,composition}})).toThrow('INVALID_PLAN')
})
