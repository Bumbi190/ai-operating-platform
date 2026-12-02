import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {it,expect} from 'vitest';
import {CalendarWeek} from '../../components/calendar/CalendarWeek';
import {CalendarAttention} from '../../components/calendar/CalendarAttention';
import {CalendarEventPanel} from '../../components/calendar/CalendarEventPanel';
import type {CalendarWorkspaceState} from '../../components/calendar/use-calendar';
import type {CalendarEntry} from './types';
import {weekRange} from './time';
// Existing TSX components rely on Next's automatic JSX runtime. Vitest's
// minimal transform uses the classic runtime for server-rendered fixtures.
Object.assign(globalThis,{React});
const e:CalendarEntry={id:'social:1',source:{kind:'social',projectId:'p',postId:'post',revisionId:'r',sha256:'a'.repeat(64),jobId:'j'},title:'Familjeinlägg',projectId:'p',status:'published',editable:false,href:'/project',pendingChange:null,time:{kind:'all_day',startDate:'2026-10-23',endDateExclusive:'2026-10-24',timeZone:'Europe/Stockholm'}};
it('renders unverified publication orange and includes readable status in the event name',()=>{
 const html=renderToStaticMarkup(<CalendarWeek entries={[e]} range={weekRange('2026-10-19')} projects={[]} selectedDay="2026-10-23" onDay={()=>{}} onSelect={()=>{}} onCreate={()=>{}}/>);
 expect(html).toContain('data-tone="review"');expect(html).toContain('Familjeinlägg · Heldag · Publicering behöver bekräftas');
 expect(html).not.toContain('data-tone="success" title=');
});
it('calendar attention links back to the affected post and does not imply push delivery',()=>{
 const html=renderToStaticMarkup(<CalendarAttention entries={[e,e]} onSelect={()=>{}}/>);
 expect(html).toContain('Behöver din uppmärksamhet (1)');expect(html).toContain('Öppna kalendernotis: Familjeinlägg');
 expect(html).not.toContain('Publicerat');
});
it('completed or cancelled entries do not leave stale attention items',()=>{
 expect(renderToStaticMarkup(<CalendarAttention entries={[{...e,status:'cancelled'}]} onSelect={()=>{}}/>)).toBe('');
});

it('shows the exact bound run in the calendar panel and waits for a stored result',()=>{
 const href='/projects/webbuilder/runs/40000000-0000-4000-8000-000000000021';
 const selected={
  ...e,id:'manual:wb03',title:'WB-03 · Testa kundresan',status:'scheduled',
  source:{kind:'manual',eventId:'wb03',version:1},
  manualEvent:{kind:'work_block',responsibility:'atlas_planned',workStatus:'planned'},
  linkedRun:{status:'done',resultSaved:false,href},
 } as CalendarEntry;
 const render=(entry:CalendarEntry)=>renderToStaticMarkup(<CalendarEventPanel state={{form:null,selected,model:{entries:[entry]}} as CalendarWorkspaceState}/>);
 expect(render(selected)).toContain('Körning avslutad · resultat saknas');
 const websitePreviewHref='/api/website-builds/session/revisions/revision/export?projectId=project';
 const preview=render({...selected,linkedRun:{status:'done',resultSaved:false,href,websitePreviewHref}});
 expect(preview).toContain('F\u00f6rhandsvisning sparad');
 expect(preview).toContain('H\u00e4mta sparat webbpaket');
 expect(preview).toContain('href="'+websitePreviewHref+'"');
 expect(preview).not.toContain('resultat sparat');
 const done=render({...selected,linkedRun:{status:'done',resultSaved:true,href}});
 expect(done).toContain('Körning klar · resultat sparat');
 expect(done).toContain('href="'+href+'"');
 expect(done).toContain('Öppna körningen');
});
