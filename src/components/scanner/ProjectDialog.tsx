import { useState } from 'react'
import { FolderPlus, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { pickProjectFolder, validateProjectName } from '@/scanner/projects'

type Props = {
  open: boolean
  setOpen: (open: boolean) => void
  hasDraft: boolean
  create: (parent: FileSystemDirectoryHandle, name: string) => Promise<void>
}

export function ProjectDialog({ open, setOpen, hasDraft, create }: Props) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function toggle(next: boolean) {
    if (busy) return
    setError('')
    if (!next) setName('')
    setOpen(next)
  }

  async function run() {
    if (busy) return
    setError('')
    try {
      const folderName = validateProjectName(name)
      setBusy(true)
      const folder = await pickProjectFolder('new')
      await create(folder, folderName)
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

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>Paperdesk creates a project folder in the location you choose.</DialogDescription>
        </DialogHeader>
        <form className="project-form" onSubmit={event => { event.preventDefault(); void run() }}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="project-name">Project name</FieldLabel>
              <input id="project-name" className="project-input" value={name} maxLength={100}
                onChange={event => setName(event.target.value)} placeholder="e.g. Household receipts" disabled={busy} autoFocus />
            </Field>
          </FieldGroup>
          {hasDraft && <p className="text-xs text-muted-foreground">Your quick scan pages will be added to this project.</p>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <FolderPlus data-icon="inline-start" />}
            {busy ? 'Creating project…' : 'Choose parent folder'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
