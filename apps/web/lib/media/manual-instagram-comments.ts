import { isProjectId } from '@/lib/media/social-bindings'

export const THE_PROMPT_COMMENT_PROJECT = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
export const THE_PROMPT_INSTAGRAM_ACCOUNT = '17841437027967629'

/** Instagram-only opt-in. A project ID must already be resolved and verified for
 * intake; callers never infer policy from global publishing credentials. */
export function isManualInstagramProject(projectId: string): boolean {
  if (!isProjectId(projectId) || projectId.toLowerCase() !== THE_PROMPT_COMMENT_PROJECT) return false
  return (process.env.ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS ?? '').split(',')
    .map(value => value.trim().toLowerCase()).filter(isProjectId)
    .includes(projectId.toLowerCase())
}
