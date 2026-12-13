import { useState } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { exportPages } from '@/scanner/export'
import type { ExportOptions, Page } from '@/scanner/model'
import { saveProjectExport } from '@/scanner/projects'
import type { Project } from '@/scanner/projects'

const formats = { pdf: 'PDF', png: 'PNG', jpeg: 'JPEG' }
const papers = { letter: 'Letter', a4: 'A4', legal: 'Legal', original: 'Original dimensions' }
const initialOptions: ExportOptions = { format: 'pdf', paper: 'letter', dpi: 300, quality: 90, scope: 'all' }

export function ExportDialog({ open, setOpen, pages, active, notify, project }: {
  open: boolean; setOpen: (open: boolean) => void; pages: Page[]; active?: Page; notify: (text: string) => void; project?: Project
}) {
  const [options, setOptions] = useState(initialOptions)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const current = options.scope === 'current' && active ? [active] : pages
  const exporting = progress > 0

  function update(patch: Partial<ExportOptions>) {
    setOptions(previous => ({ ...previous, ...patch }))
  }

  function toggle(next: boolean) {
    if (exporting) return
    setError('')
    setOpen(next)
  }

  async function run() {
    if (exporting || !current.length) return
    setError('')
    setProgress(1)
    try {
      await exportPages(current, options, setProgress, project ? (blob, name) => saveProjectExport(project, blob, name) : undefined)
      setOpen(false)
      notify(project ? 'Export saved in the project’s exports folder.' : options.format === 'pdf' ? 'PDF export ready.' : `${current.length} ${current.length === 1 ? 'image' : 'images'} exported.`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Export failed.')
    } finally {
      setProgress(0)
    }
  }

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogContent className="export-dialog sm:max-w-md" showCloseButton={!exporting}>
        <DialogHeader>
          <DialogTitle>Export scans</DialogTitle>
          <DialogDescription>{project ? 'Export files will be saved in this project’s exports folder.' : 'Choose a format and page size for your download.'}</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel>File format</FieldLabel>
            <ToggleGroup aria-label="File format" className="export-options" variant="outline" value={[options.format]} disabled={exporting}
              onValueChange={values => { if (values[0]) update({ format: values[0] as ExportOptions['format'] }) }}>
              {Object.entries(formats).map(([value, label]) => <ToggleGroupItem key={value} value={value}>{label}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor="paper-size">Paper size</FieldLabel>
            <Select value={options.paper} disabled={exporting}
              onValueChange={value => { if (value) update({ paper: value as ExportOptions['paper'] }) }}>
              <SelectTrigger id="paper-size" className="w-full"><SelectValue>{papers[options.paper]}</SelectValue></SelectTrigger>
              <SelectContent><SelectGroup>
                {Object.entries(papers).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectGroup></SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Resolution</FieldLabel>
            <ToggleGroup aria-label="Resolution" className="export-options" variant="outline" value={[String(options.dpi)]} disabled={exporting}
              onValueChange={values => { if (values[0]) update({ dpi: Number(values[0]) as ExportOptions['dpi'] }) }}>
              <ToggleGroupItem value="150">150 DPI</ToggleGroupItem><ToggleGroupItem value="300">300 DPI</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          {options.format !== 'png' && <Field>
            <div className="export-quality"><FieldLabel>Image quality</FieldLabel><output>{options.quality}%</output></div>
            <Slider ariaLabel="Image quality" min={20} max={100} value={[options.quality]} disabled={exporting}
              onValueChange={value => update({ quality: typeof value === 'number' ? value : value[0] })} />
          </Field>}
          {pages.length > 1 && <Field>
            <FieldLabel>Pages</FieldLabel>
            <ToggleGroup aria-label="Pages to export" className="export-options" variant="outline" value={[options.scope]} disabled={exporting}
              onValueChange={values => { if (values[0]) update({ scope: values[0] as ExportOptions['scope'] }) }}>
              <ToggleGroupItem value="all">All pages ({pages.length})</ToggleGroupItem><ToggleGroupItem value="current">Selected page</ToggleGroupItem>
            </ToggleGroup>
          </Field>}
        </FieldGroup>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => toggle(false)} disabled={exporting}>Cancel</Button>
          <Button onClick={() => void run()} disabled={exporting || !current.length}>
            {exporting ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <Download data-icon="inline-start" />}
            {exporting ? `Exporting ${progress} of ${current.length}` : `${project ? 'Save' : 'Download'} ${formats[options.format]}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
