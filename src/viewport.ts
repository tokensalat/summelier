// a phone with the soft keyboard open is ~300-400px high
export const SHORT_VIEWPORT = 480

interface ResizeTarget {
  addEventListener(type: 'resize', listener: () => void): void
}

export interface ViewportWindow extends ResizeTarget {
  innerHeight: number
  visualViewport?: ({ height: number } & ResizeTarget) | null
  scrollTo(x: number, y: number): void
}

export interface ViewportRoot {
  style: { setProperty(name: string, value: string): void }
  toggleAttribute(name: string, force: boolean): boolean
}

// iOS keeps the layout viewport full-height when the keyboard opens and pans instead:
// follow the visual viewport so the page shrinks to the space above the keyboard.
export function trackViewport(win: ViewportWindow, root: ViewportRoot): void {
  const visual = win.visualViewport
  const fit = () => {
    const height = visual?.height ?? win.innerHeight
    root.style.setProperty('--vh', `${height}px`)
    root.toggleAttribute('data-short', height < SHORT_VIEWPORT)
    if (visual) win.scrollTo(0, 0)
  }
  if (visual) visual.addEventListener('resize', fit)
  else win.addEventListener('resize', fit)
  fit()
}
