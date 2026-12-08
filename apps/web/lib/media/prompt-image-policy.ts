/** Provider retirement is scoped to the execution project, not the billing account. */
import type { ExecutionScope } from '@/lib/governance/execution-stop'

export const THE_PROMPT_IMAGE_PROJECT = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
export const THE_PROMPT_IMAGE_SLUG = 'ai-media-automation'
export const PROMPT_IDEOGRAM_DISABLED = 'THE_PROMPT_IDEOGRAM_DISABLED' as const

/** Keep older prepared scenes eligible while excluding rows that require new images. */
export const IDEOGRAM_RETIREMENT_RENDER_FILTER =
  'project_id.neq.' + THE_PROMPT_IMAGE_PROJECT + ',and(images.not.is.null,images.neq.[])'

export function isThePromptImageProject(projectId: string | null | undefined): boolean {
  return projectId?.toLowerCase() === THE_PROMPT_IMAGE_PROJECT
}

export function isIdeogramBlockedForScope(scope: ExecutionScope): boolean {
  if (scope.kind !== 'PROJECT') return false
  return 'projectId' in scope.project
    ? isThePromptImageProject(scope.project.projectId)
    : scope.project.projectSlug === THE_PROMPT_IMAGE_SLUG
}

export class PromptIdeogramDisabledError extends Error {
  readonly code = PROMPT_IDEOGRAM_DISABLED

  constructor() {
    super(PROMPT_IDEOGRAM_DISABLED)
    this.name = 'PromptIdeogramDisabledError'
  }
}

export function assertIdeogramAllowedForScope(scope: ExecutionScope): void {
  if (isIdeogramBlockedForScope(scope)) throw new PromptIdeogramDisabledError()
}

export function isPromptIdeogramDisabled(err: unknown): err is PromptIdeogramDisabledError {
  return err instanceof PromptIdeogramDisabledError
}
