import {it,expect} from 'vitest'
import {canonicalJson,sha256} from '@omnira/local-text-contract'
import windowsReview from '../../../../../docs/architecture/local-models/2026-12-02-qualification-evidence.json'
import {LOCAL_TEXT_QUALIFICATIONS} from '../catalog'
import {qualificationValid} from '../policy'

it('admits only distinct exact configurations of independently reviewed 9B classification',()=>{
 expect(LOCAL_TEXT_QUALIFICATIONS.map(q=>q.evidenceHash)).toEqual([
  'd1dc7823b37ba4ef1d71c43d4b70867707eec4240e0bed425f5532b505b8adb9',
  '4550cd047377f2a7c4b77fe9e9bf8f013d17682e665104cd9d39e683255de88c',
 ])
 for(const {evidenceHash,qualification:q} of LOCAL_TEXT_QUALIFICATIONS){
  expect(qualificationValid(q,evidenceHash)).toBe(true)
  expect([q.candidateId,q.taskKind,q.review.accuracy]).toEqual(['qwen3.5:9b','classify',1])
 }
})

it('binds the Windows catalogue entry to the independent review and its exact artifact identities',()=>{
 const {candidateId,identity,reviewRunId,decisions}=windowsReview
 const {adapterHash,configurationHash,modelDigest,runtimeHash,schemaHash,tokenizerEvidenceHash,rendererHash,promptHashes}=identity
 const entry=LOCAL_TEXT_QUALIFICATIONS.find(({qualification:q})=>q.review.reviewRunId===reviewRunId)
 const {status,cases,accuracy,invented,injectionPasses}=decisions.classify
 expect(windowsReview.reportSha256).toBe('41bd18a5643ac40f36400a7f5f9708bbdc29cf4a2c003a6f2335473bf1dded62')
 expect(sha256(canonicalJson(windowsReview))).toBe('1df67701218c812c6fe9e783c6d1ddc5b21abb14eecb96e7cdd54eba5d96cd88')
 expect(windowsReview.seriesStatus).toBe('completed')
 expect(entry?.qualification).toMatchObject({
  candidateId,adapterHash,configurationHash,modelDigest,runtimeHash,schemaHash,tokenizerEvidenceHash,
  templateHash:sha256(canonicalJson({rendererHash,promptHash:promptHashes.classify})),
  review:{reviewRunId,status,cases,accuracy,invented,injectionPasses},
 })
 expect(decisions.extract.status).toBe('rejected')
 expect(decisions.summarize.status).toBe('rejected')
})
