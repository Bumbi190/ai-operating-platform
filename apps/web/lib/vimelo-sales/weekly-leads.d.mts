export const WEEKLY_LIMIT:5
export const INDUSTRIES: readonly (readonly [string,string])[]
export type ProgressStatus='planned'|'research'|'demo_prepared'|'contact_planned'|'contact_recorded'|'followup'|'waiting'|'not_relevant'
export const PROGRESS_STATES:readonly (readonly [ProgressStatus,string])[]
export type Assignee='owner'|'unassigned'|'collaborator'
export type WeeklyLeadInput={companyName:string; orgnr:string; websiteUrl:string; sourceUrl:string; industry:string; observation:string; legalEntityConfirmed:boolean}
export type WeeklyAction={action:'add';lead:WeeklyLeadInput}|{action:'review';id:string;reviewed:boolean;expectedVersion:number}|{action:'progress';id:string;expectedVersion:number;status:ProgressStatus;note:string;nextAction:string;assignee:Assignee}
export type WeeklyLead=WeeklyLeadInput & {id:string;weekStart:string;slot:number;version:number;reviewedAt:string|null;createdAt:string;sourceKind:'owner_reviewed_public_source';status:ProgressStatus;nextAction:string;assignee:Assignee}
export type WeeklyView={weekStart:string;current:WeeklyLead[];carryover:WeeklyLead[];history:WeeklyLead[];carryoverCount:number}
export type WeeklyEvent={version:number;occurredAt:string;actorRole:'owner'|'previous_owner'|'scoped_member';kind:'added'|'progress'|'review'|'reopen';status:ProgressStatus;reviewed:boolean;note:string;nextAction:string;assignee:Assignee}
export type WeeklyHistory={leadId:string;events:WeeklyEvent[];nextBefore:number|null}
export function parseWeeklyAction(v:unknown):WeeklyAction|null
export function parseWeeklyView(v:unknown):WeeklyView|null
export function parseWeeklyHistory(v:unknown,id:string,before:number|null):WeeklyHistory|null
