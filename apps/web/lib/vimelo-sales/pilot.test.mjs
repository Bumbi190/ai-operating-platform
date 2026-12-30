import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runVimeloSalesPilot, identityDigests, readOnlyDemoCatalog } from './pilot.mjs'

const project = { id: 'fixture:vimelo', slug: 'vimelo', executionPaused: false }
const candidate = (i = 1, overrides = {}) => ({
  id: 'fixture:' + i, projectId: project.id, source: 'synthetic-fixture',
  companyName: 'Fiktiva Tak AB ' + i,
  companyKey: 'fixture-company-' + i,
  companyType: 'limited-company', recipientType: 'company-role',
  email: 'kontakt@tak-' + i + '.example',
  websiteUrl: 'https://tak-' + i + '.example',
  industry: 'bygg-och-hantverk',
  observation: 'Fiktivt test: en uppfartstjänst skulle kunna förklaras bättre med en visuell demonstration.',
  history: 'not_contacted', historyCoverage: 'fixture-verified',
  confirmedForDraft: true, suppressed: false, excluded: false,
  ...overrides,
})
const input = (candidates = [candidate()], overrides = {}) => ({
  project, platformPaused: false, candidates, sharedBlockedIdentityDigests: [],
  weekReservations: [], weekKey: '2027-W01',
  sender: { email: 'salj@vimelo.se', verification: 'unverified-placeholder' },
  ...overrides,
})
const reasons = result => result.blocked.map(x => x.reason)

test('creates a deterministic personalized review-only draft for a verified fictional candidate', () => {
  const result = runVimeloSalesPilot(input())
  assert.equal(result.reviewQueue.length, 1)
  assert.equal(result.sendEnabled, false)
  assert.equal(result.realSends, 0)
  assert.equal(result.reviewQueue[0].state, 'pending_review')
  assert.equal(result.reviewQueue[0].sendEnabled, false)
  assert.equal(result.reviewQueue[0].projectId, project.id)
  assert.equal(result.reviewQueue[0].sender.verification, 'unverified-placeholder')
  assert.match(result.reviewQueue[0].draft.body, /Fiktiva Tak AB 1/)
  assert.match(result.reviewQueue[0].draft.body, /plattläggning/i)
  assert.match(result.reviewQueue[0].draft.body, /svara nej tack/i)
  assert.equal(result.reviewQueue[0].demo.id, 'paving')
  assert.deepEqual(runVimeloSalesPilot(input()), result)
})

test('cross-brand identity match blocks without serializing the other brand data or the digest', () => {
  const digest = identityDigests(candidate())[0]
  const result = runVimeloSalesPilot(input([candidate()], { sharedBlockedIdentityDigests: [digest] }))
  assert.equal(result.reviewQueue.length, 0)
  assert.deepEqual(reasons(result), ['identity_already_reserved'])
  assert.ok(!JSON.stringify(result).includes(digest))
  assert.ok(!JSON.stringify(result).includes('Studio'))
})

test('same-company domain or email variants can only reserve one review', () => {
  const result = runVimeloSalesPilot(input([candidate(), candidate(2, { email: 'info@TAK-1.example', websiteUrl: 'https://www.tak-1.example/', companyKey: 'fixture-company-other' })]))
  assert.equal(result.reviewQueue.length, 1)
  assert.ok(reasons(result).includes('identity_already_reserved'))
})

test('foreign project and real-world addresses never enter queue', () => {
  const result = runVimeloSalesPilot(input([
    candidate(1, { projectId: 'fixture:other-project', companyName: 'OtherPrivateCompany' }),
    candidate(2, { email: 'info@real-company.se' }),
    candidate(3, { source: 'real-discovery' }),
  ]))
  assert.equal(result.reviewQueue.length, 0)
  assert.deepEqual(reasons(result), ['wrong_project', 'not_synthetic', 'not_synthetic'])
  assert.ok(!JSON.stringify(result).includes('OtherPrivateCompany'))
  assert.ok(!JSON.stringify(result).includes('real-company.se'))
})

