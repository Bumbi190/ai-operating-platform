const dateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'})
export function laterFixtureLocalMinute(scheduledAt:string):string{
 const p=Object.fromEntries(dateFormatter.formatToParts(new Date(scheduledAt)).map(part=>[part.type,part.value]))
 // Advance the original Stockholm calendar date, not the wall clock or host timezone.
 // Noon on the following local day is future and avoids the ambiguous DST hour.
 const tomorrow=new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)+1))
 return tomorrow.toISOString().slice(0,10)+'T12:00'
}
