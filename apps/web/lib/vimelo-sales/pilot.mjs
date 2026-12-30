/**
 * VIMELO synthetic sales review. Deliberately no database, network, model,
 * mailbox, scheduler or production send API. This is a staging-only
 * implementation of the discovery -> review -> demo -> draft boundary.
 *
 * The existing SQL sales_discovery_candidates historyCoverage/outreachReady
 * rules and sales_owner/sales_stop gates remain unchanged. The production
 * sales jobs/approval/receipt implementation is NOT invoked by this module.
 */
import { createHash } from 'node:crypto'

const BASE = 'https://vimelo-studio-showroom-v10.fit-sugar-3619.chatgpt.site/'
const CAP = 5
const CATALOG = Object.freeze([
  Object.freeze({ id:'restaurant', industry:'restaurant', name:'Interaktiv restaurangmeny', url:BASE+'#restaurant-title', kind:'fictional-demo', approval:'preview-only' }),
  Object.freeze({ id:'paving', industry:'bygg-och-hantverk', name:'Interaktiv plattläggning', url:BASE+'demos/paving/', kind:'fictional-demo', approval:'preview-only' }),
  Object.freeze({ id:'facade', industry:'ytvard', name:'Interaktiv fasadtvätt före och efter', url:BASE+'#comparison-title', kind:'fictional-demo', approval:'preview-only' }),
])
export function readOnlyDemoCatalog() { return CATALOG.map(d=>({...d})) }

const text = (value, max = 250) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
const safeFixtureId = id => typeof id === 'string' && /^fixture:[a-z0-9-]{1,60}$/.test(id)
const domain = value => String(value??'').trim().toLowerCase().replace(/^www\./,'').replace(/\.$/,'')
const websiteDomain = value => {
  try {
    const url = new URL(value)
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.port) return ''
    return domain(url.hostname)
  } catch { return '' }
}
const emailAddress = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const emailDomain = value => domain(emailAddress(value).split('@')[1])
const digest = value => createHash('sha256').update('omnira-sales-identity-v1:'+value).digest('hex')
const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const fixtureDomain = value => /^(?:[a-z0-9-]+\.)+example$/.test(value)
const roleEmail = value => /^(?:info|kontakt|sales|salj|offert|bokning)@[a-z0-9.-]+\.example$/.test(emailAddress(value))
const normalizeCompany = value => String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/\b(aktiebolag|ab|hb|kb)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim()

/** Opaque digest keys can be supplied from a trusted owner-scoped eligibility
 * ledger. No other-brand record or its source is read/returned here.
 * This module only simulates the adapter using synthetic keys. */
export function identityDigests(candidate) {
  const values = [
    text(candidate.companyKey) ? 'org:'+candidate.companyKey.trim().toLowerCase() : '',
    websiteDomain(candidate.websiteUrl) ? 'domain:'+websiteDomain(candidate.websiteUrl) : '',
    emailDomain(candidate.email) ? 'domain:'+emailDomain(candidate.email) : '',
    emailAddress(candidate.email) ? 'mail:'+emailAddress(candidate.email) : '',
    normalizeCompany(candidate.companyName) ? 'name:'+normalizeCompany(candidate.companyName) : '',
  ]
  return [...new Set(values.filter(Boolean).map(digest))]
}

function eligibility(candidate, projectId) {
  if (candidate?.projectId !== projectId) return 'wrong_project'
  if (candidate.source !== 'synthetic-fixture' || !safeFixtureId(candidate.id) || !fixtureDomain(websiteDomain(candidate.websiteUrl)) ||
      !fixtureDomain(emailDomain(candidate.email)) || !text(candidate.companyName) || !/^fixture-company-[a-z0-9-]+$/.test(candidate.companyKey??'') ||
      !text(candidate.observation,500)) return 'not_synthetic'
  if (candidate.suppressed !== false || candidate.excluded !== false) return 'suppressed_or_excluded'
  if (candidate.history !== 'not_contacted' || candidate.historyCoverage !== 'fixture-verified' || candidate.confirmedForDraft !== true)
    return 'history_review_required'
  if (candidate.companyType !== 'limited-company' || candidate.recipientType !== 'company-role' || !roleEmail(candidate.email))
    return 'company_role_review_required'
  return null
}