test('suppression, exclusion, unknown contact history and unreviewed discovery fail closed', () => {
  const result = runVimeloSalesPilot(input([
    candidate(1, { suppressed:true }), candidate(2, { excluded:true }), candidate(3, { history:'unknown' }),
    candidate(4, { historyCoverage:'partial' }), candidate(5, { confirmedForDraft:false }),
    candidate(6, { history:'contacted' }),
  ]))
  assert.equal(result.reviewQueue.length, 0)
  assert.deepEqual(reasons(result), ['suppressed_or_excluded','suppressed_or_excluded','history_review_required','history_review_required','history_review_required','history_review_required'])
})

test('personal address or sole proprietor is not eligible even as fixture', () => {
  const result = runVimeloSalesPilot(input([
    candidate(1,{recipientType:'individual'}), candidate(2,{companyType:'sole-proprietor'}), candidate(3,{email:'anna@tak-3.example'}),
  ]))
  assert.equal(result.reviewQueue.length, 0)
  assert.deepEqual(reasons(result), Array(3).fill('company_role_review_required'))
})

test('project or global stop blocks all output including accidentally omitted stop state', () => {
  for (const options of [{platformPaused:true}, {platformPaused:undefined}, {project:{...project, executionPaused:true}}, {project:{...project, executionPaused:undefined}}]) {
    const result = runVimeloSalesPilot(input([candidate()],options))
    assert.equal(result.reviewQueue.length,0)
    assert.equal(result.status,'stopped')
    assert.equal(result.sendEnabled,false)
  }
})

test('wrong project slug and an outside sender fail closed', () => {
  assert.throws(() => runVimeloSalesPilot(input([candidate()],{project:{...project,slug:'another'}})), /VIMELO/)
  const result = runVimeloSalesPilot(input([candidate()],{sender:{email:'other@omnira.se',verification:'verified'}}))
  assert.equal(result.reviewQueue.length,0)
  assert.equal(result.status,'sender_review_required')
})

test('only approved demonstration links are matched and unsupported categories require review', () => {
  const result = runVimeloSalesPilot(input([
    candidate(1,{industry:'restaurant'}),
    candidate(2,{industry:'ytvard'}),
    candidate(3,{industry:'fordon'}),
  ]))
  assert.deepEqual(result.reviewQueue.map(x=>x.demo.id),['restaurant','facade'])
  assert.deepEqual(reasons(result),['no_approved_demo'])
  assert.ok(readOnlyDemoCatalog().every(d => d.url.startsWith('https://vimelo-studio-showroom-v10.fit-sugar-3619.chatgpt.site/')))
})

test('cap is five per week counting prior reservation, and prior week does not count', () => {
  const previous = identityDigests(candidate(99))
  const result = runVimeloSalesPilot(input(Array.from({length:7},(_,i)=>candidate(i+1)),{
    weekReservations:[{weekKey:'2027-W01', identityDigests:previous},{weekKey:'2026-W52', identityDigests:identityDigests(candidate(88))}]
  }))
  assert.equal(result.reviewQueue.length,4)
  assert.equal(result.week.reservedBefore,1)
  assert.equal(result.week.remaining,0)
  assert.deepEqual(reasons(result),Array(3).fill('weekly_cap'))
  assert.equal(result.realSends,0)
})

test('ledger conflict from previous batch blocks repeated candidate',()=>{
  const result=runVimeloSalesPilot(input([candidate()],{weekReservations:[{weekKey:'2027-W01',identityDigests:identityDigests(candidate())}]}))
  assert.equal(result.reviewQueue.length,0)
  assert.deepEqual(reasons(result),['identity_already_reserved'])
})

test('unverified sender cannot become a real send capability even if caller claims verified',()=>{
  const result=runVimeloSalesPilot(input([candidate()],{sender:{email:'salj@vimelo.se',verification:'verified'}}))
  assert.equal(result.reviewQueue.length,0)
  assert.equal(result.sendEnabled,false)
})
