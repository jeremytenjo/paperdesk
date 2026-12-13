import type { Ref } from 'react'
import { ChevronRight, Folder, FolderOpen, FolderPlus, LoaderCircle, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import type { ListedProject } from '@/scanner/project-library'

type Props = {
  ref: Ref<HTMLElement>
  projects: ListedProject[]
  supported: boolean
  busy?: string
  error?: string
  hasDraft: boolean
  create: () => void
  open: (entry?: ListedProject) => void
  quickScan: () => void
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function ProjectHome({ ref, projects, supported, busy, error, hasDraft, create, open, quickScan }: Props) {
  return (
    <main className="project-home" ref={ref}>
      <div className="project-library">
        <header className="library-heading">
          <div>
            <h1>Projects</h1>
            <p>Open a project to scan and organize its documents.</p>
          </div>
          <div className="library-actions">
            <Button variant="outline" size="lg" disabled={!!busy || !supported} onClick={() => open()}>
              {busy === 'folder' ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderOpen data-icon="inline-start" />} Open folder
            </Button>
            <Button size="lg" disabled={!!busy || !supported} onClick={create}><FolderPlus data-icon="inline-start" /> New project</Button>
          </div>
        </header>
        {error && <p className="library-error" role="alert">{error}</p>}
        {!supported && <p className="library-error">Use Chrome or Edge to open local project folders.</p>}
        {projects.length ? (
          <ul className="library-list" aria-label="Saved projects">
            {projects.map(entry => <li key={entry.id}>
              <button className="library-row" disabled={!!busy || !supported} onClick={() => open(entry)}>
                <span className="library-folder"><Folder size={20} aria-hidden="true" /></span>
                <span className="library-name truncate">{entry.name}</span>
                <span className="library-count">{entry.pages} {entry.pages === 1 ? 'page' : 'pages'}</span>
                <time dateTime={new Date(entry.openedAt).toISOString()} className="library-date" title="Last opened">
                  {dateFormat.format(entry.openedAt)}
                </time>
                {busy === entry.id ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
              </button>
            </li>)}
          </ul>
        ) : (
          <Empty className="library-empty">
            <EmptyMedia><span className="library-folder"><Folder size={29} aria-hidden="true" /></span></EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>Create a project or open an existing Paperdesk folder to add it here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <div className="library-bottom">
          <Button variant="ghost" disabled={!!busy} onClick={quickScan}>
            <ScanLine data-icon="inline-start" /> {hasDraft ? 'Resume quick scan' : 'Quick scan'}
          </Button>
        </div>
      </div>
    </main>
  )
}
