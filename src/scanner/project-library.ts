import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project } from './projects'

const storageKey = 'paperdesk-projects'

export type ListedProject = {
  id: string
  name: string
  pages: number
  openedAt: number
}

function readProjects(): ListedProject[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (!Array.isArray(list)) return []
    return list.filter((entry): entry is ListedProject => !!entry
      && typeof entry.id === 'string' && typeof entry.name === 'string'
      && Number.isSafeInteger(entry.pages) && entry.pages >= 0
      && typeof entry.openedAt === 'number' && Number.isFinite(entry.openedAt))
  } catch {
    return []
  }
}

export function useProjectLibrary() {
  const [projects, setProjects] = useState(readProjects)
  const list = useRef(projects)
  const folders = useRef(new Map<string, FileSystemDirectoryHandle>())

  useEffect(() => {
    function synchronize(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) {
        list.current = readProjects()
        setProjects(list.current)
      }
    }
    window.addEventListener('storage', synchronize)
    return () => window.removeEventListener('storage', synchronize)
  }, [])

  const remember = useCallback((project: Project, touch = true) => {
    const id = project.manifest.id
    folders.current.set(id, project.folder)
    const latest = readProjects()
    const entries = [...latest, ...list.current.filter(item => !latest.some(stored => stored.id === item.id))]
    const previous = entries.find(item => item.id === id)
    const next = {
      id, name: project.folder.name, pages: project.manifest.pages.length,
      openedAt: touch ? Date.now() : previous?.openedAt ?? Date.now(),
    }
    if (previous && previous.name === next.name && previous.pages === next.pages && previous.openedAt === next.openedAt) return
    const updated = [next, ...entries.filter(item => item.id !== id)].sort((a, b) => b.openedAt - a.openedAt)
    try { localStorage.setItem(storageKey, JSON.stringify(updated)) } catch { /* The list remains usable for this tab. */ }
    list.current = updated
    setProjects(updated)
  }, [])

  return { projects, remember, getFolder: (id: string) => folders.current.get(id), forgetFolder: (id: string) => folders.current.delete(id) }
}
