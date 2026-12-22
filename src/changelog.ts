export interface ChangelogEntry {
  title: string
  items: string[]
}

/** Reads CHANGELOG.md: `## ` lines start an entry, `- ` lines are its items. */
export function parseChangelog(raw: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      entries.push({ title: line.slice(3).trim(), items: [] })
    } else if (line.startsWith('- ') && entries.length > 0) {
      entries[entries.length - 1].items.push(line.slice(2).trim())
    }
  }
  return entries.filter((entry) => entry.title !== '')
}
