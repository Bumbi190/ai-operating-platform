/** These are capability-scoped routes, not shared Supabase authentication. */
export const VIMELO_SCOPE_COOKIE='__Host-vimelo-workspace'
export const VIMELO_SCOPE_PAGE='/vimelo-workspace'
export const VIMELO_SCOPE_REDEEM='/api/vimelo-workspace/redeem'
export const VIMELO_SCOPE_LOGOUT='/api/vimelo-workspace/logout'
export const VIMELO_SCOPE_WEEKLY='/api/vimelo-workspace/weekly-leads'
export const VIMELO_SCOPE_HISTORY='/api/vimelo-workspace/weekly-leads/history'
export const VIMELO_SCOPE_HEADERS={
  'Cache-Control':'private, no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow',
  'X-Frame-Options':'DENY',
} as const

export function scopedVimeloPath(path:string,method:string):boolean {
  return path===VIMELO_SCOPE_PAGE&&(method==='GET'||method==='HEAD') ||
    (path===VIMELO_SCOPE_REDEEM||path===VIMELO_SCOPE_LOGOUT||path===VIMELO_SCOPE_WEEKLY||path===VIMELO_SCOPE_HISTORY)&&method==='POST'
}
export function reservedScopedVimeloPath(path:string):boolean {
  return path===VIMELO_SCOPE_PAGE||path===VIMELO_SCOPE_REDEEM||path===VIMELO_SCOPE_LOGOUT||path===VIMELO_SCOPE_WEEKLY||path===VIMELO_SCOPE_HISTORY
}
