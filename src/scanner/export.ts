import { request } from './client'
import type { ExportOptions, Page } from './model'

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export async function exportPages(pages: Page[], options: ExportOptions, onProgress: (current: number) => void,
  save: (blob: Blob, name: string) => unknown = download, pdfFilename?: string) {
  const baseName = pages[0].file.name.replace(/\.[^.]+$/, '')
  if (options.format !== 'pdf') {
    for (const [index, page] of pages.entries()) {
      onProgress(index + 1)
      const { blob } = await request('export', { page, options })
      const name = page.file.name.replace(/\.[^.]+$/, '')
      const extension = options.format === 'jpeg' ? 'jpg' : 'png'
      const suffix = pages.length > 1 ? `-${index + 1}` : ''
      await save(blob, `${name}-scan${suffix}.${extension}`)
    }
    return
  }

  const { jsPDF } = await import('jspdf')
  let pdf: InstanceType<typeof jsPDF> | undefined
  for (const [index, page] of pages.entries()) {
    onProgress(index + 1)
    const { blob, width, height, pageWidth, pageHeight } = await request('export', { page, options })
    const format = [pageWidth * 72, pageHeight * 72]
    const orientation = pageWidth > pageHeight ? 'landscape' : 'portrait'
    if (!pdf) pdf = new jsPDF({ unit: 'pt', format, orientation, compress: true })
    else pdf.addPage(format, orientation)
    const scale = Math.min(format[0] / width, format[1] / height)
    const drawnWidth = width * scale
    const drawnHeight = height * scale
    pdf.addImage(new Uint8Array(await blob.arrayBuffer()), 'JPEG',
      (format[0] - drawnWidth) / 2, (format[1] - drawnHeight) / 2, drawnWidth, drawnHeight, `page-${index}`)
  }
  if (pdf) {
    const defaultName = pages.length > 1 ? `${baseName}-and-${pages.length - 1}-more.pdf` : `${baseName}-scan.pdf`
    await save(pdf.output('blob'), pdfFilename || defaultName)
  }
}
