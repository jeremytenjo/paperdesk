import { ChevronDown, ChevronUp, Files, FileText, GripVertical, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useObjectUrl } from '@/scanner/session'
import type { Page } from '@/scanner/model'

type Props = {
  pages: Page[]
  id?: string
  add: () => void
  select: (id: string) => void
  remove: (id: string) => void
  move: (id: string, target: number) => void
}

const dragType = 'application/x-paperdesk-page'

function Thumbnail({ page }: { page: Page }) {
  const url = useObjectUrl(page.thumbnail)
  return url ? <img src={url} alt="" draggable={false} /> : <FileText size={20} />
}

export function Pages({ pages, id, add, select, remove, move }: Props) {
  return (
    <aside className="page-sidebar" aria-label="Document pages">
      <header className="panel-heading page-heading">
        <Files size={16} /><h2>Pages</h2><span className="page-count">{pages.length}</span>
      </header>
      <div className="page-sidebar-body">
        <ol className="page-list" aria-label="Imported pages">
          {pages.map((page, index) => (
            <li key={page.id} className="page-item" data-active={page.id === id} draggable
              onDragStart={(event) => { event.dataTransfer.setData(dragType, page.id); event.dataTransfer.effectAllowed = 'move' }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(dragType)) {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                }
              }}
              onDrop={(event) => {
                const source = event.dataTransfer.getData(dragType)
                if (source) { event.preventDefault(); move(source, index) }
              }}>
              <button className="page-select" onClick={() => select(page.id)} aria-current={page.id === id ? 'page' : undefined}>
                <div className="page-thumb"><Thumbnail page={page} /><span>{index + 1}</span></div>
                <span className="page-name truncate" title={page.file.name}>{page.file.name}</span>
              </button>
              <div className="page-actions">
                <GripVertical size={14} className="page-grip" aria-hidden="true" />
                <Button aria-label={`Move page ${index + 1} up`} title="Move up" variant="ghost" size="icon-xs"
                  disabled={index === 0} onClick={() => move(page.id, index - 1)}><ChevronUp /></Button>
                <Button aria-label={`Move page ${index + 1} down`} title="Move down" variant="ghost" size="icon-xs"
                  disabled={index === pages.length - 1} onClick={() => move(page.id, index + 1)}><ChevronDown /></Button>
                <Button aria-label={`Remove page ${index + 1}`} title="Remove page" variant="ghost" size="icon-xs"
                  onClick={() => remove(page.id)}><X /></Button>
              </div>
            </li>
          ))}
        </ol>
        <Button className="add-page" variant="outline" onClick={add}><Plus data-icon="inline-start" /> Add images</Button>
        {!pages.length && <p className="sidebar-hint">Imported pages will appear here.</p>}
        {pages.length > 1 && <p className="sidebar-hint">Drag pages to reorder.</p>}
      </div>
    </aside>
  )
}
