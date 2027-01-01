// Synthetic browser QA of actual owner metrics panel + hide controls; no live auth/data/API.
import {build} from "esbuild";
import {chromium} from "playwright";
import {createServer} from "node:http";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const output="D:/Projekt/Omnira/Utprovning/geo-aeo-v1-20270101-visual";
await fs.mkdir(output,{recursive:true});
const bundle=await build({stdin:{contents:`
import React from "react"; import { createRoot } from "react-dom/client";
import { CompanyMetricsPanel } from "./apps/web/components/platform/overview/CompanyMetricsPanel";
import { CompanyMetricsVisibility } from "./apps/web/components/platform/overview/CompanyMetricsVisibility";
const company={id:"bfe68a52-7ccf-4c8e-8304-2e0414b69e36",slug:"vimelo",name:"VIMELO",social:[],website:{title:"Webbtrafik",source:"PostHog",state:"not_connected",at:null,metrics:[]}};
const single=location.search.includes("single");
createRoot(document.getElementById("root")).render(<CompanyMetricsVisibility view={single?"project-statistics":"dashboard"}><CompanyMetricsPanel single={single} result={{state:"complete",companies:[company]}}/></CompanyMetricsVisibility>);
`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,jsx:"automatic",platform:"browser",format:"iife",outdir:"fixture-bundle",write:false,tsconfig:"apps/web/tsconfig.json",loader:{".module.css":"local-css"},plugins:[{name:"fixture-next",setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:'import React from "react"; export default function Link(props){return React.createElement("a",props)}',loader:"js",resolveDir:process.cwd()}))}}]});
const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).contents, css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).contents;
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:16px;background:#07101f;font-family:Arial,sans-serif;color-scheme:dark}button{font:inherit}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>';
const server=createServer((req,res)=>{if(req.url==="/fixture.js"){res.writeHead(200,{"content-type":"application/javascript"});return res.end(js)}if(req.url==="/fixture.css"){res.writeHead(200,{"content-type":"text/css"});return res.end(css)}res.writeHead(200,{"content-type":"text/html"});res.end(html)});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}}), errors=[], external=[];
page.on("pageerror",e=>errors.push(String(e)));
await page.route("**/*",route=>{if(route.request().url().startsWith(origin+"/"))return route.continue();external.push(route.request().url());return route.abort()});
try{
 for(const mode of ["dashboard","single"]){
  const suffix=mode==="single"?"/?single":"/";
  await page.goto(origin+suffix);
  await page.getByText("Synlighet i AI-sök (GEO/AEO)",{exact:true}).waitFor();
  await page.getByText("Synlighet i AI-sök (GEO/AEO)",{exact:true}).click();
  await page.getByRole("heading",{name:"Prioriterad checklista från utgångsläget"}).waitFor();
  assert.equal(await page.getByText("AI-citeringar",{exact:true}).isVisible(),true);
  assert.equal(await page.getByText("Ej ansluten",{exact:true}).count(),5);
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:844});await page.waitForTimeout(100);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,mode+" overflow "+width);
   await page.screenshot({path:output+"/"+mode+"-"+width+".png",fullPage:true});
  }
  await page.getByRole("button",{name:"Dölj verksamhetsstatistik"}).click();
  assert.equal(await page.getByText("Synlighet i AI-sök (GEO/AEO)",{exact:true}).isVisible(),false);
  await page.reload();await page.getByRole("button",{name:"Visa verksamhetsstatistik"}).waitFor();
  assert.equal(await page.getByText("Synlighet i AI-sök (GEO/AEO)",{exact:true}).isVisible(),false);
  await page.getByRole("button",{name:"Visa verksamhetsstatistik"}).click();
  assert.equal(await page.getByText("Synlighet i AI-sök (GEO/AEO)",{exact:true}).isVisible(),true);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log(JSON.stringify({pass:true,modes:["dashboard","project-statistics"],widths:[320,390,1440],globalHidePersists:true,external:0,pageErrors:0}));
}finally{await browser.close();await new Promise(r=>server.close(r))}
