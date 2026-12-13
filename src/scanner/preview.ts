import { useEffect, useState } from 'react'
import { unstable_serialize } from 'swr'
import type { Cache } from 'swr'
import useSWRImmutable from 'swr/immutable'
import { request } from './client'
import type { Page, Preview } from './model'

const previewNamespace = 'scan-preview'
const maxCachedPreviews = 32

export function createPreviewCache(): Cache {
  const entries = new Map<string, NonNullable<ReturnType<Cache['get']>>>()
  return {
    get: key => entries.get(key),
    set(key, value) {
      entries.delete(key)
      entries.set(key, value)
      if (entries.size > maxCachedPreviews) {
        const oldest = entries.keys().next()
        if (!oldest.done) entries.delete(oldest.value)
      }
    },
    delete: key => entries.delete(key),
    keys: () => entries.keys(),
  }
}

export function isPagePreview(key: unknown, id: string) {
  return Array.isArray(key) && key[0] === previewNamespace && key[1] === id
}

function previewKey(id: string, limit: number, settings: Page['settings']) {
  return [previewNamespace, id, limit, settings] as const
}

type PreviewKey = ReturnType<typeof previewKey>

export function usePreview(page: Page | undefined, limit: number) {
  const id = page?.id
  const settings = page?.settings
  const [settled, setSettled] = useState({ id, settings })

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled({ id, settings }), 75)
    return () => window.clearTimeout(timer)
  }, [id, settings])

  // Delay rapid edits on the same page. Page switches can read the cache immediately.
  const requested = id === settled.id ? settled.settings : settings
  const key = id && requested ? previewKey(id, limit, requested) : null
  const desiredKey = id && settings ? previewKey(id, limit, settings) : null
  const waitingForEdits = unstable_serialize(key) !== unstable_serialize(desiredKey)
  const { data, error, isValidating, mutate } = useSWRImmutable(
    key,
    async ([, pageId, resolution, scanSettings]: PreviewKey): Promise<{ id: string; preview: Preview }> => {
      if (!page || page.id !== pageId) throw new Error('The source page is unavailable.')
      const preview = await request('preview', { page: { id: pageId, file: page.file, settings: scanSettings }, limit: resolution })
      return { id: pageId, preview }
    },
    { keepPreviousData: true, shouldRetryOnError: false },
  )

  const preview = data?.id === id ? data?.preview : undefined
  const failure = waitingForEdits ? undefined : error
  return {
    preview,
    error: failure instanceof Error ? failure.message : failure ? 'Preview failed.' : undefined,
    updating: !!page && !failure && (waitingForEdits || isValidating || !preview),
    retry: () => { void mutate() },
  }
}
