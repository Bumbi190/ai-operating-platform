/** Release the opening phrase early; keep later speech chunks long enough for flow. */
export function takeSpeechChunk(text: string, first: boolean, final: boolean): number {
  const limit = first ? 80 : 220
  const sentence = /[.!?…]+\s/.exec(text)
  if (sentence && sentence.index + sentence[0].length <= limit) return sentence.index + sentence[0].length
  if (first) {
    // A complete question or exclamation can be spoken before the next token.
    if (text.length <= limit && /[!?]$/u.test(text)) return text.length
    // Start at a natural pause even when the opening sentence is still streaming.
    const clause = /^.{28,62}?[,;:]\s/u.exec(text)
    if (clause) return clause[0].length
  }
  if (text.length > limit) {
    const space = text.lastIndexOf(' ', limit - 1)
    return space > 40 ? space + 1 : limit
  }
  return final ? text.length : 0
}
