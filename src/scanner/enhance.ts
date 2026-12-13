import type { CV } from './geometry'
import { canvas, fit } from './geometry'
import type { Settings } from './model'

const clamp = (value: number) => Math.min(255, Math.max(0, value))

/**
 * Single optimal document scan enhancement:
 * 1. Per-channel RGB illumination & white-balance map (morphological close + Gaussian blur)
 *    to remove uneven shadows and neutralize warm/cool lighting casts.
 * 2. Interior percentile-calibrated soft-knee tone curve for spotless white paper and rich,
 *    anti-aliased dark text without harsh clipping.
 * 3. Resolution-aware unsharp mask on luminance for crisp letterforms without paper grain.
 */
export function enhance(cv: CV, source: OffscreenCanvas, _settings?: Settings) {
  const { width, height } = source
  const { surface, context } = canvas(width, height)
  context.drawImage(source, 0, 0)

  const image = context.getImageData(0, 0, width, height)
  const data = image.data
  const pixelCount = width * height

  // 1. Estimate smooth per-channel RGB paper illumination at reduced resolution.
  const small = fit(source, 320)
  const reduced = canvas(small.width, small.height)
  reduced.context.drawImage(source, 0, 0, small.width, small.height)
  const smallRgba = cv.matFromImageData(reduced.context.getImageData(0, 0, small.width, small.height))
  const channels = new cv.MatVector()
  const radius = Math.max(7, Math.round(Math.min(small.width, small.height) * 0.06) | 1)
  const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(radius, radius))
  const bgChannels: Uint8Array[] = []
  try {
    cv.split(smallRgba, channels)
    for (let c = 0; c < 3; c++) {
      const ch = channels.get(c)
      try {
        cv.morphologyEx(ch, ch, cv.MORPH_CLOSE, kernel)
        cv.GaussianBlur(ch, ch, new cv.Size(0, 0), Math.max(3, radius * 0.45))
        bgChannels.push(new Uint8Array(ch.data))
      } finally {
        ch.delete()
      }
    }
  } finally {
    smallRgba.delete()
    channels.delete()
    kernel.delete()
  }

  const [bgR, bgG, bgB] = bgChannels

  // 2. Divide each pixel by its local RGB illumination to flatten shadows & white-balance paper.
  const normR = new Float32Array(pixelCount)
  const normG = new Float32Array(pixelCount)
  const normB = new Float32Array(pixelCount)
  const normLuma = new Uint8ClampedArray(pixelCount)
  const hist = new Uint32Array(256)

  const marginX = Math.floor(width * 0.04)
  const marginY = Math.floor(height * 0.04)
  const maxSmallX = Math.max(1, width - 1)
  const maxSmallY = Math.max(1, height - 1)

  for (let y = 0; y < height; y++) {
    const sy = (y * (small.height - 1)) / maxSmallY
    const top = Math.floor(sy)
    const bottom = Math.min(small.height - 1, top + 1)
    const fy = sy - top
    const topRow = top * small.width
    const bottomRow = bottom * small.width
    const inInteriorY = y >= marginY && y < height - marginY

    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const i = p * 4
      const sx = (x * (small.width - 1)) / maxSmallX
      const left = Math.floor(sx)
      const right = Math.min(small.width - 1, left + 1)
      const fx = sx - left

      const tl = topRow + left
      const tr = topRow + right
      const bl = bottomRow + left
      const br = bottomRow + right
      const wTL = (1 - fx) * (1 - fy)
      const wTR = fx * (1 - fy)
      const wBL = (1 - fx) * fy
      const wBR = fx * fy

      const lr = Math.max(48, bgR[tl] * wTL + bgR[tr] * wTR + bgR[bl] * wBL + bgR[br] * wBR)
      const lg = Math.max(48, bgG[tl] * wTL + bgG[tr] * wTR + bgG[bl] * wBL + bgG[br] * wBR)
      const lb = Math.max(48, bgB[tl] * wTL + bgB[tr] * wTR + bgB[bl] * wBL + bgB[br] * wBR)

      // Smoothly lift normalized pixels against local illumination.
      const nr = Math.min(255, (data[i] / lr) * 255)
      const ng = Math.min(255, (data[i + 1] / lg) * 255)
      const nb = Math.min(255, (data[i + 2] / lb) * 255)

      normR[p] = nr
      normG[p] = ng
      normB[p] = nb
      const l = Math.round(nr * 0.2126 + ng * 0.7152 + nb * 0.0722)
      normLuma[p] = l

      if (inInteriorY && x >= marginX && x < width - marginX) {
        hist[l]++
      }
    }
  }

  // 3. Calibrate black and white points from the interior luminance histogram.
  let interiorPixels = 0
  for (let v = 0; v < 256; v++) interiorPixels += hist[v]

  let cumulative = 0
  let p02 = 45
  let p80 = 236
  for (let v = 0; v < 256; v++) {
    cumulative += hist[v]
    const ratio = cumulative / Math.max(1, interiorPixels)
    if (ratio < 0.015) p02 = v
    if (ratio < 0.78) p80 = v
  }

  // Keep white point clean and black point dark without crushing anti-aliased ink edges.
  const whitePoint = Math.min(242, Math.max(216, p80 - 4))
  const blackPoint = Math.min(110, Math.max(20, p02 * 0.65))
  const range = Math.max(40, whitePoint - blackPoint)

  // 4. Resolution-aware unsharp mask on normalized luminance using OpenCV GaussianBlur.
  const lumaMat = cv.matFromArray(height, width, cv.CV_8UC1, normLuma)
  const blurredMat = new cv.Mat()
  let blurredLuma: Uint8Array
  try {
    const sigma = Math.max(0.9, Math.min(2.2, Math.max(width, height) / 1200))
    cv.GaussianBlur(lumaMat, blurredMat, new cv.Size(0, 0), sigma)
    blurredLuma = new Uint8Array(blurredMat.data)
  } finally {
    lumaMat.delete()
    blurredMat.delete()
  }

  // Precompute smooth tone LUT (gamma + gentle S-curve for crisp text and spotless paper).
  const lut = new Float32Array(256)
  for (let v = 0; v < 256; v++) {
    const t = Math.min(1, Math.max(0, (v - blackPoint) / range))
    // Gentle S-curve: deepens ink slightly, lifts near-paper cleanly to 255 without hard stair-stepping.
    const curved = t * t * (3 - 2 * t)
    const blended = t * 0.55 + curved * 0.45
    lut[v] = Math.pow(blended, 0.92) * 255
  }

  // 5. Apply tone curve, gentle unsharp mask, and paper-tint cleanup.
  const sharpenAmount = 0.5
  const sharpenThreshold = 4

  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4
    const l = normLuma[p]
    const diff = l - blurredLuma[p]
    const sharpL = Math.abs(diff) > sharpenThreshold
      ? clamp(l + Math.sign(diff) * (Math.abs(diff) - sharpenThreshold) * sharpenAmount)
      : l

    const baseL = lut[Math.round(sharpL)]

    // Preserve genuine color (stamps, highlights, logos) while keeping white paper neutral.
    const nr = normR[p]
    const ng = normG[p]
    const nb = normB[p]
    const chroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb)
    const nearWhite = Math.min(1, Math.max(0, (baseL - 210) / 45))
    const neutralPaper = (1 - Math.min(1, chroma / 38)) * nearWhite
    const chromaScale = (1 - neutralPaper) * (baseL < 250 ? 1.05 : 0)

    data[i] = clamp(baseL + (nr - l) * chromaScale)
    data[i + 1] = clamp(baseL + (ng - l) * chromaScale)
    data[i + 2] = clamp(baseL + (nb - l) * chromaScale)
    data[i + 3] = 255
  }

  context.putImageData(image, 0, 0)
  return surface
}
