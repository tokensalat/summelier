export interface ChangelogEntry {
  title: string
  pr?: number
  items: string[]
}

const TRAILING_PR = /\s\(#(\d+)\)$/

function startEntry(heading: string): ChangelogEntry {
  const match = TRAILING_PR.exec(heading)
  if (!match) return { title: heading, items: [] }
  return { title: heading.slice(0, match.index), pr: Number(match[1]), items: [] }
}

/** Reads CHANGELOG.md: `## ` lines start an entry, `- ` lines are its items. */
export function parseChangelog(raw: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      entries.push(startEntry(line.slice(3).trim()))
    } else if (line.startsWith('- ') && entries.length > 0) {
      entries[entries.length - 1].items.push(line.slice(2).trim())
    }
  }
  return entries.filter((entry) => entry.title !== '')
}
