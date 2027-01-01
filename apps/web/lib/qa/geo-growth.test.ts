import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanyMetricsPanel } from "@/components/platform/overview/CompanyMetricsPanel";
import { CompanyMetricsVisibility } from "@/components/platform/overview/CompanyMetricsVisibility";
import { getGeoObservation, geoMeasurementGaps } from "@/lib/growth-intelligence/geo-observations";
import type { BusinessResult } from "@/lib/overview/company-metrics-reader";
(globalThis as any).React = React;
const vimelo = {id:"bfe68a52-7ccf-4c8e-8304-2e0414b69e36",slug:"vimelo",name:"VIMELO"};
const gainpilot = {id:"fixture",slug:"gainpilot",name:"GainPilot"};
const result = (company: typeof vimelo): BusinessResult => ({
  state:"complete", companies:[{...company,social:[],website:{title:"Webbtrafik",source:"PostHog",state:"not_connected",at:null,metrics:[]}}]
});
describe("public GEO baseline boundaries",()=>{
  it("binds observations to exact known projects, rejects other names, IDs, prototype keys and lookalikes",()=>{
    expect(getGeoObservation(vimelo)?.site).toBe("https://vimelo.se/");
    expect(getGeoObservation({...vimelo,id:"other"})).toBeNull();
    expect(getGeoObservation({...vimelo,slug:"vimelo-copy"})).toBeNull();
    expect(getGeoObservation({...vimelo,name:"Copy"})).toBeNull();
    expect(getGeoObservation({...vimelo,slug:"__proto__"})).toBeNull();
    expect(getGeoObservation(gainpilot)?.site).toBe("https://gainpilot.se/");
    expect(getGeoObservation({...gainpilot,slug:"other-project"})).toBeNull();
  });
  it("does not mistake HTML fallback for sitemap, preserves intentional noindex and distinguishes sample from AI citations",()=>{
    expect(getGeoObservation(gainpilot)?.observations.join(" ")).toContain("HTML i stället för XML");
    expect(getGeoObservation(vimelo)?.actions.join(" ")).toContain("Behåll noindex");
    expect(getGeoObservation(vimelo)?.webSample).toContain("inget AI-resultat verifierat");
    expect(geoMeasurementGaps.every(x=>x.status==="Ej ansluten")).toBe(true);
    expect(geoMeasurementGaps.length).toBe(4);
  });
  it("shows later verified fixes separately from the historical baseline",()=>{
    const resultHtml=renderToStaticMarkup(React.createElement(CompanyMetricsPanel,{result:result(gainpilot),single:true}));
    expect(resultHtml).toContain("Historisk webbkontroll");
    expect(resultHtml).toContain("13:13 CET");
    expect(resultHtml).toContain("application/xml");
    expect(resultHtml).toContain("Åtgärdat vid kontrollen");
    expect(resultHtml).toContain("Historiska förbättringsförslag");
    expect(resultHtml).not.toContain("13:04 CET");
    const hb=getGeoObservation({id:"8f673c09-1c8f-4d78-876e-4c14bf1c89b3",slug:"handlarborsen",name:"Handlarbörsen"});
    expect(hb?.recheck?.label).toContain("13:04 CET");
    expect(hb?.recheck?.observations.join(" ")).toContain("fem publika adresser");
    expect(getGeoObservation(vimelo)?.recheck).toBeUndefined();
  });
  it("renders a collapsed section in both owner metric entry points with dated scope and no cross-project sources",()=>{
    for(const single of [true,false]){
      const html=renderToStaticMarkup(React.createElement(CompanyMetricsPanel,{result:result(vimelo),single}));
      expect(html).toContain("Synlighet i AI-sök (GEO/AEO)");
      expect(html).toContain("2027-01-01");
      expect(html).toContain("https://vimelo.se/sitemap.xml");
      expect(html).not.toContain("gainpilot.se");
      expect(html).not.toContain("familje-stunden.se");
      expect(html).not.toContain(">0</strong>");
      expect(html).toContain("Ej ansluten");
      expect(html).toContain("Ingen garanti om citeringar eller ranking");
    }
  });
  it("unknown projects and unavailable registry fail closed without borrowing observations",()=>{
    const unknown=renderToStaticMarkup(React.createElement(CompanyMetricsPanel,{result:result({id:"unrelated",slug:"unknown",name:"Unknown"})}));
    expect(unknown).toContain("inte utförd");
    expect(unknown).not.toContain("https://vimelo.se/");
    const missing=renderToStaticMarkup(React.createElement(CompanyMetricsPanel,{result:{state:"unavailable",companies:[]}}));
    expect(missing).not.toContain("GEO/AEO");
  });
  it("the GEO panel resides inside the existing globally hideable metrics wrapper",()=>{
    const html=renderToStaticMarkup(React.createElement(CompanyMetricsVisibility,{view:"dashboard",children:React.createElement(CompanyMetricsPanel,{result:result(vimelo)})}));
    expect(html).toMatch(/hidden="".*Synlighet i AI-sök/);
  });
});
