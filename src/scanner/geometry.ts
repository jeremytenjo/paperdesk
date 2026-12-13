import type * as OpenCV from '@techstark/opencv-js'
import { fullFrame, isConvex } from './model'
import type { Corners, Point, Settings, Size } from './model'

export type CV = typeof OpenCV

export function fit({ width, height }: Size, limit: number): Size {
  const scale = Math.min(1, limit / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export function canvas(width: number, height: number) {
  const surface = new OffscreenCanvas(width, height)
  const context = surface.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser could not create a canvas.')
  return { surface, context }
}

export function photograph(bitmap: ImageBitmap, limit: number) {
  const { width, height } = fit(bitmap, limit)
  const { surface, context } = canvas(width, height)
  context.fillStyle = 'white'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  return { surface, context, width, height }
}

function order(points: Point[]): Corners {
  const center = points.reduce((sum, p) => ({ x: sum.x + p.x / 4, y: sum.y + p.y / 4 }), { x: 0, y: 0 })
  const clockwise = points.sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x))
  const first = clockwise.reduce((best, p, i) => p.x + p.y < clockwise[best].x + clockwise[best].y ? i : best, 0)
  return [...clockwise.slice(first), ...clockwise.slice(0, first)] as Corners
}

function quadArea(corners: Corners) {
  let sum = 0
  for (let i = 0; i < 4; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % 4]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

function buildPaperMask(cv: CV, image: ImageData) {
  const { width, height, data } = image
  const pixelCount = width * height
  const luma = new Uint8Array(pixelCount)
  const chroma = new Uint8Array(pixelCount)
  const hist = new Uint32Array(256)

  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const l = Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722)
    luma[p] = l
    chroma[p] = Math.max(r, g, b) - Math.min(r, g, b)
    hist[l]++
  }

  // Adaptive brightness threshold around the 55th percentile, clamped to sensible paper luminance.
  let cumulative = 0
  let p55 = 155
  for (let v = 0; v < 256; v++) {
    cumulative += hist[v]
    if (cumulative / pixelCount < 0.55) p55 = v
  }
  const minLuma = Math.min(180, Math.max(125, p55 - 12))

  const binary = new Uint8Array(pixelCount)
  for (let p = 0; p < pixelCount; p++) {
    binary[p] = luma[p] >= minLuma && chroma[p] <= 52 ? 255 : 0
  }

  const mask = cv.matFromArray(height, width, cv.CV_8UC1, binary)
  const closeSize = Math.max(11, Math.round(Math.min(width, height) * 0.03) | 1)
  const openSize = Math.max(5, Math.round(Math.min(width, height) * 0.012) | 1)
  const closeKernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(closeSize, closeSize))
  const openKernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(openSize, openSize))
  try {
    cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, closeKernel)
    cv.morphologyEx(mask, mask, cv.MORPH_OPEN, openKernel)
  } finally {
    closeKernel.delete()
    openKernel.delete()
  }
  return mask
}

function extremalQuad(contour: InstanceType<CV['Mat']>, width: number, height: number): Corners | undefined {
  if (contour.rows < 4) return undefined
  let tl: Point | undefined
  let tr: Point | undefined
  let br: Point | undefined
  let bl: Point | undefined
  let minSum = Infinity
  let maxSum = -Infinity
  let minDiff = Infinity
  let maxDiff = -Infinity

  for (let i = 0; i < contour.rows; i++) {
    const x = contour.data32S[i * 2] / (width - 1)
    const y = contour.data32S[i * 2 + 1] / (height - 1)
    const sum = x + y
    const diff = x - y
    if (sum < minSum) { minSum = sum; tl = { x, y } }
    if (sum > maxSum) { maxSum = sum; br = { x, y } }
    if (diff > maxDiff) { maxDiff = diff; tr = { x, y } }
    if (diff < minDiff) { minDiff = diff; bl = { x, y } }
  }
  if (!tl || !tr || !br || !bl) return undefined
  const corners: Corners = [tl, tr, br, bl]
  return isConvex(corners) ? corners : undefined
}

