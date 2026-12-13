'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft, HardDrive, LoaderCircle, Moon, ScanLine, ShieldCheck, Sun, X } from 'lucide-react'
import { SWRConfig } from 'swr'
import { Button } from '@/components/ui/button'
import { ProjectDialog } from '@/components/scanner/ProjectDialog'
import { createPreviewCache } from '@/scanner/preview'
import { useProjectLibrary } from '@/scanner/project-library'
import { useProjectSession } from '@/scanner/project-session'
import { createProject, openProject } from '@/scanner/projects'
import { useScanner } from '@/scanner/session'
import { editorHref, projectNameFromPath } from '@/scanner/workspace-location'
import type { Page } from '@/scanner/model'

type PaperdeskContextValue = {
  scanner: ReturnType<typeof useScanner>
  projectSession: ReturnType<typeof useProjectSession>
  library: ReturnType<typeof useProjectLibrary>
  quickDraft: Page[]
  setQuickDraft: (pages: Page[]) => void
  hasDraft: boolean
  openNewProjectDialog: () => void
  reopening: boolean
  reopenProject: () => Promise<void>
}

const PaperdeskContext = createContext<PaperdeskContextValue | null>(null)

export function usePaperdesk() {
  const value = useContext(PaperdeskContext)
  if (!value) throw new Error('usePaperdesk must be used inside PaperdeskProvider.')
  return value
}

function getTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  try {
    const saved = localStorage.getItem('paperdesk-theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch { /* The session can still follow the system theme. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function PaperdeskShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const scanner = useScanner()
  const { pages, remaining, notice, setNotice } = scanner
  const projectSession = useProjectSession(pages)
  const { project } = projectSession
  const library = useProjectLibrary()
  const { refresh } = library
  const [quickDraft, setQuickDraft] = useState<Page[]>([])
  const hasDraft = project ? quickDraft.length > 0 : pages.length > 0
  const [projectOpen, setProjectOpen] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [reopenError, setReopenError] = useState<string>()
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [themeReady, setThemeReady] = useState(false)

  const routeProjectName = projectNameFromPath(pathname)
  const isQuickRoute = pathname === '/quick-scan' || pathname === '/quick-scan/'
  const isEditorRoute = routeProjectName !== undefined || isQuickRoute
  const navigationBusy = remaining > 0 || reopening

  useEffect(() => {
    if (project && !projectSession.pending) void refresh()
  }, [project, projectSession.pending, refresh])

  useEffect(() => {
    // Hydrate saved/system theme after mount to avoid SSR hydration mismatches.
    // oxlint-disable-next-line react/set-state-in-effect
    setTheme(getTheme())
    setThemeReady(true)
  }, [])

  useEffect(() => {
    if (!themeReady) return
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.style.colorScheme = theme
    try { localStorage.setItem('paperdesk-theme', theme) } catch { /* Theme remains active for the session. */ }
  }, [theme, themeReady])

  async function newProject(name: string) {
    await projectSession.flush()
    const next = await createProject(name)
    if (project) scanner.replacePages(quickDraft)
    setQuickDraft([])
    projectSession.setProject(next)
    setReopenError(undefined)
    router.push(editorHref({ kind: 'project', name }, { view: 'scan' }), { scroll: false })
  }

  async function reopenProject() {
    if (!project || reopening) return
    setReopening(true)
    setReopenError(undefined)
    try {
      const next = await openProject(project.name)
      scanner.replacePages(next.pages)
      projectSession.setProject(next.project)
    } catch (failure) {
      setReopenError(failure instanceof Error ? failure.message : 'The project could not be opened.')
    } finally {
      setReopening(false)
    }
  }

  function goToProjects() {
    setReopenError(undefined)
    router.push('/', { scroll: false })
  }

  const headerCaption = routeProjectName ?? 'Document scanner'

  return (
    <PaperdeskContext.Provider value={{
      scanner,
      projectSession,
      library,
      quickDraft,
      setQuickDraft,
      hasDraft,
      openNewProjectDialog: () => setProjectOpen(true),
      reopening,
      reopenProject,
    }}>
      <div className="app-shell">
        <header className="app-header">
          <button className="brand" type="button" onClick={goToProjects} disabled={navigationBusy} aria-label="Paperdesk home">
            <span className="brand-mark"><ScanLine size={23} strokeWidth={1.9} aria-hidden="true" /></span>
            <span className="brand-text">
              <span className="brand-name">Paperdesk</span>
              <span className="brand-caption truncate" title={routeProjectName}>
                {headerCaption}
              </span>
            </span>
          </button>
          <div className="header-actions">
            {isEditorRoute && <Button className="project-trigger" variant="outline" disabled={navigationBusy}
              onClick={goToProjects} aria-label="Back to projects">
              <ArrowLeft data-icon="inline-start" /> <span>Projects</span>
            </Button>}
            <Button variant="outline" size="icon" aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
              title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? <Sun /> : <Moon />}
            </Button>
          </div>
        </header>

        {children}

        <footer className="app-footer">
          <span><ShieldCheck size={15} /> Your files stay on this device.</span>
          {(isEditorRoute || projectSession.pending) && <span className="project-status" role="status">
            {projectSession.pending && !projectSession.error ? <LoaderCircle size={14} className="animate-spin" /> : <HardDrive size={14} />}
            {projectSession.error ? <><span title={projectSession.error}>Save failed</span>
              <Button size="xs" variant="ghost" onClick={projectSession.retry}>Retry save</Button></>
              : project && (!isQuickRoute || projectSession.pending)
                ? (projectSession.pending ? 'Saving to project…' : 'Saved to project')
                : isQuickRoute ? 'Edits kept for this session' : ''}
          </span>}
        </footer>

        {notice && <div className="notice" role="status"><p>{notice}</p>
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss message" onClick={() => setNotice('')}><X /></Button>
        </div>}

        {projectSession.error && <div className="project-save-error" role="alert">
          <p>{projectSession.error}</p>
          {reopenError && isEditorRoute && <p>{reopenError}</p>}
          {isEditorRoute && project && <Button size="xs" variant="outline" disabled={reopening}
            onClick={() => { void reopenProject() }}>Discard unsaved edits and reopen</Button>}
        </div>}

        <ProjectDialog open={projectOpen} setOpen={setProjectOpen} hasDraft={hasDraft} create={newProject} />
      </div>
    </PaperdeskContext.Provider>
  )
}

export function PaperdeskProvider({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ provider: createPreviewCache }}>
      <PaperdeskShell>{children}</PaperdeskShell>
    </SWRConfig>
  )
}