function draft(candidate,demo) {
  return {
    subject:'Idé för '+candidate.companyName+': '+demo.name.toLowerCase(),
    body:[
      'Hej '+candidate.companyName+'!',
      '',
      candidate.observation,
      'Vi skapar filmiska hemsidor med tydliga kundflöden på VIMELO. Här är vårt fiktiva koncept för '+demo.name.toLowerCase()+':',
      demo.url,
      '',
      'Vill ni kika på hur en anpassad upplevelse skulle kunna se ut för er?',
      'Vänliga hälsningar, VIMELO',
      'Om ni inte vill ha fler mejl, svara nej tack.',
      '',
      '[TESTUTKAST – syntetiskt företag; får inte skickas.]',
    ].join('\n'),
  }
}

export function runVimeloSalesPilot(options) {
  const { project, platformPaused, candidates, sender, weekKey, weekReservations, sharedBlockedIdentityDigests } = options
  if (project?.slug !== 'vimelo' || !text(project.id,80)) throw new Error('VIMELO project identity required')
  if (!/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(weekKey??'') || !Array.isArray(weekReservations) ||
      !Array.isArray(sharedBlockedIdentityDigests) || !sharedBlockedIdentityDigests.every(validDigest) ||
      !Array.isArray(candidates) || candidates.length>25 ||
      !weekReservations.every(r => /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(r?.weekKey??'') &&
        Array.isArray(r.identityDigests) && r.identityDigests.length>0 && r.identityDigests.every(validDigest))) {
    throw new Error('Invalid fixture batch/ledger')
  }
  const reservedBefore = Math.min(CAP,weekReservations.filter(r=>r.weekKey===weekKey).length)
  const result = {
    project: { id:project.id, slug:'vimelo' },
    mode:'SYNTHETIC_DRY_RUN',
    status:'ready_for_review',
    sendEnabled:false, realSends:0,
    week:{ key:weekKey, limit:CAP, reservedBefore, remaining:CAP-reservedBefore },
    reviewQueue:[], blocked:[],
    notes:['Syntetiska testleads; ingen nätverksåtkomst eller databas skrivs.',
      'Kandidater, demomatchning och mejlutkast är för manuell granskning.',
      'Avsändare, riktiga affärsuppgifter, rätt att kontakta samt utskickspolicy måste verifieras separat.'],
  }
  if (platformPaused !== false || project.executionPaused !== false) {
    result.status='stopped'
    return result
  }
  if (sender?.verification !== 'unverified-placeholder' || !/^[a-z0-9._+-]+@vimelo\.se$/.test(emailAddress(sender?.email))) {
    result.status='sender_review_required'
    return result
  }
  const seen = new Set([...sharedBlockedIdentityDigests, ...weekReservations.flatMap(r=>r.identityDigests)])
  for (let i=0;i<candidates.length;i++) {
    const c=candidates[i]
    let reason=eligibility(c,project.id)
    const keys=reason ? [] : identityDigests(c)
    const demo=reason ? undefined : CATALOG.find(d=>d.industry===c.industry && d.approval==='preview-only')
    if (!reason && keys.some(key=>seen.has(key))) reason='identity_already_reserved'
    if (!reason && !demo) reason='no_approved_demo'
    if (!reason && result.week.remaining===0) reason='weekly_cap'
    if (reason) {
      // The serialized exclusion carries only batch position, never external
      // data or the actual dedupe key/other-brand record.
      result.blocked.push({ position:i+1, reason })
      continue
    }
    for (const key of keys) seen.add(key)
    result.week.remaining--
    result.reviewQueue.push({
      id:c.id, projectId:project.id, companyName:c.companyName,
      recipientPreview:emailAddress(c.email),
      sender:{ email:emailAddress(sender.email), verification:'unverified-placeholder' },
      state:'pending_review', sendEnabled:false,
      demo:{ ...demo }, draft:draft(c,demo),
    })
  }
  return result
}
