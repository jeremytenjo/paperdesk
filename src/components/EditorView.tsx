'use client'

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Columns, Crop, Download, FolderOpen, LoaderCircle, RotateCw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { EditorLoading } from '@/components/EditorLoading'
import { usePaperdesk } from '@/components/PaperdeskProvider'
import { ExportDialog } from '@/components/scanner/ExportDialog'
import { Pages } from '@/components/scanner/Pages'
import { Workspace } from '@/components/scanner/Workspace'
import { openProject, openProjectFolder } from '@/scanner/projects'
import { makeSample } from '@/scanner/sample'
import { pageLinkId } from '@/scanner/session'
import { usePreview } from '@/scanner/preview'
import { editorHref, parseView } from '@/scanner/workspace-location'
import type { View } from '@/scanner/workspace-location'
import type { Corners } from '@/scanner/model'

type Props =
  | { mode: 'project'; projectName: string }
  | { mode: 'quick'; projectName?: undefined }

export function EditorView({ mode, projectName }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = searchParams.toString()

  const { scanner, projectSession, quickDraft, setQuickDraft } = usePaperdesk()
  const { pages, remaining, importTotal, setNotice } = scanner
  const { project } = projectSession

  const view = parseView(searchParams.get('view'))
  const selectedPage = searchParams.get('page') || undefined

  const ready = mode === 'project' ? project?.name === projectName : !project
  const active = ready ? (pages.find(page => pageLinkId(page) === selectedPage) ?? pages[0]) : undefined

  const [loadError, setLoadError] = useState<{ target?: string; message: string }>()
  const [retryCount, setRetryCount] = useState(0)
  const [crop, setCrop] = useState<{ id: string; corners: Corners }>()
  const [exportOpen, setExportOpen] = useState(false)
  const [openingFolder, setOpeningFolder] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const target = mode === 'project' ? projectName : undefined
  const activeError = loadError?.target === target ? loadError?.message : undefined
  const corners = crop?.id === active?.id ? crop?.corners : undefined
  const { preview, error, updating, retry } = usePreview(ready ? active : undefined, 1700)

  const navigateEditor = useCallback((next: { page?: string; view: View }, replace = false) => {
    const url = editorHref(
      mode === 'project' ? { kind: 'project', name: projectName } : { kind: 'quick' },
      next,
    )
    const current = search ? `${pathname}?${search}` : pathname
    if (url === current) return
    if (replace) router.replace(url, { scroll: false })
    else router.push(url, { scroll: false })
  }, [mode, pathname, projectName, router, search])

  const syncWorkspace = useEffectEvent(async (name: string | undefined, signal: AbortSignal) => {
    try {
      await projectSession.flush()
      signal.throwIfAborted()
      if (name !== undefined) {
        const next = await openProject(name, signal)
        signal.throwIfAborted()
        if (!project) setQuickDraft(pages)
        scanner.replacePages(next.pages)
        projectSession.setProject(next.project)
      } else {
        scanner.replacePages(quickDraft)
        setQuickDraft([])
        projectSession.setProject(undefined)
      }
      setLoadError(undefined)
    } catch (failure) {
      if (!signal.aborted) {
        setLoadError({ target: name, message: failure instanceof Error ? failure.message : 'The project could not be opened.' })
      }
    }
  })

  useEffect(() => {
    if (ready || remaining > 0) return
    const controller = new AbortController()
    void syncWorkspace(target, controller.signal)
    return () => controller.abort()
  }, [ready, target, remaining, retryCount])

  useEffect(() => {
    if (!ready) return
    navigateEditor({ page: active ? pageLinkId(active) : undefined, view }, true)
  }, [ready, active, view, navigateEditor])

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o' && ready && !exportOpen) {
        event.preventDefault()
        fileInput.current?.click()
      }
      if (event.key === 'Escape' && !exportOpen) setCrop(undefined)
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [ready, exportOpen])

  if (!ready) {
    if (activeError) {
      return (
        <main className="project-home">
          <div className="import-progress-center" style={{ minHeight: '100%' }}>
            <div className="import-progress" role="alert">
              <div className="import-progress-content">
                <div className="import-progress-label">
                  <strong>Could not open {projectName ? `"${projectName}"` : 'workspace'}</strong>
                  <span>{activeError}</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Button size="sm" onClick={() => { setLoadError(undefined); setRetryCount(c => c + 1) }}>
                    Try again
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => router.push('/', { scroll: false })}>
                    Back to projects
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </main>
      )
    }
    return <EditorLoading name={projectName} />
  }

  const add = () => fileInput.current?.click()
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  function onDrop(event: DragEvent) {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (!exportOpen) scanner.importFiles(Array.from(event.dataTransfer.files))
  }

  async function handleOpenInFinder() {
    if (!project || openingFolder) return
    setOpeningFolder(true)
    try {
      await openProjectFolder(project.name)
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : 'Could not open the project folder.')
    } finally {
      setOpeningFolder(false)
    }
  }

  function setView(next: View) {
    navigateEditor({ page: active ? pageLinkId(active) : selectedPage, view: next })
  }

  function selectPage(id: string) {
    const page = pages.find(item => item.id === id)
    if (page) {
      setCrop(undefined)
      navigateEditor({ page: pageLinkId(page), view })
    }
  }

  function removePage(id: string) {
    if (id === crop?.id) setCrop(undefined)
    if (active?.id === id) {
      const index = pages.findIndex(page => page.id === id)
      const next = pages[index + 1] ?? pages[index - 1]
      navigateEditor({ page: next ? pageLinkId(next) : undefined, view }, true)
    }
    scanner.remove(id)
  }

  function updateCorners(next: Corners) {
    if (active) setCrop({ id: active.id, corners: next })
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onDrop={onDrop}
      onDragEnter={(event) => { if (hasFiles(event)) { event.preventDefault(); dragDepth.current++; setDragging(true) } }}
      onDragOver={(event) => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={(event) => {
        if (hasFiles(event)) {
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (!dragDepth.current) setDragging(false)
        }
      }}
    >
      <input
        ref={fileInput}
        type="file"
        id="image-import"
        multiple
        hidden
        aria-label="Import images"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
        onChange={event => { scanner.importFiles(Array.from(event.target.files ?? [])); event.target.value = '' }}
      />
      <nav className="toolbar" aria-label="Scanner tools">
        <Button variant="outline" className="import-button" aria-label="Import images" onClick={add} title="Import images (Ctrl or ⌘ + O)">
          <Upload data-icon="inline-start" /> <span>Import images</span>
        </Button>
        <Separator orientation="vertical" className="toolbar-divider" />
        <div className="editing-tools">
          <Button variant="ghost" disabled={!active || !!corners} aria-label="Rotate" title="Rotate clockwise"
            onClick={() => active && scanner.changeSettings(active.id, { rotation: (active.settings.rotation + 90) % 360 })}>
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
        <div className="toolbar-end">
          {project && (
            <Button variant="outline" disabled={openingFolder} onClick={() => void handleOpenInFinder()}>
              {openingFolder ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderOpen data-icon="inline-start" />}
              <span>Open in Finder</span>
            </Button>
          )}
          <Button className="export-button" disabled={!pages.length} onClick={() => setExportOpen(true)}>
            <Download data-icon="inline-start" />
            <span>Export</span>
          </Button>
        </div>
      </nav>
      <main className="app-main">
        <Pages pages={pages} id={active?.id} add={add} select={selectPage}
          remove={removePage} move={scanner.move} />
        <Workspace
          page={active}
          preview={preview}
          error={error}
          retryPreview={retry}
          updating={updating}
          remaining={remaining}
          importTotal={importTotal}
          dragging={dragging}
          view={view}
          setView={setView}
          add={add}
          sample={() => { void makeSample().then(file => scanner.importFiles([file])).catch(failure => setNotice(String(failure.message))) }}
          corners={corners}
          updateCorners={updateCorners}
          resetCorners={() => { if (active) updateCorners(active.detected) }}
          applyCrop={() => { if (active && corners) scanner.changeSettings(active.id, { corners }); setCrop(undefined) }}
          cancelCrop={() => setCrop(undefined)}
        />
      </main>
      <ExportDialog key={project?.name ?? 'quick'} open={exportOpen} setOpen={setExportOpen} pages={pages} notify={setNotice} project={project} />
    </div>
  )
}
