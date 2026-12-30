export const VIMELO_PROJECT_ID: 'bfe68a52-7ccf-4c8e-8304-2e0414b69e36'
export type VimeloProjectRef = { id: string; slug: string; executionPaused: boolean | null }
export type VimeloCounts = Partial<Record<'prospects'|'discoveryCandidates'|'contacts'|'drafts'|'initialSendJobs'|'mailboxes'|'authenticatedMailboxes'|'enabledInitialPolicies'|'channelBindings', number|null>>
export type VimeloHubStatus = { label:string; detail:string; tone:'unknown'|'waiting'|'neutral'|'stopped' }
export type VimeloHubView = {
  project: {id:string;slug:'vimelo'}
  material: Array<{ label:string;href:string|null;description:string;badge:string }>
  stats: Array<{ label:string;value:number|null }>
  mailbox: VimeloHubStatus
  sending: VimeloHubStatus
  social: VimeloHubStatus
  projectStop: VimeloHubStatus
  initialSendJobLabel: string
  workspace: Array<{href:string;label:string;description:string}>
}
export function isVimeloProject(project: VimeloProjectRef): boolean
export function buildVimeloHubView(input: {project: VimeloProjectRef;ownerVerified:boolean;counts?:VimeloCounts;workspace?:{build?:string|null;workflows?:string|null;outputs?:string|null};privateLinks?:{film?:string;sales?:string}}): VimeloHubView|null
