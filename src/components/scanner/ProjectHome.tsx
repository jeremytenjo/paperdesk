import type { Ref } from 'react'
import { ChevronRight, Folder, FolderOpen, FolderPlus, LoaderCircle, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import type { ListedProject } from '@/scanner/project-format'

type Props = {
  ref: Ref<HTMLElement>
  projects: ListedProject[]
  loading: boolean
  busy?: string
  error?: string
  hasDraft: boolean
  create: () => void
  openFolder: () => void
  openingFolder?: boolean
  open: (name: string) => void
  quickScan: () => void
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function ProjectHome({ ref, projects, loading, busy, error, hasDraft, create, openFolder, openingFolder, open, quickScan }: Props) {
  return (
    <main className="project-home" ref={ref}>
      <div className="project-library">
        <header className="library-heading">
          <div>
            <h1>Projects</h1>
            <p>Open a project to scan and organize its documents.</p>
          </div>
          <div className="library-actions">
            <Button variant="outline" size="lg" disabled={!!busy || openingFolder} onClick={openFolder}>
              {openingFolder ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderOpen data-icon="inline-start" />}
              Open folder
            </Button>
            <Button size="lg" disabled={!!busy || openingFolder} onClick={create}><FolderPlus data-icon="inline-start" /> New project</Button>
          </div>
        </header>
        {error && <p className="library-error" role="alert">{error}</p>}
        {loading ? (
          <ul className="library-list" aria-label="Loading projects" aria-busy="true">
            {[0, 1, 2].map((index) => (
              <li key={index} className="library-row">
                <Skeleton className="size-[37px] rounded-[9px]" />
                <Skeleton className="h-4 w-48 max-w-full" />
                <Skeleton className="h-3.5 w-12" />
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="size-4 rounded-sm" />
              </li>
            ))}
          </ul>
        ) : projects.length ? (
          <ul className="library-list" aria-label="Saved projects">
            {projects.map(entry => <li key={entry.name}>
              <button className="library-row" disabled={!!busy} onClick={() => open(entry.name)}>
                <span className="library-folder"><Folder size={20} aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="library-name block truncate">{entry.name}</span>
                  {entry.path && <span className="block truncate text-xs text-muted-foreground" title={entry.path}>{entry.path}</span>}
                </span>
                <span className="library-count">{entry.pages} {entry.pages === 1 ? 'page' : 'pages'}</span>
                <time dateTime={new Date(entry.modifiedAt).toISOString()} className="library-date" title="Last modified">
                  {dateFormat.format(entry.modifiedAt)}
                </time>
                {busy === entry.name ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
              </button>
            </li>)}
          </ul>
        ) : (
          <Empty className="library-empty">
            <EmptyMedia><span className="library-folder"><Folder size={29} aria-hidden="true" /></span></EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>New projects are saved in the local projects folder.</EmptyDescription>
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
