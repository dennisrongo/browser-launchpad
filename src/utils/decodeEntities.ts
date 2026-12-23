/** Turns "Q&amp;A" from an HTML source into "Q&A". */
export function decodeEntities(text: string): string {
  const field = document.createElement('textarea')
  field.innerHTML = text
  return field.value
}
