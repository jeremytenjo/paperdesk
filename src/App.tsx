import { useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { ArrowLeft, ChevronDown, Columns, Crop, Download, HardDrive, LoaderCircle, Moon, RotateCw, ScanLine, ShieldCheck, Sun, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { ExportDialog } from '@/components/scanner/ExportDialog'
import { Inspector } from '@/components/scanner/Inspector'
import { Pages } from '@/components/scanner/Pages'
import { ProjectDialog } from '@/components/scanner/ProjectDialog'
import { ProjectHome } from '@/components/scanner/ProjectHome'
import { useProjectLibrary } from '@/scanner/project-library'
import type { ListedProject } from '@/scanner/project-library'
import { useProjectSession } from '@/scanner/project-session'
import { createProject, openProject, pickProjectFolder, supportsProjectFolders } from '@/scanner/projects'
import { Workspace } from '@/components/scanner/Workspace'
import type { View } from '@/components/scanner/Workspace'
import { makeSample } from '@/scanner/sample'
import { useScanner } from '@/scanner/session'
import { usePreview } from '@/scanner/preview'
import type { Corners, Page } from '@/scanner/model'

function getTheme() {
  try {
    const saved = localStorage.getItem('paperdesk-theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch { /* The session can still follow the system theme. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App() {
  const scanner = useScanner()
  const { active, pages, remaining, notice, setNotice } = scanner
  const projectSession = useProjectSession(pages)
  const { project } = projectSession
  const library = useProjectLibrary()
  const { remember } = library
  const [editor, setEditor] = useState(false)
  const [libraryBusy, setLibraryBusy] = useState<string>()
  const [libraryError, setLibraryError] = useState<string>()
  const [quickDraft, setQuickDraft] = useState<Page[]>([])
  const hasDraft = project ? quickDraft.length > 0 : pages.length > 0
  const [projectOpen, setProjectOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const home = useRef<HTMLElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [theme, setTheme] = useState(getTheme)
  const [view, setView] = useState<View>('scan')
  const [crop, setCrop] = useState<{ id: string; corners: Corners }>()
  const [exportOpen, setExportOpen] = useState(false)
  const corners = crop?.id === active?.id ? crop?.corners : undefined
  const { preview, error, updating, retry } = usePreview(editor ? active : undefined, 1700)

  useEffect(() => {
    if (project && !projectSession.pending) remember(project, false)
  }, [project, projectSession.pending, remember])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.style.colorScheme = theme
    try { localStorage.setItem('paperdesk-theme', theme) } catch { /* Theme remains active for the session. */ }
  }, [theme])

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o' && editor && !exportOpen && !projectOpen) {
        event.preventDefault()
        fileInput.current?.click()
      }
      if (event.key === 'Escape' && !exportOpen) setCrop(undefined)
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [editor, exportOpen, projectOpen])

  const add = () => fileInput.current?.click()

  function hasFiles(event: DragEvent) { return event.dataTransfer.types.includes('Files') }
  function onDrop(event: DragEvent) {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (editor && !projectOpen && !exportOpen && !libraryBusy) scanner.importFiles(Array.from(event.dataTransfer.files))
  }

  function enterEditor() {
    setLibraryError(undefined)
    setCrop(undefined)
    setView('scan')
    setEditor(true)
  }

  async function newProject(parent: FileSystemDirectoryHandle, name: string) {
    await projectSession.flush()
    const next = await createProject(parent, name)
    if (project) scanner.replacePages(quickDraft)
    setQuickDraft([])
    projectSession.setProject(next)
    remember(next)
    enterEditor()
  }

  async function loadProject(entry?: ListedProject, discardUnsavedEdits = false) {
    if (libraryBusy || remaining > 0) return
    setLibraryError(undefined)
    if (entry && project?.manifest.id === entry.id && !discardUnsavedEdits) {
      remember(project)
      enterEditor()
      return
    }
    setLibraryBusy(entry?.id ?? 'folder')
    const rememberedFolder = discardUnsavedEdits ? project?.folder : entry ? library.getFolder(entry.id) : undefined
    try {
      const folder = rememberedFolder ?? await pickProjectFolder('open', entry?.id)
      if (!discardUnsavedEdits) await projectSession.flush()
      const next = await openProject(folder, entry?.id)
      if (!project) setQuickDraft(pages)
      scanner.replacePages(next.pages)
      projectSession.setProject(next.project)
      remember(next.project)
      enterEditor()
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) {
        if (entry && rememberedFolder) library.forgetFolder(entry.id)
        const message = failure instanceof Error ? failure.message : 'The project folder could not be opened.'
        setLibraryError(entry && rememberedFolder && !discardUnsavedEdits ? `${message} Select the project again to choose its folder.` : message)
      }
    } finally {
      setLibraryBusy(undefined)
    }
  }

  async function openQuickScan() {
    if (libraryBusy) return
    setLibraryError(undefined)
    setLibraryBusy('quick')
    try {
      if (project) {
        await projectSession.flush()
        remember(project, false)
        scanner.replacePages(quickDraft)
        setQuickDraft([])
        projectSession.setProject(undefined)
      }
      enterEditor()
    } catch (failure) {
      setLibraryError(failure instanceof Error ? failure.message : 'The project could not be saved.')
    } finally {
      setLibraryBusy(undefined)
    }
  }

  function goToProjects() {
    setLibraryError(undefined)
    setEditor(false)
    home.current?.scrollTo(0, 0)
    window.scrollTo(0, 0)
  }
  const navigationBusy = remaining > 0 || !!libraryBusy

  function updateCorners(next: Corners) {
    if (active) setCrop({ id: active.id, corners: next })
  }

  return (
    <div className="app-shell" onDrop={onDrop}
      onDragEnter={(event) => { if (editor && hasFiles(event)) { event.preventDefault(); dragDepth.current++; setDragging(true) } }}
      onDragOver={(event) => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={(event) => {
        if (hasFiles(event)) {
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (!dragDepth.current) setDragging(false)
        }
      }}>
      <input ref={fileInput} type="file" id="image-import" multiple hidden aria-label="Import images"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
        onChange={event => { scanner.importFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
      <header className="app-header">
        <button className="brand" type="button" onClick={goToProjects} disabled={navigationBusy} aria-label="Paperdesk home">
          <span className="brand-mark"><ScanLine size={23} strokeWidth={1.9} aria-hidden="true" /></span>
          <span className="brand-text">
            <span className="brand-name">Paperdesk</span>
            <span className="brand-caption truncate" title={editor ? project?.folder.name : undefined}>
              {editor && project ? project.folder.name : 'Document scanner'}
            </span>
          </span>
        </button>
        <div className="header-actions">
          {editor && <Button className="project-trigger" variant="outline" disabled={navigationBusy}
            onClick={goToProjects} aria-label="Back to projects">
            <ArrowLeft data-icon="inline-start" /> <span>Projects</span>
          </Button>}
          <Button variant="outline" size="icon" aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
            title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>
      {editor ? <>
      <nav className="toolbar" aria-label="Scanner tools">
        <Button variant="outline" className="import-button" aria-label="Import images" onClick={add} title="Import images (Ctrl or ⌘ + O)">
          <Upload data-icon="inline-start" /> <span>Import images</span>
        </Button>
        <Separator orientation="vertical" className="toolbar-divider" />
        <div className="editing-tools">
          <Button variant="ghost" disabled={!active || !!corners} aria-label="Rotate" title="Rotate clockwise"
            onClick={() => active && scanner.changeSettings({ rotation: (active.settings.rotation + 90) % 360 })}>
            <RotateCw data-icon="inline-start" /> <span>Rotate</span>
          </Button>
          <Button variant="ghost" disabled={!active} aria-label="Crop" aria-pressed={!!corners}
            onClick={() => corners ? setCrop(undefined) : active && updateCorners(active.settings.corners)}>
            <Crop data-icon="inline-start" /> <span>Crop</span>
          </Button>
          <Button variant="ghost" disabled={!active || !!corners} aria-label="Compare" aria-pressed={view !== 'scan'}
            onClick={() => setView(view === 'scan' ? 'side' : 'scan')}>
            <Columns data-icon="inline-start" /> <span>Compare</span>
          </Button>
        </div>
        <Button className="export-button" disabled={!pages.length} onClick={() => setExportOpen(true)}>
          <Download data-icon="inline-start" /> <span>Export</span><ChevronDown data-icon="inline-end" />
        </Button>
      </nav>
      <main className="app-main">
        <Pages pages={pages} id={active?.id} add={add} select={id => { scanner.select(id); setCrop(undefined) }}
          remove={id => { if (id === crop?.id) setCrop(undefined); scanner.remove(id) }} move={scanner.move} />
        <Workspace page={active} preview={preview} error={error} retryPreview={retry} updating={updating} remaining={remaining}
          dragging={dragging} view={view} setView={setView} add={add}
          sample={() => { void makeSample().then(file => scanner.importFiles([file])).catch(failure => setNotice(String(failure.message))) }}
          corners={corners} updateCorners={updateCorners}
          resetCorners={() => { if (active) updateCorners(active.detected) }}
          applyCrop={() => { if (corners) scanner.changeSettings({ corners }); setCrop(undefined) }}
          cancelCrop={() => setCrop(undefined)} />
        <Inspector page={active} update={scanner.changeSettings} />
      </main>
      </> : <ProjectHome ref={home} projects={library.projects} supported={supportsProjectFolders()} busy={libraryBusy}
        error={libraryError} hasDraft={hasDraft} create={() => setProjectOpen(true)}
        open={entry => { void loadProject(entry) }} quickScan={() => { void openQuickScan() }} />}
      <footer className="app-footer">
        <span><ShieldCheck size={15} /> Your files stay on this device.</span>
        {(editor || projectSession.pending) && <span className="project-status" role="status">
          {projectSession.pending && !projectSession.error ? <LoaderCircle size={14} className="animate-spin" /> : <HardDrive size={14} />}
          {projectSession.error ? <><span title={projectSession.error}>Save failed</span>
            <Button size="xs" variant="ghost" onClick={projectSession.retry}>Retry save</Button></>
            : project ? (projectSession.pending ? 'Saving to project…' : 'Saved to project') : editor ? 'Edits kept for this session' : ''}
        </span>}
      </footer>
      {notice && <div className="notice" role="status"><p>{notice}</p>
        <Button variant="ghost" size="icon-xs" aria-label="Dismiss message" onClick={() => setNotice('')}><X /></Button>
      </div>}
      {projectSession.error && <div className="project-save-error" role="alert">
        <p>{projectSession.error}</p>
        {libraryError && editor && <p>{libraryError}</p>}
        {editor && project && <Button size="xs" variant="outline" disabled={!!libraryBusy}
          onClick={() => { void loadProject(undefined, true) }}>Discard unsaved edits and reopen</Button>}
      </div>}
      <ProjectDialog open={projectOpen} setOpen={setProjectOpen} hasDraft={hasDraft} create={newProject} />
      <ExportDialog open={exportOpen} setOpen={setExportOpen} pages={pages} active={active} notify={setNotice} project={project} />
    </div>
  )
}
