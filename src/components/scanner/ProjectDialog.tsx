import { useEffect, useState } from 'react'
import { FolderOpen, FolderPlus, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { validateProjectName } from '@/scanner/project-format'
import { getDefaultLocation, pickFolder } from '@/scanner/projects'

type Props = {
  open: boolean
  setOpen: (open: boolean) => void
  hasDraft: boolean
  create: (name: string, parentDir?: string) => Promise<void>
}

export function ProjectDialog({ open, setOpen, hasDraft, create }: Props) {
  const [name, setName] = useState('')
  const [location, setLocation] = useState<{ path: string; displayPath: string }>()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || location) return
    let active = true
    void getDefaultLocation()
      .then(result => { if (active) setLocation(result) })
      .catch(() => undefined)
    return () => { active = false }
  }, [open, location])

  function toggle(next: boolean) {
    if (busy || picking) return
    setError('')
    if (!next) setName('')
    setOpen(next)
  }

  async function chooseLocation() {
    if (busy || picking) return
    setError('')
    setPicking(true)
    try {
      const chosen = await pickFolder('Choose where to create the project folder')
      if (chosen) setLocation(chosen)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open the folder picker.')
    } finally {
      setPicking(false)
    }
  }

  async function run() {
    if (busy || picking) return
    setError('')
    try {
      const folderName = validateProjectName(name)
      setBusy(true)
      await create(folderName, location?.path)
      setOpen(false)
      setName('')
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) {
        setError(failure instanceof Error ? failure.message : 'The project folder could not be accessed.')
      }
    } finally {
      setBusy(false)
    }
  }

  const trimmed = name.trim()

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy && !picking}>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>Paperdesk creates a folder on your Mac for originals, scans, and PDF exports.</DialogDescription>
        </DialogHeader>
        <form className="project-form" onSubmit={event => { event.preventDefault(); void run() }}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="project-name">Project name</FieldLabel>
              <input id="project-name" className="project-input" value={name} maxLength={100}
                onChange={event => setName(event.target.value)} placeholder="e.g. Household receipts" disabled={busy || picking} autoFocus />
            </Field>
            <Field>
              <FieldLabel>Folder location</FieldLabel>
              <div className="flex items-center gap-2">
                <div className="project-input flex min-w-0 flex-1 items-center text-xs text-muted-foreground" title={location?.path}>
                  <span className="truncate">
                    {location ? (trimmed ? `${location.displayPath}/${trimmed}` : location.displayPath) : 'Loading…'}
                  </span>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={busy || picking} onClick={() => void chooseLocation()}>
                  {picking ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderOpen data-icon="inline-start" />}
                  Choose…
                </Button>
              </div>
            </Field>
          </FieldGroup>
          {hasDraft && <p className="text-xs text-muted-foreground">Your quick scan pages will be added to this project.</p>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <Button type="submit" disabled={busy || picking || !trimmed}>
            {busy ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderPlus data-icon="inline-start" />}
            {busy ? 'Creating project…' : 'Create project'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
