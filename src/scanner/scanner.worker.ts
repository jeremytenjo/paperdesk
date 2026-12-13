import openCvUrl from '@techstark/opencv-js/dist/opencv.js?url&no-inline'
import { withDensity } from './density'
import { enhance } from './enhance'
import { canvas, detect, fit, photograph, rectify, scanSize } from './geometry'
import type { CV } from './geometry'
import { paperSizes } from './model'
import type { ExportOptions, Operations, Page, Request, Response, Size } from './model'

const thread = self as DedicatedWorkerGlobalScope
let cvPromise: Promise<CV> | undefined
let decoded: { id: string; bitmap: ImageBitmap } | undefined
let previewBase: { id: string; key: string; surface: OffscreenCanvas; before: Blob } | undefined

async function loadCV() {
  if (!cvPromise) {
    cvPromise = (async () => {
      await import(/* @vite-ignore */ new URL(openCvUrl, self.location.href).href)
      return await (globalThis as typeof globalThis & { cv: Promise<CV> }).cv
    })().catch((error) => {
      cvPromise = undefined
      throw new Error('OpenCV could not start. Reload the app and try again.', { cause: error })
    })
  }
  return cvPromise
}

async function decode(id: string, file: File) {
  if (decoded?.id === id) return decoded.bitmap
  decoded?.bitmap.close()
  decoded = undefined
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const { heicTo, isHeic } = await import('heic-to/next')
    if (!/\.hei[cf]$/i.test(file.name) && !/^image\/hei[cf]/i.test(file.type) && !await isHeic(file)) {
      throw new Error('Could not read this image. Choose a valid JPEG, PNG, WebP, or HEIC file.')
    }
    try {
      bitmap = await heicTo({ blob: file, type: 'bitmap' })
    } catch {
      throw new Error('Could not decode this HEIC image.')
    }
  }
  decoded = { id, bitmap }
  return bitmap
}

async function makePreview(cv: CV, page: Operations['preview']['input']['page'], limit: number) {
  const bitmap = await decode(page.id, page.file)
  const { settings } = page
  const size = fit(scanSize(bitmap, settings), limit)
  const key = JSON.stringify([page.id, settings.rotation, settings.corners, limit])
  if (previewBase?.key !== key) {
    if (previewBase) previewBase.surface.width = 1
    const { surface } = rectify(cv, bitmap, settings, size, photoLimit(bitmap, scanSize(bitmap, settings), size))
    previewBase = { id: page.id, key, surface, before: await surface.convertToBlob({ type: 'image/jpeg', quality: 0.91 }) }
  }
  const scan = enhance(cv, previewBase.surface, settings)
  try {
    return { ...size, before: previewBase.before, scan: await scan.convertToBlob({ type: 'image/jpeg', quality: 0.93 }) }
  } finally {
    scan.width = 1
  }
}

function photoLimit(photo: Size, native: Size, output: Size) {
  const scale = Math.min(1, Math.max(output.width / native.width, output.height / native.height) * 1.3)
  return Math.ceil(Math.max(photo.width, photo.height) * scale)
}

async function makeExport(cv: CV, page: Page, options: ExportOptions) {
  const bitmap = await decode(page.id, page.file)
  const native = scanSize(bitmap, page.settings)
  const format = paperSizes[options.paper]
  const landscape = native.width > native.height
  const pageWidth = format ? format[landscape ? 1 : 0] : native.width / options.dpi
  const pageHeight = format ? format[landscape ? 0 : 1] : native.height / options.dpi
  const target = { width: Math.round(pageWidth * options.dpi), height: Math.round(pageHeight * options.dpi) }
  const scale = Math.min(target.width / native.width, target.height / native.height)
  const size = { width: Math.max(1, Math.round(native.width * scale)), height: Math.max(1, Math.round(native.height * scale)) }
  const original = rectify(cv, bitmap, page.settings, size, photoLimit(bitmap, native, size)).surface
  let output: OffscreenCanvas | undefined
  let padded: OffscreenCanvas | undefined
  try {
    output = enhance(cv, original, page.settings)
    const type = options.format === 'png' ? 'image/png' : 'image/jpeg'
    let image = output
    if (options.format !== 'pdf' && (size.width !== target.width || size.height !== target.height)) {
      const { surface, context } = canvas(target.width, target.height)
      padded = surface
      context.fillStyle = 'white'
      context.fillRect(0, 0, target.width, target.height)
      context.drawImage(output, Math.floor((target.width - size.width) / 2), Math.floor((target.height - size.height) / 2))
      image = surface
    }
    const blob = await image.convertToBlob({ type, quality: options.quality / 100 })
    return { ...size, pageWidth, pageHeight, blob: options.format === 'pdf' ? blob : await withDensity(blob, options.dpi) }
  } finally {
    original.width = 1
    if (output) output.width = 1
    if (padded) padded.width = 1
  }
}

async function run(job: Request): Promise<Response> {
  const { key, type, input } = job
  if (type === 'forget') {
    if (decoded?.id === input.id) {
      decoded.bitmap.close()
      decoded = undefined
    }
    if (previewBase?.id === input.id) {
      previewBase.surface.width = 1
      previewBase = undefined
    }
    return { key, result: undefined }
  }
  const cv = await loadCV()
  if (type === 'import') {
    const bitmap = await decode(input.id, input.file)
    const small = photograph(bitmap, 850)
    const detection = detect(cv, small.context.getImageData(0, 0, small.width, small.height))
    const thumb = photograph(bitmap, 250).surface
    const thumbnail = await thumb.convertToBlob({ type: 'image/jpeg', quality: 0.78 })
    thumb.width = 1
    small.surface.width = 1
    const { surface } = photograph(bitmap, 1900)
    const photo = await surface.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    surface.width = 1
    return { key, result: { width: bitmap.width, height: bitmap.height, photo, thumbnail, ...detection } }
  }
  if (type === 'preview') return { key, result: await makePreview(cv, input.page, input.limit) }
  return { key, result: await makeExport(cv, input.page, input.options) }
}

let queue = Promise.resolve()
thread.onmessage = ({ data }: MessageEvent<Request>) => {
  queue = queue.then(async () => {
    try {
      thread.postMessage(await run(data))
    } catch (error) {
      thread.postMessage({ key: data.key, error: error instanceof Error ? error.message : 'Image processing failed.' } satisfies Response)
    }
  })
}
