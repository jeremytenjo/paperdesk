import { useState } from 'react'
import { Download, FolderOpen, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { exportPages } from '@/scanner/export'
import type { ExportOptions, Page } from '@/scanner/model'
import { invalidFileCharacters } from '@/scanner/project-format'
import { pickFolder, revealPathInFinder, saveExportToFolder, saveProjectExport } from '@/scanner/projects'
import type { Project } from '@/scanner/projects'
import type { Notice } from '@/scanner/session'

const pdfExportOptions: ExportOptions = {
  format: 'pdf',
  paper: 'letter',
  dpi: 300,
  quality: 90,
  scope: 'all',
}

function defaultPdfStem(project: Project | undefined, pages: Page[]) {
  if (project) return project.name
  const first = pages[0]?.file.name.replace(/\.[^.]+$/, '')
  return first ? `${first}-scan` : 'scan'
}

function formatPdfFilename(input: string) {
  const trimmed = input.trim().replace(/\.pdf$/i, '')
  const sanitized = trimmed.replaceAll(new RegExp(invalidFileCharacters, 'g'), '-').trim().slice(0, 90)
  return sanitized ? `${sanitized}.pdf` : ''
}

export function ExportDialog({ open, setOpen, pages, notify, project }: {
  open: boolean
  setOpen: (open: boolean) => void
  pages: Page[]
  notify: (notice: Notice) => void
  project?: Project
}) {
  const [name, setName] = useState(() => defaultPdfStem(project, pages))
  const [destination, setDestination] = useState<{ path: string; displayPath: string }>()
  const [picking, setPicking] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const exporting = progress > 0

  const defaultDisplay = project
    ? `${project.path ?? `projects/${project.name}`}/exports`
    : 'Browser downloads'

  function toggle(next: boolean) {
    if (exporting || picking) return
    setError('')
    if (next) setName(defaultPdfStem(project, pages))
    setOpen(next)
  }

  async function chooseDestination() {
    if (exporting || picking) return
    setError('')
    setPicking(true)
    try {
      const chosen = await pickFolder('Choose where to save the PDF')
      if (chosen) setDestination(chosen)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open the folder picker.')
    } finally {
      setPicking(false)
    }
  }

  async function run() {
    if (exporting || picking || !pages.length) return
    const filename = formatPdfFilename(name)
    if (!filename) {
      setError('Enter a file name.')
      return
    }
    setError('')
    setProgress(1)
    try {
      let savedFilename = filename
      let savedDir = destination?.displayPath ?? (project ? `${project.path ?? `projects/${project.name}`}/exports` : '')
      let savedFilePath: string | undefined
      await exportPages(
        pages,
        pdfExportOptions,
        setProgress,
        destination
          ? async (blob) => {
              const saved = await saveExportToFolder(destination.path, blob, filename)
              savedFilename = saved.filename
              savedDir = saved.displayPath
              savedFilePath = saved.filePath
            }
          : project
            ? async (blob) => {
                const saved = await saveProjectExport(project, blob, filename)
                savedFilename = saved.filename
                savedDir = saved.displayPath
                savedFilePath = saved.filePath
              }
            : undefined,
        filename,
      )
      setOpen(false)
      notify(
        savedDir
          ? {
              message: `Saved ${savedFilename} in ${savedDir}/.`,
              action: savedFilePath
                ? { label: 'Open in Finder', onClick: () => { void revealPathInFinder(savedFilePath!) } }
                : undefined,
            }
          : `Downloaded ${filename}.`,
      )
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Export failed.')
    } finally {
      setProgress(0)
    }
  }

  const pageSummary = `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`
  const savesToDisk = Boolean(destination || project)

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogContent className="export-dialog sm:max-w-md" showCloseButton={!exporting && !picking}>
        <DialogHeader>
          <DialogTitle>Export PDF</DialogTitle>
          <DialogDescription>
            Creates a single PDF ({pageSummary}) and saves it to your chosen folder.
          </DialogDescription>
        </DialogHeader>
        <form className="project-form" onSubmit={event => { event.preventDefault(); void run() }}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="export-filename">File name</FieldLabel>
              <div className="flex items-center gap-2">
                <input
                  id="export-filename"
                  className="project-input flex-1"
                  value={name}
                  maxLength={90}
                  onChange={event => setName(event.target.value)}
                  onFocus={event => event.currentTarget.select()}
                  placeholder="e.g. evaluation-response"
                  disabled={exporting || picking}
                  autoFocus
                />
                <span className="text-xs text-muted-foreground">.pdf</span>
              </div>
            </Field>
            <Field>
              <FieldLabel>Destination</FieldLabel>
              <div className="flex items-center gap-2">
                <div
                  className="project-input flex min-w-0 flex-1 items-center text-xs text-muted-foreground"
                  title={destination?.path ?? defaultDisplay}
                >
                  <span className="truncate">{destination?.displayPath ?? defaultDisplay}</span>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={exporting || picking} onClick={() => void chooseDestination()}>
                  {picking ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderOpen data-icon="inline-start" />}
                  Choose…
                </Button>
              </div>
            </Field>
          </FieldGroup>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={() => toggle(false)} disabled={exporting || picking}>Cancel</Button>
            <Button type="submit" disabled={exporting || picking || !pages.length || !name.trim()}>
              {exporting ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <Download data-icon="inline-start" />}
              {exporting ? `Exporting ${progress} of ${pages.length}` : savesToDisk ? 'Save PDF' : 'Download PDF'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
