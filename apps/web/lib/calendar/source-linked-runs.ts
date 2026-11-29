import 'server-only';

import type {AdminDb,CalendarActor,CalendarEntry,CalendarLinkedRun} from './types';

// Read the binding, run state and result in one PostgREST statement. A retry can
// change the bound run; separate queries could combine it with the old result.
const SELECT='id,project_id,run_id,run:runs!manager_tasks_run_id_fkey(id,project_id,status,finished_at,kind,previewReady:context->websiteBuildCompleted,revisionId:context->>websiteRevisionId,sessionId:input->>sessionId,generation:input->generation,project:projects!runs_project_id_fkey(id,owner_id,slug),results:outputs!outputs_run_id_fkey(id,project_id))';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SLUG=/^[a-z0-9][a-z0-9_-]{0,99}$/i;
const BATCH_SIZE=100;

type TaskRow={
 id:string;
 project_id:string|null;
 run_id:string|null;
 run:{
  id:string;
  project_id:string;
  status:string;
  finished_at:string|null;
  kind:string|null;
  previewReady:boolean|null;
  revisionId:string|null;
  sessionId:string|null;
  generation:number|null;
  project:{id:string;owner_id:string;slug:string}|null;
  results:{id:string;project_id:string}[]|null;
 }|null;
};

async function loadLinks(db:AdminDb,actor:CalendarActor,tasks:{taskId:string;projectId:string}[]){
 const batches=[];
 for(let index=0;index<tasks.length;index+=BATCH_SIZE){
  const batch=tasks.slice(index,index+BATCH_SIZE);
  const projectIds=[...new Set(batch.map(task=>task.projectId))];
  batches.push(db.from('manager_tasks').select(SELECT)
   .in('project_id',projectIds).in('id',batch.map(task=>task.taskId))
   .or('content.not.is.null,file_url.not.is.null',{referencedTable:'run.results'}));
 }
 const links=new Map<string,{projectId:string;link:CalendarLinkedRun}>();
 const builds=new Map<string,{projectId:string;sessionId:string;revisionId:string;generation:number}>();
 for(const response of await Promise.allSettled(batches)){
  if(response.status!=='fulfilled'||response.value.error)continue;
  const rows=(response.value.data??[]) as unknown as TaskRow[];
  for(const row of rows){
   const run=row.run,project=run?.project;
   const projectId=row.project_id;
   if(!projectId||!run||!project||run.id!==row.run_id||run.project_id!==projectId
    ||project.id!==projectId||project.owner_id!==actor.userId||!UUID.test(run.id)||!SLUG.test(project.slug))continue;
   const resultSaved=run.status==='done'&&Boolean(run.finished_at)
    &&(run.results??[]).some(result=>result.project_id===projectId&&UUID.test(result.id));
   if(run.kind==='website.static.build.v1'&&run.status==='done'&&run.finished_at&&run.previewReady===true
    &&run.revisionId&&UUID.test(run.revisionId)&&run.sessionId&&UUID.test(run.sessionId)
    &&typeof run.generation==='number'&&Number.isSafeInteger(run.generation)&&run.generation>0){
    builds.set(row.id,{projectId,sessionId:run.sessionId,revisionId:run.revisionId,generation:run.generation});
   }
   links.set(row.id,{projectId,link:{
    status:run.status,resultSaved,
    href:'/projects/'+project.slug+'/runs/'+run.id,
   }});
  }
 }
 // A committed preview is immutable. Match the revision pointer captured with
 // the task binding to the same project, session and build generation.
 const revisionIds=[...new Set([...builds.values()].map(build=>build.revisionId))];
 const lookups=[];
 for(let index=0;index<revisionIds.length;index+=BATCH_SIZE){
  lookups.push(db.from('website_preview_revisions').select('id,project_id,session_id,generation')
   .in('id',revisionIds.slice(index,index+BATCH_SIZE)));
 }
 const revisions=new Map<string,{project_id:string;session_id:string;generation:number}>();
 for(const response of await Promise.allSettled(lookups)){
  if(response.status!=='fulfilled'||response.value.error)continue;
  for(const revision of response.value.data??[])revisions.set(revision.id,revision);
 }
 for(const [taskId,build] of builds){
  const revision=revisions.get(build.revisionId),link=links.get(taskId)?.link;
  if(link&&revision?.project_id===build.projectId&&revision.session_id===build.sessionId&&revision.generation===build.generation){
   link.websitePreviewHref='/api/website-builds/'+build.sessionId+'/revisions/'+build.revisionId+'/export?projectId='+build.projectId;
  }
 }
 return links;
}

export async function projectCalendarLinkedRuns(db:AdminDb,actor:CalendarActor,entries:CalendarEntry[]):Promise<CalendarEntry[]>{
 const eligible=entries.filter(entry=>{
  const event=entry.manualEvent;
  return actor.projectScopeAvailable!==false&&entry.source.kind==='manual'
   &&entry.status!=='cancelled'&&event?.kind==='work_block'&&event.responsibility==='atlas_planned'
   &&!event.workflowInstanceId&&!!event.taskId&&!!entry.projectId&&entry.projectId===event.projectId
   &&actor.allowedProjectIds.includes(entry.projectId);
 });
 if(!eligible.length)return entries;
 const tasks=new Map(eligible.map(entry=>[entry.manualEvent!.taskId!,entry.projectId!]));
 const links=await loadLinks(db,actor,[...tasks].map(([taskId,projectId])=>({taskId,projectId})));
 const selected=new Set(eligible);
 return entries.map(entry=>{
  if(!selected.has(entry))return entry;
  const saved=links.get(entry.manualEvent!.taskId!);
  return saved&&saved.projectId===entry.projectId?{...entry,linkedRun:saved.link}:entry;
 });
}
