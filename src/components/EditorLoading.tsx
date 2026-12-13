import { Files, LoaderCircle, ScanLine } from 'lucide-react'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'

const pagePlaceholders = [0, 1, 2, 3]

export function EditorLoading({ name }: { name?: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
      <nav className="toolbar" aria-hidden="true">
        <Skeleton className="h-[34px] w-[128px] rounded-lg" />
        <Separator orientation="vertical" className="toolbar-divider" />
        <div className="editing-tools">
          <Skeleton className="h-[34px] w-[76px] rounded-lg" />
          <Skeleton className="h-[34px] w-[68px] rounded-lg" />
          <Skeleton className="h-[34px] w-[88px] rounded-lg" />
        </div>
        <div className="toolbar-end">
          {name && <Skeleton className="h-[34px] w-[132px] rounded-lg" />}
          <Skeleton className="h-[34px] w-[96px] rounded-lg" />
        </div>
      </nav>

      <main className="app-main">
        <aside className="page-sidebar" aria-hidden="true">
          <header className="panel-heading page-heading">
            <Files size={16} />
            <h2>Pages</h2>
            <Skeleton className="ml-auto h-5 w-6 rounded-md" />
          </header>
          <div className="page-sidebar-body">
            <ol className="page-list">
              {pagePlaceholders.map((index) => (
                <li key={index} className="page-item" data-active={index === 0}>
                  <div className="page-thumb">
                    <Skeleton className="size-full rounded-[5px]" />
                  </div>
                  <Skeleton className="mt-1.5 h-3 w-20" />
                  <div className="mt-2 flex items-center justify-between">
                    <Skeleton className="size-3.5 rounded-sm" />
                    <div className="flex items-center gap-1">
                      <Skeleton className="size-5 rounded-md" />
                      <Skeleton className="size-5 rounded-md" />
                      <Skeleton className="size-5 rounded-md" />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <Skeleton className="h-[43px] w-full rounded-lg" />
          </div>
        </aside>

        <section className="workspace" aria-label="Loading document preview">
          <header className="workspace-heading">
            <div className="workspace-title">
              <ScanLine size={17} />
              <h2>Preview</h2>
            </div>
            <Skeleton className="h-[31px] w-[228px] rounded-lg" aria-hidden="true" />
          </header>

          <div className="preview-stage">
            <div className="flex flex-1 items-center justify-center p-6" aria-hidden="true">
              <Skeleton className="aspect-[8.5/11] h-full max-h-[680px] max-w-full rounded-md" />
            </div>
          </div>

          <footer className="workspace-footer">
            <div className="workspace-message" role="status" aria-live="polite">
              <LoaderCircle className="animate-spin" size={14} aria-hidden="true" />
              <span className="truncate">{name ? `Opening ${name}…` : 'Loading workspace…'}</span>
            </div>
            <Skeleton className="h-7 w-[124px] rounded-md" aria-hidden="true" />
          </footer>
        </section>
      </main>
    </div>
  )
}
