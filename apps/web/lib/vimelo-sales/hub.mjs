/** Owner-only VIMELO native Command Center presentation contract.
 * No test fixtures or live send logic are imported by this module.
 */
export const VIMELO_PROJECT_ID = 'bfe68a52-7ccf-4c8e-8304-2e0414b69e36'
export function isVimeloProject(project) {
  return project?.id === VIMELO_PROJECT_ID && project.slug === 'vimelo'
}
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null
const unavailable = () => ({ label:'Status kan inte verifieras', detail:'Läsningen gav inget säkert svar.', tone:'unknown' })
const projectPath = '/projects/vimelo'
const privateSiteHref = value => {
  if(typeof value !== 'string' || value.trim() !== value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.endsWith('.chatgpt.site') &&
      !url.username && !url.password && !url.port ? url.href : null
  } catch { return null }
}
const link = (href, expected, label, description) => href === expected ? { href, label, description } : null

/** Owner verification belongs to the server loader. Private site URLs and
 * project-scoped aggregate data never pass through an unauthorized result. */
export function buildVimeloHubView({ project, ownerVerified, counts = {}, workspace = {}, privateLinks = {} }) {
  if (!isVimeloProject(project) || ownerVerified !== true) return null
  const mailboxTotal = count(counts.mailboxes)
  const authenticated = count(counts.authenticatedMailboxes)
  const enabled = count(counts.enabledInitialPolicies)
  const channels = count(counts.channelBindings)
  const jobs = count(counts.initialSendJobs)
  let mailbox = unavailable()
  if (mailboxTotal !== null && authenticated !== null && authenticated <= mailboxTotal) {
    mailbox = mailboxTotal === 0
      ? { label:'Ingen inkopplad avsändare', detail:'VIMELOs egen @vimelo.se-avsändare och inkorg måste anslutas.', tone:'waiting' }
      : authenticated > 0
        ? { label:'Autentiserad anslutning registrerad', detail:'En verifierad anslutningspost finns; det innebär inte utskicksgodkännande.', tone:'neutral' }
        : { label:'Avsändare behöver verifieras', detail:'Anslutningsposter finns men ingen är registrerad som autentiserad.', tone:'waiting' }
  }
  const sending = enabled === null ? unavailable()
    : enabled === 0
      ? { label:'Inga aktiverade utskickspolicyer', detail:'Ingen policy är markerad aktiverad. Förbered först riktiga leads och godkännanden.', tone:'waiting' }
      : { label:'Aktiverade policyposter finns', detail:'Detta är inte ett bevis på att utskick är tillåtna eller körs; kontrollera policy, stopp och verifiering.', tone:'waiting' }
  const social = channels === null ? unavailable()
    : channels === 0
      ? { label:'Inga aktuella kanalposter', detail:'Anslut VIMELOs egna kanaler i den separata kanalplanen efter godkännande.', tone:'waiting' }
      : { label:'Kanalposter registrerade', detail:'Kontrollera autentisering och godkännanden i kanalplanen. Inga inlägg publiceras här.', tone:'neutral' }
  const projectStop = project.executionPaused === true
    ? { label:'Pausat', detail:'Projektets exekveringsstopp är aktivt.', tone:'stopped' }
    : project.executionPaused === false
      ? { label:'Projektstopp ej aktivt', detail:'Det betyder inte att global stoppstatus, avsändare eller utskick är godkända.', tone:'neutral' }
      : unavailable()
  return {
    project: { id:project.id, slug:'vimelo' },
    material: [
      { label:'VIMELO Showroom', href:'https://vimelo-studio-showroom-v10.fit-sugar-3619.chatgpt.site', description:'Demosida för Roddes granskning. Delningsläget hanteras i Sites.', badge:'Granskningslänk' },
      { label:'Introduktionsfilm', href:privateSiteHref(privateLinks.film), description:'Privat förhandsvisning av filmsektionen. Inte publicerad i showroomet.', badge:'Privat förhandsvisning' },
      { label:'Säljflöde · test', href:privateSiteHref(privateLinks.sales), description:'Separat, syntetisk testförhandsvisning av leads, demomatchning och mejlutkast. Inga testföretag här.', badge:'Privat · inga utskick' },
    ],
    stats: [
      { label:'Webbprospekt', value:count(counts.prospects) },
      { label:'Upptäckta kandidater', value:count(counts.discoveryCandidates) },
      { label:'Lagrade CRM-kontakter', value:count(counts.contacts) },
      { label:'Mejlutkastrevisioner', value:count(counts.drafts) },
    ],
    mailbox,sending,social,projectStop,
    initialSendJobLabel: jobs === null ? 'Antalet utskicksjobb kunde inte läsas.'
      : jobs === 0 ? 'Inga registrerade initiala utskicksjobb.'
      : String(jobs)+' registrerade initiala utskicksjobb; antalet bevisar inte skickat eller mottaget.',
    workspace: [
      link(workspace.build,projectPath+'/build','Bygg med Atlas','Projektets ordinarie webbbyggstudio och demomaterial.'),
      link(workspace.workflows,projectPath+'/workflows','Workflows','Projektets egna arbetsflöden och godkännanden.'),
      link(workspace.outputs,projectPath+'/outputs','Utdata','Projektets lagrade resultat och filer.'),
      { href:projectPath+'/social',label:'Sociala medier',description:'Ordinarie, projektavgränsad kanalplan och innehållsgranskning.' },
    ].filter(Boolean),
  }
}
