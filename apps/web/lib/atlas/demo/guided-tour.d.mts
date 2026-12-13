export type GuidedTourStep = Readonly<{path:string;title:string;narration:string}>
export const GUIDED_TOUR: readonly GuidedTourStep[]
export function tourHref(step:GuidedTourStep):string|null
