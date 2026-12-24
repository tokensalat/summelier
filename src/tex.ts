import katex, { type KatexOptions } from 'katex'

// Compute Engine writes e and i as these constants, which KaTeX has no command for
const CONSTANT_MACROS: Readonly<Record<string, string>> = {
  '\\exponentialE': 'e',
  '\\imaginaryI': 'i',
}

// a fresh copy each time: KaTeX may write into the macros it is given
const sharedOptions = (): KatexOptions => ({ macros: { ...CONSTANT_MACROS } })

/** `tex` typeset, with what KaTeX cannot parse drawn in red rather than thrown. */
export function renderTex(tex: string): string {
  return katex.renderToString(tex, { ...sharedOptions(), throwOnError: false })
}

/** True when KaTeX parses `tex` with the same options renderTex uses. */
export function parsesTex(tex: string): boolean {
  try {
    katex.renderToString(tex, { ...sharedOptions(), throwOnError: true })
    return true
  } catch {
    return false
  }
}

/** `tex` at full size, as a fraction, integral or limit is set in a display; for history and preview only. */
export function renderFullSizeTex(tex: string): string {
  return renderTex(`\\displaystyle ${tex}`)
}
