export type View = 'scan' | 'side' | 'wipe'

export const viewNames = { scan: 'scan', side: 'side-by-side', wipe: 'slider' } as const

export function parseView(mode: string | null): View {
  return mode === viewNames.side ? 'side' : mode === viewNames.wipe ? 'wipe' : 'scan'
}

export function editorHref(
  target: { kind: 'project'; name: string } | { kind: 'quick' },
  options: { page?: string; view: View },
) {
  const path = target.kind === 'project' ? `/project/${encodeURIComponent(target.name)}` : '/quick-scan'
  const params = new URLSearchParams()
  if (options.page) params.set('page', options.page)
  params.set('view', viewNames[options.view])
  return `${path}?${params}`
}

export function projectNameFromPath(pathname: string): string | undefined {
  const match = /^\/project\/([^/]+)\/?$/.exec(pathname)
  if (!match) return undefined
  try {
    const name = decodeURIComponent(match[1])
    if (!name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..') return name
  } catch { /* Malformed segment falls back to undefined. */ }
  return undefined
}
