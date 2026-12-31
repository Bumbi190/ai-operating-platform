import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HandlarborsenPosthogTraffic } from '@/components/platform/vnext/HandlarborsenPosthogTraffic';
(globalThis as unknown as {React: typeof React}).React=React;
import { loadHandlarborsenTraffic } from '@/lib/atlas/project-analytics/handlarborsen-posthog-traffic';
import { HANDLARBORSEN_PROJECT_ID, HANDLARBORSEN_PROJECT_SLUG } from '@/lib/atlas/collectors/handlarborsen-marketplace';

const cache = vi.hoisted(() => ({ rows: new Map<string, unknown>(), keys: [] as string[][], fail: false }));
vi.mock('next/cache', () => ({
  unstable_cache: (read: () => Promise<unknown>, keys: string[], config: {revalidate: number}) => async () => {
    expect(config.revalidate).toBe(3600);
    cache.keys.push(keys);
    if (cache.fail) throw new Error('Cache unavailable before callback');
    const key = JSON.stringify(keys);
    if (cache.rows.has(key)) return cache.rows.get(key);
    const value = await read();
    cache.rows.set(key, value);
    return value;
  }
}));

const project = { id: HANDLARBORSEN_PROJECT_ID, slug: HANDLARBORSEN_PROJECT_SLUG };
const scope = { allowedProjectIds: [project.id] };
const env = { HANDLARBORSEN_POSTHOG_PROJECT_ID: '245437', HANDLARBORSEN_POSTHOG_READ_TOKEN: 'phx_synthetic_read_0123456789' };
const now = new Date('2026-12-31T12:00:00Z');
const dates = ['2026-12-25','2026-12-26','2026-12-27','2026-12-28','2026-12-29','2026-12-30','2026-12-31'];
const overview = {results: [
  {key:'visitors',kind:'unit',value:1,previous:null},
  {key:'views',kind:'unit',value:2,previous:null},
  {key:'sessions',kind:'unit',value:1,previous:null},
  {key:'session duration',kind:'duration_s',value:0},
  {key:'bounce rate',kind:'percentage',value:100},
]};
const trend = {results: [
  {order:0,days:dates,data:[0,0,0,0,1,1,0]},
  {order:1,days:dates,data:[0,0,0,0,1,1,0]},
  {order:2,days:dates,data:[0,0,0,0,0,0,0]},
  {order:3,days:dates,data:[0,0,0,0,0,0,0]},
]};
function provider(daily = true) {
  return vi.fn(async (_input: string|URL|Request, init?:RequestInit) => {
    expect(String(_input)).toBe('https://eu.posthog.com/api/projects/245437/query/');
    const query = JSON.parse(String(init?.body)).query;
    expect(query.filterTestAccounts).toBe(true);
    expect(query.properties).toEqual([{key:'$host',type:'event',operator:'exact',value:['handlarborsen.se','www.handlarborsen.se']}]);
    if(query.kind==='WebOverviewQuery') return Response.json(overview);
    if(query.kind==='TrendsQuery') return daily ? Response.json(trend) : Response.json({}, {status:500});
    throw new Error('Unexpected query');
  });
}
beforeEach(() => { cache.rows.clear(); cache.keys.length=0; cache.fail=false; vi.unstubAllGlobals(); });
describe('shared fixed Handlarbörsen traffic cache', () => {
  it('deduplicates three concurrent authorized readers and subsequent reads, not daily unique totals', async () => {
    const fetcher=provider(); vi.stubGlobal('fetch',fetcher);
    try {
      const read=()=>loadHandlarborsenTraffic(project,scope,{env,now});
      const [a,b,c]=await Promise.all([read(),read(),read()]);
      expect(a).toMatchObject({status:'available',totalPageviews:2,periodVisitors:{status:'available',count:1},sessions:{status:'available',count:1},dailyStatus:'available',checkedAt:now.toISOString()});
      expect(b).toEqual(a); expect(c).toEqual(a); expect(await read()).toEqual(a);
      expect(fetcher).toHaveBeenCalledTimes(2);
      cache.rows.clear(); // cache miss on another render in the same worker
      expect(await read()).toEqual(a);
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(cache.keys)).not.toContain(env.HANDLARBORSEN_POSTHOG_READ_TOKEN);
      expect(await loadHandlarborsenTraffic(project,{allowedProjectIds:[]},{env,now})).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {vi.unstubAllGlobals();}
  });
  it('does not contact provider when shared cache is unavailable', async () => {
    const fetcher=provider();vi.stubGlobal('fetch',fetcher);cache.fail=true;
    try {
      expect(await loadHandlarborsenTraffic(project,scope,{env,now})).toMatchObject({status:'unavailable',days:[]});
      expect(fetcher).not.toHaveBeenCalled();
    } finally {vi.unstubAllGlobals();}
  });
  it('rejects unauthorized id even if valid-looking numeric', async () => {
    const fetcher=provider();
    expect(await loadHandlarborsenTraffic(project,scope,{env:{...env,HANDLARBORSEN_POSTHOG_PROJECT_ID:'123456'},now,fetcher})).toMatchObject({status:'not_connected'});
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('keeps native aggregate if daily source fails without inventing daily or registration data',async()=>{
    const result=await loadHandlarborsenTraffic(project,scope,{env,now,fetcher:provider(false)});
    expect(result).toMatchObject({status:'available',totalPageviews:2,periodVisitors:{status:'available',count:1},sessions:{status:'available',count:1},dailyStatus:'unavailable',days:[]});
    expect(result).not.toHaveProperty('registrationSubmissions');
    if (!result) throw new Error('Expected partial data');
    const html=renderToStaticMarkup(React.createElement(HandlarborsenPosthogTraffic,{traffic:result}));
    expect(html).toContain('2026-12-25–2026-12-31 UTC');
    expect(html).toContain('Observerade unika besökare (7 dagar)');
    expect(html).toContain('Dagliga mätvärden kunde inte verifieras');
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain('Inskickade registreringar');
  });
  it('does not present a stale cache as current; rotation uses a distinct key, no raw token', async () => {
    const fetcher=provider(); vi.stubGlobal('fetch',fetcher);
    const rotated={...env,HANDLARBORSEN_POSTHOG_READ_TOKEN:'phx_synthetic_rotated_0123456789'};
    try {
      expect(await loadHandlarborsenTraffic(project,scope,{env:rotated,now})).toMatchObject({status:'available'});
      const later=new Date(now.getTime()+61*60000);
      expect(await loadHandlarborsenTraffic(project,scope,{env:rotated,now:later})).toMatchObject({status:'unavailable',days:[]});
      expect(fetcher).toHaveBeenCalledTimes(2);
      cache.rows.clear();
      expect(await loadHandlarborsenTraffic(project,scope,{env:rotated,now:later})).toMatchObject({status:'available',checkedAt:later.toISOString()});
      expect(fetcher).toHaveBeenCalledTimes(4);
      expect(JSON.stringify(cache.keys)).not.toContain(rotated.HANDLARBORSEN_POSTHOG_READ_TOKEN);
    } finally {vi.unstubAllGlobals();}
  });
  it('labels inconsistent native and daily totals instead of implying they agree',async()=>{
    const fetcher=vi.fn(async (_input:string|URL|Request,init?:RequestInit) =>
      JSON.parse(String(init?.body)).query.kind==='TrendsQuery'
        ? Response.json(trend)
        : Response.json({results:[{key:'views',kind:'unit',value:3},{key:'visitors',kind:'unit',value:1}]}));
    const result=await loadHandlarborsenTraffic(project,scope,{env,now,fetcher});
    expect(result).toMatchObject({status:'available',totalPageviews:3,dailyPageviewsTotal:2,pageviewsSource:'web_overview'});
    if(!result)throw new Error('Expected data');
    const html=renderToStaticMarkup(React.createElement(HandlarborsenPosthogTraffic,{traffic:result}));
    expect(html).toContain('periodvärde och den separata dagsserien skiljer sig');
  });
  it('retains independently available visitor/session counts while unknown views remain unknown',async()=>{
    const fetcher=vi.fn(async (_input:string|URL|Request,init?:RequestInit) =>
      JSON.parse(String(init?.body)).query.kind==='TrendsQuery'
        ? Response.json({}, {status:500})
        : Response.json({results:[{key:'visitors',kind:'unit',value:1},{key:'sessions',kind:'unit',value:0}]}));
    const result=await loadHandlarborsenTraffic(project,scope,{env,now,fetcher});
    expect(result).toMatchObject({status:'unavailable',days:[],nativeOverview:{visitors:{status:'available',count:1},views:{status:'unavailable'},sessions:{status:'available',count:0}}});
    if(!result)throw new Error('Expected partial data');
    const html=renderToStaticMarkup(React.createElement(HandlarborsenPosthogTraffic,{traffic:result}));
    expect(html).toContain('Perioddata delvis tillgänglig');
    expect(html).toContain('Observerade unika besökare (7 dagar)');
    expect(html).not.toContain('Inga sidvisningar under perioden');
  });
});
