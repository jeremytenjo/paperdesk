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
    for (const method of ['edges', 'light', 'dark']) {
      if (method === 'edges') {
        cv.Canny(blurred, mask, 35, 105)
        cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel)
      } else {
        const threshold = method === 'light' ? cv.THRESH_BINARY : cv.THRESH_BINARY_INV
        cv.threshold(blurred, mask, 0, 255, threshold | cv.THRESH_OTSU)
      }
      const contours = new cv.MatVector()
      const hierarchy = new cv.Mat()
      try {
        cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
        for (let i = 0; i < contours.size(); i++) {
          const contour = contours.get(i)
          const polygon = new cv.Mat()
          try {
            const area = cv.contourArea(contour) / (width * height)
            if (area < 0.16 || area > 0.985 || area <= best * 0.87) continue
            const perimeter = cv.arcLength(contour, true)
            for (const tolerance of [0.018, 0.028, 0.04]) {
              cv.approxPolyDP(contour, polygon, perimeter * tolerance, true)
              if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) continue
              const points = Array.from({ length: 4 }, (_, index) => ({
                x: polygon.data32S[index * 2] / (width - 1),
                y: polygon.data32S[index * 2 + 1] / (height - 1),
              }))
              const boundary = points.filter(p => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < 0.012).length
              const score = area * (method === 'edges' ? 1.07 : 1) * (1 - boundary * 0.09)
              const corners = order(points)
              if (score > best && boundary < 3 && isConvex(corners)) {
                best = score
                detected = corners
              }
              break
            }
          } finally {
            contour.delete()
            polygon.delete()
          }
        }
      } finally {
        contours.delete()
        hierarchy.delete()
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
    cv.warpPerspective(source, result, transform, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_REPLICATE)
    const pixels = destination.context.createImageData(width, height)
    pixels.data.set(result.data)
    destination.context.putImageData(pixels, 0, 0)
    return destination
  } finally {
    for (const mat of [source, points, targets, transform, result]) mat.delete()
    photo.surface.width = 1
  }
}