export function detect(cv: CV, image: ImageData) {
  const { width, height } = image
  const source = cv.matFromImageData(image)
  const gray = new cv.Mat()
  const blurred = new cv.Mat()
  const mask = new cv.Mat()
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5))
  let detected = fullFrame
  let best = 0
  try {
    cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY)
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0)
    for (const method of ['edges', 'light', 'dark', 'paper'] as const) {
      let activeMask = mask
      let ownedPaperMask: InstanceType<CV['Mat']> | undefined
      if (method === 'edges') {
        cv.Canny(blurred, mask, 35, 105)
        cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel)
      } else if (method === 'paper') {
        ownedPaperMask = buildPaperMask(cv, image)
        activeMask = ownedPaperMask
      } else {
        const threshold = method === 'light' ? cv.THRESH_BINARY : cv.THRESH_BINARY_INV
        cv.threshold(blurred, mask, 0, 255, threshold | cv.THRESH_OTSU)
      }
      const contours = new cv.MatVector()
      const hierarchy = new cv.Mat()
      try {
        cv.findContours(activeMask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
        for (let i = 0; i < contours.size(); i++) {
          const contour = contours.get(i)
          const polygon = new cv.Mat()
          try {
            const area = cv.contourArea(contour) / (width * height)
            if (area < 0.16 || area > 0.985 || area <= best * 0.8) continue
            const perimeter = cv.arcLength(contour, true)
            let candidate: Corners | undefined
            for (const tolerance of [0.018, 0.028, 0.04, 0.06]) {
              cv.approxPolyDP(contour, polygon, perimeter * tolerance, true)
              if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) continue
              const points = Array.from({ length: 4 }, (_, index) => ({
                x: polygon.data32S[index * 2] / (width - 1),
                y: polygon.data32S[index * 2 + 1] / (height - 1),
              }))
              const ordered = order(points)
              if (isConvex(ordered)) {
                candidate = ordered
                break
              }
            }
            // Fallback for slightly curved/wavy paper edges: fit extremal 4-corner quad from contour.
            if (!candidate && method === 'paper') {
              const hullQuad = extremalQuad(contour, width, height)
              if (hullQuad) {
                const qArea = quadArea(hullQuad)
                if (qArea > 0.16 && qArea < 0.97 && area / qArea > 0.82) {
                  candidate = hullQuad
                }
              }
            }
            if (!candidate) continue
            const boundary = candidate.filter(p => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < 0.012).length
            const maxBoundary = method === 'paper' ? 3 : 2
            const weight = method === 'edges' ? 1.07 : method === 'paper' ? 1.04 : 1
            const score = area * weight * (1 - boundary * 0.07)
            if (score > best && boundary <= maxBoundary) {
              best = score
              detected = candidate
            }
          } finally {
            contour.delete()
            polygon.delete()
          }
        }
      } finally {
        contours.delete()
        hierarchy.delete()
        ownedPaperMask?.delete()
      }
    }
  } finally {
    for (const mat of [source, gray, blurred, mask, kernel]) mat.delete()
  }
  return { detected, found: best > 0 }
}

export function scanSize(source: Size, { corners, rotation }: Settings): Size {
  const distance = (a: Point, b: Point) => Math.hypot((a.x - b.x) * source.width, (a.y - b.y) * source.height)
  const [a, b, c, d] = corners
  const width = Math.max(2, Math.round(Math.max(distance(a, b), distance(c, d))))
  const height = Math.max(2, Math.round(Math.max(distance(a, d), distance(b, c))))
  return rotation % 180 ? { width: height, height: width } : { width, height }
}

export function rectify(cv: CV, bitmap: ImageBitmap, settings: Settings, output: Size, sourceLimit: number) {
  const photo = photograph(bitmap, sourceLimit)
  const { width, height } = output
  const destination = canvas(width, height)
  const source = cv.matFromImageData(photo.context.getImageData(0, 0, photo.width, photo.height))
  const points = cv.matFromArray(4, 1, cv.CV_32FC2, settings.corners.flatMap(p => [p.x * (photo.width - 1), p.y * (photo.height - 1)]))
  const edges = [[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]]
  const targets = cv.matFromArray(4, 1, cv.CV_32FC2, edges.map((_, i) => edges[(i + settings.rotation / 90) % 4]).flat())
  const result = new cv.Mat()
  const transform = cv.getPerspectiveTransform(points, targets)
  try {
    cv.warpPerspective(source, result, transform, new cv.Size(width, height), cv.INTER_CUBIC, cv.BORDER_REPLICATE)
    const pixels = destination.context.createImageData(width, height)
    pixels.data.set(result.data)
    destination.context.putImageData(pixels, 0, 0)
    return destination
  } finally {
    for (const mat of [source, points, targets, transform, result]) mat.delete()
    photo.surface.width = 1
  }
}
