import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import { ArrowLeftRight, Check, Columns, FileText, Image, LoaderCircle, Maximize, Minus, Plus, ScanLine, Square, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { isConvex } from '@/scanner/model'
import type { Corners, Page, Point, Preview, Size } from '@/scanner/model'
import { useObjectUrl } from '@/scanner/session'

import type { View } from '@/scanner/workspace-location'
const modes = [
  { value: 'scan', label: 'Scan', icon: Square },
  { value: 'side', label: 'Side by side', icon: Columns },
  { value: 'wipe', label: 'Slider', icon: ArrowLeftRight },
] as const

function formatSize(width: number, height: number) {
  return `${width.toLocaleString()} × ${height.toLocaleString()}`
}

function Illustration() {
  return <div className="scan-illustration" aria-hidden="true">
    <div className="illustration-target">
      <i /><i /><i /><i />
      <div className="paper-back" />
      <div className="paper-front">
        <FileText size={21} strokeWidth={1.6} />
        <span /><span /><span /><span />
      </div>
      <div className="illustration-scanline" />
    </div>
  </div>
}

function EmptyWorkspace({ add, sample }: { add: () => void; sample: () => void }) {
  return (
    <Empty className="workspace-empty">
      <EmptyMedia><Illustration /></EmptyMedia>
      <EmptyHeader>
        <EmptyTitle><h1>Drop your document photos</h1></EmptyTitle>
        <EmptyDescription>Turn photos of paper into clean, ready-to-share scans.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="empty-buttons">
        <Button size="lg" onClick={add}><Upload data-icon="inline-start" /> Choose images</Button>
        <Button variant="ghost" size="sm" onClick={sample}><Image data-icon="inline-start" /> Try a sample</Button>
      </EmptyContent>
      <div className="format-note">JPEG <span>·</span> PNG <span>·</span> WebP <span>·</span> HEIC</div>
    </Empty>
  )
}

function ImportProgress({ total, remaining, compact = false }: { total: number; remaining: number; compact?: boolean }) {
  const processed = total - remaining
  const description = `${processed} of ${total} processed`
  return (
    <div className="import-progress" data-compact={compact}>
      <span className="import-progress-icon" aria-hidden="true">
        <LoaderCircle size={compact ? 19 : 30} className="motion-safe:animate-spin" />
      </span>
      <div className="import-progress-content">
        <div className="import-progress-label" role="status" aria-atomic="true">
          <strong>{total === 1 ? 'Importing image' : 'Importing images'}</strong>
          <span>{description}</span>
        </div>
        <progress aria-label="Image import progress" value={processed} max={total} />
      </div>
    </div>
  )
}

function measured(container: Size, size: Size, zoom: number, columns = 1): Size {
  const availableWidth = Math.max(85, (container.width - 48 - (columns - 1) * 18) / columns)
  const availableHeight = Math.max(85, container.height - 55)
  const scale = Math.min(availableWidth / size.width, availableHeight / size.height) * zoom
  return { width: size.width * scale, height: size.height * scale }
}

function CropSurface({ url, page, container, zoom, corners, update }: {
  url: string; page: Page; container: Size; zoom: number; corners: Corners; update: (corners: Corners) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  function change(index: number, point: Point) {
    const updated = corners.map((previous, i) => i === index
      ? { x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) } : previous) as Corners
    if (isConvex(updated)) update(updated)
  }
  function drag(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId) || !box.current) return
    const bounds = box.current.getBoundingClientRect()
    change(index, { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height })
  }

  return (
    <div ref={box} className="crop-surface" style={measured(container, page, zoom)}>
      <img src={url} alt="Source photo for cropping" draggable={false} />
      <svg className="crop-mask" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0 0H100V100H0Z M${corners.map(p => `${p.x * 100} ${p.y * 100}`).join('L')}Z`} fillRule="evenodd" />
        <polygon points={corners.map(p => `${p.x * 100},${p.y * 100}`).join(' ')} vectorEffect="non-scaling-stroke" />
      </svg>
      {corners.map((point, index) => <button type="button" key={index} className="crop-point"
        aria-label={`Crop corner ${index + 1}. Use arrow keys to move.`}
        style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => drag(event, index)}
        onPointerUp={(event) => drag(event, index)}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 0.02 : 0.003
          const offsets: Record<string, Point> = {
            ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step },
            ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
          }
          const offset = offsets[event.key]
          if (offset) {
            event.preventDefault()
            change(index, { x: point.x + offset.x, y: point.y + offset.y })
          }
        }} />)}
    </div>
  )
}

function Documents({ page, preview, view, zoom, container, corners, updateCorners }: {
  page: Page; preview?: Preview; view: View; zoom: number; container: Size; corners?: Corners; updateCorners: (corners: Corners) => void
}) {
  const original = useObjectUrl(page.photo)
  const scan = useObjectUrl(preview?.scan)
  const before = useObjectUrl(preview?.before)
  const [split, setSplit] = useState(50)
  if (corners && original) return <CropSurface url={original} page={page} container={container} zoom={zoom} corners={corners} update={updateCorners} />
  if (!preview || !scan) return <img className="scan-image" src={original || undefined} alt="Source photo" style={measured(container, page, zoom)} />
  if (view === 'side') return (
    <div className="compare-pair">
      <figure><figcaption>Original photo</figcaption><img className="scan-image" src={original} alt="Original photo" style={measured(container, page, zoom, 2)} /></figure>
      <figure><figcaption>Processed scan</figcaption><img className="scan-image" src={scan} alt="Processed scan" style={measured(container, preview, zoom, 2)} /></figure>
    </div>
  )
  if (view === 'wipe') return (
    <div className="wipe" style={{ ...measured(container, preview, zoom), '--split': `${split}%` } as CSSProperties}>
      <img src={scan} alt="Processed scan" />
      <img className="wipe-original" src={before} alt="Original tones after perspective correction" />
      <span className="wipe-label before-label">Before</span><span className="wipe-label after-label">After</span>
      <div className="wipe-divider" aria-hidden="true"><span><ArrowLeftRight size={16} /></span></div>
      <input type="range" aria-label="Before and after comparison" min={0} max={100} value={split}
        onChange={event => setSplit(Number(event.target.value))} />
    </div>
  )
  return <img className="scan-image" src={scan} alt="Processed scan" style={measured(container, preview, zoom)} />
}

type Props = {
  page?: Page; preview?: Preview; updating: boolean; error?: string; remaining: number; importTotal: number; dragging: boolean; retryPreview: () => void
  view: View; setView: (view: View) => void; add: () => void; sample: () => void
  corners?: Corners; updateCorners: (corners: Corners) => void; resetCorners: () => void
  applyCrop: () => void; cancelCrop: () => void
}

export function Workspace(props: Props) {
  const { page, preview, updating, error, remaining, importTotal, dragging, view, setView, corners, updateCorners } = props
  const stage = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<Size>({ width: 550, height: 500 })
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])
  const scale = page ? zoom : 1
  const effectiveZoom = (value: number) => Math.min(3, Math.max(0.5, Math.round(value * 100) / 100))

  return (
    <section className="workspace" aria-label="Document preview">
      <header className="workspace-heading">
        <div className="workspace-title"><ScanLine size={17} /><h2>{corners ? 'Adjust crop' : 'Preview'}</h2></div>
        {!corners && <ToggleGroup className="preview-modes" aria-label="Preview mode" spacing={1} size="sm" value={[view]}
          onValueChange={values => { if (values[0]) setView(values[0] as View) }}>
          {modes.map(({ value, label, icon: Icon }) => <ToggleGroupItem key={value} value={value}
            disabled={!page && value !== 'scan'} aria-label={label}><Icon data-icon="inline-start" /><span>{label}</span></ToggleGroupItem>)}
        </ToggleGroup>}
        {corners && <div className="crop-actions">
          <Button variant="ghost" size="sm" onClick={props.resetCorners}>Auto corners</Button>
          <Button variant="ghost" size="icon-sm" aria-label="Cancel crop" title="Cancel crop" onClick={props.cancelCrop}><X /></Button>
          <Button size="sm" onClick={props.applyCrop}><Check data-icon="inline-start" /> Apply crop</Button>
        </div>}
      </header>
      {page && remaining > 0 && <ImportProgress compact total={importTotal} remaining={remaining} />}
      <div className="preview-stage" ref={stage} data-dragging={dragging}>
        {page ? <div className="document-flow">
          <Documents key={page.id} page={page} preview={preview} view={view} zoom={scale} container={box}
            corners={corners} updateCorners={updateCorners} />
        </div> : remaining > 0 ? <div className="import-progress-center"><ImportProgress total={importTotal} remaining={remaining} /></div>
          : <EmptyWorkspace add={props.add} sample={props.sample} />}
        {dragging && <div className="drop-overlay"><Upload size={27} /><strong>Drop to import images</strong></div>}
        {!corners && error && <div className="preview-error">
          <span role="alert">{error}</span>
          <Button variant="outline" size="xs" onClick={props.retryPreview}>Retry preview</Button>
        </div>}
      </div>
      <footer className="workspace-footer">
        <div className="workspace-message" role="status">
          {corners ? 'Drag the corners to the edges of the paper.'
              : page ? <>{updating ? <LoaderCircle className="animate-spin" size={14} /> : <span className="status-dot" />}<span>{error ? 'Preview unavailable' : updating ? (preview ? 'Updating preview…' : 'Preparing preview…') : page.found ? 'Page ready' : 'Adjust corners if needed'}</span><span className="image-dimensions">{formatSize(page.width, page.height)} px</span></>
                : remaining === 0 && <><span className="status-dot idle" /> No document selected</>}
        </div>
        <div className="zoom-controls" aria-label="Zoom controls">
          <Button variant="ghost" size="icon-xs" aria-label="Zoom out" title="Zoom out" disabled={!page || scale <= 0.5}
            onClick={() => setZoom(effectiveZoom(scale - 0.25))}><Minus /></Button>
          <span aria-live="polite">{Math.round(scale * 100)}%</span>
          <Button variant="ghost" size="icon-xs" aria-label="Zoom in" title="Zoom in" disabled={!page || scale >= 3}
            onClick={() => setZoom(effectiveZoom(scale + 0.25))}><Plus /></Button>
          <Button variant="ghost" size="icon-xs" aria-label="Fit to view" title="Fit to view" disabled={!page}
            onClick={() => setZoom(1)}><Maximize /></Button>
        </div>
      </footer>
    </section>
  )
}
