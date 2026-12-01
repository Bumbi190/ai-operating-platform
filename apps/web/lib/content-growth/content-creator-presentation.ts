import type { CreatorCalendarPreview } from './content-creator-calendar-bridge'
const reasons:Record<string,string>={
  daily_policy_missing:'Den befintliga dagliga innehållsplanen saknas.',
  daily_policy_paused_or_disabled:'Daglig policy är pausad eller inaktiv. Reserverade dagar frigörs inte automatiskt.',
  daily_policy_reserved:'Dagar är reserverade i den befintliga dagliga innehållsplanen; detta är inte ett publiceringskvitto.',
  daily_policy_invalid:'Den dagliga innehållsplanen är ofullständig eller kan inte valideras.',
  project_scope_mismatch:'Projektgräns eller projektkoppling behöver kontrolleras.',
  channel_plan_unapproved:'Kanalplanen saknar ett aktuellt, matchande godkännande.',
  weekly_channel_plan_incompatible:'Den befintliga veckoplaneringen stöder i denna pilot endast bildpar på Facebook och Instagram.',
  external_schedule_coverage_missing:'Alla externa och automatiska publiceringar måste vara avstämda först.',
  source_snapshot_incomplete:'Godkänt källmaterial har inte kunnat inventeras fullständigt.',
  calendar_incomplete:'Kalendern är ofullständig eller kunde inte läsas i sin helhet.',
  undated_media_review:'Odaterade mediejobb behöver granskas.',
  week_context_incomplete:'En eller flera veckor saknar ett komplett underlag.',
  channel_plan_changed:'Kanalplanen ändrades mellan avläsningarna.',
  week_already_prepared:'Redan förberedda veckor har lämnats orörda.',
  weekly_review_required:'Veckans befintliga förberedelse kräver granskning.',
  calendar_occasion_reserved:'Bokade eller ändrade publiceringstillfällen har hoppats över.',
  week_context_changed:'Veckounderlaget ändrades mellan avläsningarna.',
  approved_paired_asset_missing:'Inga uttryckligen godkända bildkällor för båda kanalerna.',
  source_or_slot_invalid:'En källa eller ett tillfälle kunde inte valideras.',
  paired_proposal_incomplete:'Ofullständiga kanalpar har stoppats.',
  source_or_slot_review:'Vissa tillfällen saknar lämpligt granskat källmaterial.',
}
export function presentCreatorCalendarPreview(preview:CreatorCalendarPreview){
  const rows=(preview.projection?.proposals??[]).map(p=>({
    date:p.localDate,
    time:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(p.proposedAtUtc)),
    channel:p.channel==='facebook'?'Facebook':p.channel==='instagram'?'Instagram':p.channel,
    topic:p.topic,
    state:'Utkastidé – kräver granskning',
  }))
  const calendarRead=preview.projection!==null
  const policyOnly=!calendarRead&&preview.gaps.includes('daily_policy_reserved')&&preview.policyReservedDays===30
  return {
    title:'Content Creator – 30-dagarsplan',
    range:preview.range.fromDate+' till '+preview.range.toDateExclusive+' (slutdatum ingår inte)',
    status:policyOnly?'Perioden är redan reserverad':preview.status==='review'?'Förslag för granskning':preview.status==='blocked'?'Underlag saknas – planering stoppad':'Inga nya förslag i underlaget',
    note:'Rådgivande översikt utifrån avläst underlag. Inget har skapats i kalendern, schemalagts eller publicerats.',
    counts:{occasions:preview.plannedOccasions,reserved:calendarRead?preview.reservedOccasions:null,prepared:calendarRead?preview.preparedWeeks:null,policyReserved:policyOnly||preview.policySnapshotRead===true?preview.policyReservedDays??null:calendarRead?preview.policyReservedDays??0:null},
    metricsNote:calendarRead?null:'Streck betyder ej kontrollerat. Planerade dagar är inte bekräftade publiceringar.',
    gapHeading:policyOnly?'Befintlig innehållsplan':'Behöver granskas',
    gaps:preview.gaps.map(g=>reasons[g]??'Underlaget behöver granskas.'),
    rows,
  }
}
