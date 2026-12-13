function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

async function pngDensity(blob: Blob, dpi: number) {
  // PNG encoders place IHDR first. Replace any existing pHYs before IDAT.
  const chunk = new Uint8Array(21)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, 9)
  chunk.set([112, 72, 89, 115], 4)
  const pixelsPerMeter = Math.round(dpi / 0.0254)
  view.setUint32(8, pixelsPerMeter)
  view.setUint32(12, pixelsPerMeter)
  chunk[16] = 1
  view.setUint32(17, crc32(chunk.subarray(4, 17)))
  const parts: BlobPart[] = [blob.slice(0, 33), chunk]
  let start = 33
  for (let offset = start; offset + 8 <= blob.size;) {
    const header = new DataView(await blob.slice(offset, offset + 8).arrayBuffer())
    const type = header.getUint32(4)
    if (type === 0x49444154) break
    const next = offset + header.getUint32(0) + 12
    if (type === 0x70485973) {
      parts.push(blob.slice(start, offset))
      start = next
      break
    }
    offset = next
  }
  return new Blob([...parts, blob.slice(start)], { type: 'image/png' })
}

export async function withDensity(blob: Blob, dpi: number) {
  if (blob.type === 'image/png') return pngDensity(blob, dpi)
  const header = new Uint8Array(await blob.slice(0, 20).arrayBuffer())
  const jfif = header[2] === 0xff && header[3] === 0xe0 && String.fromCharCode(...header.slice(6, 11)) === 'JFIF\0'
  const segment = new Uint8Array([0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0])
  if (jfif && header[4] === 0 && header[5] === 16) {
    return new Blob([blob.slice(0, 2), segment, blob.slice(20)], { type: 'image/jpeg' })
  }
  return new Blob([blob.slice(0, 2), segment, blob.slice(2)], { type: 'image/jpeg' })
}
