import { useCallback, useEffect, useRef, useState } from 'react'
import type { Page } from './model'
import { saveProject } from './projects'
import type { Project } from './projects'

type SaveStatus = {
  project: Project
  pages: Page[]
  error?: string
}

export function useProjectSession(pages: Page[]) {
  const [project, setProject] = useState<Project>()
  const [saved, setSaved] = useState<SaveStatus>()
  const jobs = useRef(Promise.resolve())

  const submit = useCallback((target: Project, snapshot: Page[], isCurrent: () => boolean = () => true) => {
    const job = jobs.current.then(async () => {
      if (!isCurrent()) return
      try {
        await saveProject(target, snapshot)
        setSaved({ project: target, pages: snapshot })
      } catch (error) {
        setSaved({ project: target, pages: snapshot, error: error instanceof Error ? error.message : 'The project could not be saved.' })
        throw error
      }
    })
    jobs.current = job.catch(() => undefined)
    return job
  }, [])

  useEffect(() => {
    if (!project) return
    let current = true
    const timer = window.setTimeout(() => {
      void submit(project, pages, () => current).catch(() => undefined)
    }, 500)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [project, pages, submit])

  const current = saved?.project === project && saved?.pages === pages ? saved : undefined
  const pending = !!project && (!current || !!current.error)

  useEffect(() => {
    if (!pending) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pending])

  return {
    project,
    setProject,
    pending,
    error: current?.error,
    async flush() {
      if (project && pending) await submit(project, pages)
    },
    retry() {
      if (project) {
        setSaved(undefined)
        void submit(project, pages).catch(() => undefined)
      }
    },
  }
}
