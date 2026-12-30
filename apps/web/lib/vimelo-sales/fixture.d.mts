export type FixtureProject = { id: string; slug: string; executionPaused: boolean | null }
export type FixtureReview = {
  project: { id: string; slug: 'vimelo' }
  mode: 'SYNTHETIC_DRY_RUN'
  status: string
  sendEnabled: false
  realSends: 0
  week: { key: string; limit: number; reservedBefore: number; remaining: number }
  reviewQueue: Array<{
    id: string
    projectId: string
    companyName: string
    recipientPreview: string
    sender: { email: string; verification: 'unverified-placeholder' }
    state: 'pending_review'
    sendEnabled: false
    demo: { id: string; industry: string; name: string; url: string; kind: 'fictional-demo'; approval: 'preview-only' }
    draft: { subject: string; body: string }
  }>
  blocked: Array<{ position: number; reason: string }>
  notes: string[]
}
export function reasonText(reason: string): string
export function makeFixturePreview(project?: FixtureProject, platformPaused?: boolean | null): FixtureReview
export function renderFixtureReview(result: FixtureReview): string
