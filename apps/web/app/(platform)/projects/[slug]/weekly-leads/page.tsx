import Link from 'next/link'
import {notFound} from 'next/navigation'
import {loadWeeklyLeads} from '@/lib/vimelo-sales/weekly-leads-server'
import {VimeloWeeklyLeads} from '@/components/platform/vnext/VimeloWeeklyLeads'
import styles from '@/components/platform/vnext/VimeloWeeklyLeads.module.css'
export const dynamic='force-dynamic'
export default async function WeeklyLeadsPage({params}:{params:{slug:string}}){
 if(params.slug!=='vimelo')notFound()
 const result=await loadWeeklyLeads()
 if(!result)notFound()
 return <main className={styles.page}>
  <Link href="/projects/vimelo" className={styles.back}>← VIMELO</Link>
  <VimeloWeeklyLeads result={result}/>
 </main>
}
