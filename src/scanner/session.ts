import { useEffect, useRef, useState } from 'react'
import { useSWRConfig } from 'swr'
import { request } from './client'
import { isPagePreview } from './preview'
import { defaultSettings } from './model'
import type { Page, Settings } from './model'

export function useObjectUrl(blob?: Blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const next = URL.createObjectURL(blob)
    // The URL is an external browser resource tied to this effect.
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return blob ? url : ''
}

export function pageLinkId(page: Page) {
  return page.projectPageId ?? page.id
}

export type Notice = string | {
  message: string
  action?: { label: string; onClick: () => void }
}

export function useScanner() {
  const { mutate } = useSWRConfig()
  const [pages, setPages] = useState<Page[]>([])
  const [{ total, remaining }, setImportProgress] = useState({ total: 0, remaining: 0 })
  const [notice, setNotice] = useState<Notice>('')
  const imports = useRef(Promise.resolve())

  function importFiles(files: File[]) {
    if (!files.length) return
    const importsToAdd = files.map(file => ({ id: crypto.randomUUID(), file }))
    setImportProgress(progress => ({
      total: (progress.remaining ? progress.total : 0) + files.length,
      remaining: progress.remaining + files.length,
    }))
    imports.current = imports.current.then(async () => {
      const failures: string[] = []
      for (const { id, file } of importsToAdd) {
        try {
          const result = await request('import', { id, file })
          const page = { id, file, ...result, settings: defaultSettings(result.detected) }
          setPages(previous => [...previous, page])
        } catch (error) {
          failures.push(`${file.name} — ${error instanceof Error ? error.message : 'Import failed.'}`)
        } finally {
          setImportProgress(progress => ({ ...progress, remaining: progress.remaining - 1 }))
        }
      }
      if (failures.length) setNotice(failures.join('\n'))
    })
  }

  function changeSettings(pageId: string, update: Partial<Settings>) {
    setPages(previous => previous.map(page => page.id === pageId
      ? { ...page, settings: { ...page.settings, ...update } } : page))
  }

  function remove(id: string) {
    setPages(previous => previous.filter(page => page.id !== id))
    forget(id)
  }

  function forget(id: string) {
    void mutate(key => isPagePreview(key, id), undefined, { revalidate: false })
    void request('forget', { id }).catch(() => undefined)
  }

  function replacePages(next: Page[]) {
    for (const page of pages) forget(page.id)
    setPages(next)
  }

  function move(id: string, target: number) {
    setPages(previous => {
      const at = previous.findIndex(page => page.id === id)
      if (at < 0 || at === target || target < 0 || target >= previous.length) return previous
      const reordered = [...previous]
      const [page] = reordered.splice(at, 1)
      reordered.splice(target, 0, page)
      return reordered
    })
  }

  return { pages, remaining, importTotal: total, notice, setNotice, importFiles, changeSettings, remove, move, replacePages }
}
