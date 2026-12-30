// FTS narrows candidates. The caller checks the complete phrase, including
// spaces and punctuation, against the original text before citing a match.
export function normalizeText(text: string): string {
  return text.normalize('NFKC').toLowerCase()
}

function terms(text: string, indexing: boolean): string[] {
  const result = new Set<string>()
  for (const word of normalizeText(text).match(/[\p{L}\p{N}]+/gu) ?? []) {
    const characters = Array.from(word)
    let previous = ''
    for (const character of characters) {
      if (indexing || characters.length === 1) result.add(character)
      if (previous) result.add(previous + character)
      previous = character
    }
  }
  return [...result]
}

export function indexTerms(text: string): string {
  return terms(text, true).join(' ')
}

export function matchExpression(query: string): string {
  return terms(query, false)
    .map((term) => '"' + term + '"')
    .join(' AND ')
}
