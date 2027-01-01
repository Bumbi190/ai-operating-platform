export type ResearchFill={quantity:number;priceUsd:number;feeUsd:number;at:string}
export type ResearchPosition=ResearchFill & {side:'LONG';markPriceUsd:null;unrealizedPnlUsd:null;stopPriceUsd:null}
export type ResearchTrade={entry:ResearchFill;exit:ResearchFill;pnlUsd:number}
export type ResearchStrategy={id:string;name:string;frequency:'1h'|'15m';equityUsd:number;returnPct:number;closedOOS:number;formalForwardClosed:0;profitFactor:number|null;drawdownPct:number;openPosition:ResearchPosition|null;closedTrades:ResearchTrade[]}
export type ResearchSnapshot={schemaVersion:1;mode:'PAPER_ONLY';phase:'INTERIM_OOS';asOf:string;stale:boolean;strategies:ResearchStrategy[];openCount:number;closedOOS:number;formalForwardClosed:0;profitabilityVerified:false;forge:{status:'RESEARCH_ONLY';observedQuoteFills:number|null};source:{iteration:string;sha256:Record<string,string>}}
export function validateResearchSnapshot(value:unknown,now?:number,requireFresh?:boolean):ResearchSnapshot;
export function researchIsStale(value:ResearchSnapshot,now?:number):boolean;
