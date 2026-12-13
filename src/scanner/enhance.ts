import type { CV } from './geometry'
import { canvas, fit } from './geometry'
import type { Settings } from './model'

const profiles = {
  original: { shadows: 0, contrast: 1, lift: 0, sharpness: 0 },
  color: { shadows: 0.48, contrast: 1.14, lift: 3, sharpness: 0.24 },
  gray: { shadows: 0.42, contrast: 1.12, lift: 3, sharpness: 0.22 },
  mono: { shadows: 0.85, contrast: 1.16, lift: 2, sharpness: 0.15 },
  paper: { shadows: 0.93, contrast: 1.12, lift: 5, sharpness: 0.2 },
}

const clamp = (value: number) => Math.min(255, Math.max(0, value))

export function enhance(cv: CV, source: OffscreenCanvas, settings: Settings) {
  const { width, height } = source
  const profile = profiles[settings.preset]
  const mono = settings.preset === 'mono'
  const grayscale = mono || settings.preset === 'gray'
  const strength = Math.min(1, Math.max(0, profile.shadows + settings.shadows / 100))
  const sharpness = Math.max(0, profile.sharpness + settings.sharpness / 85)
  const contrast = profile.contrast * 2 ** (settings.contrast / 100)
  const lift = profile.lift + settings.brightness * 1.15
  const threshold = clamp(172 + settings.threshold * 0.8)
  const pivot = settings.preset === 'paper' ? 192 : 128
  const { surface, context } = canvas(width, height)
  context.drawImage(source, 0, 0)
  if (settings.preset === 'original' && !strength && !sharpness && contrast === 1 && !lift) return surface

  const image = context.getImageData(0, 0, width, height)
  let lighting: Uint8ClampedArray | undefined
  if (strength) {
    const small = fit(source, 240)
    const reduced = canvas(small.width, small.height)
    reduced.context.drawImage(source, 0, 0, small.width, small.height)
    const rgba = cv.matFromImageData(reduced.context.getImageData(0, 0, small.width, small.height))
    const gray = new cv.Mat()
    const radius = Math.max(5, Math.round(Math.min(small.width, small.height) * 0.075) | 1)
    const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(radius, radius))
    try {
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
      cv.morphologyEx(gray, gray, cv.MORPH_CLOSE, kernel)
      cv.GaussianBlur(gray, gray, new cv.Size(0, 0), 3)
      const pixels = reduced.context.createImageData(small.width, small.height)
      for (let i = 0; i < gray.data.length; i++) {
        pixels.data.fill(gray.data[i], i * 4, i * 4 + 3)
        pixels.data[i * 4 + 3] = 255
      }
      reduced.context.putImageData(pixels, 0, 0)
      lighting = pixels.data
    } finally {
      for (const mat of [rgba, gray, kernel]) mat.delete()
    }
  }

  const data = image.data
  const small = fit(source, 240)
  const lum = new Uint8ClampedArray(width * height)
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lum[p] = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
  }
  for (let y = 0; y < height; y++) {
    const lightY = y * (small.height - 1) / Math.max(1, height - 1)
    const top = Math.floor(lightY)
    const bottom = Math.min(small.height - 1, top + 1)
    const fy = lightY - top
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const i = p * 4
      const luma = lum[p]
      const average = x > 0 && x < width - 1 && y > 0 && y < height - 1
        ? (lum[p - 1] + lum[p + 1] + lum[p - width] + lum[p + width]) / 4
        : luma
      const detail = luma - average
      // Suppress small fluctuations before sharpening stronger strokes and edges.
      const denoise = settings.preset !== 'original' && Math.abs(detail) < 6 ? detail * -0.5 : 0
      const sharpen = Math.sign(detail) * Math.max(0, Math.abs(detail) - 3) * sharpness
      let gain = 1
      let paperLift = 0
      let tint = 1
      if (lighting) {
        const lightX = x * (small.width - 1) / Math.max(1, width - 1)
        const left = Math.floor(lightX)
        const right = Math.min(small.width - 1, left + 1)
        const fx = lightX - left
        const above = lighting[(top * small.width + left) * 4] * (1 - fx) + lighting[(top * small.width + right) * 4] * fx
        const below = lighting[(bottom * small.width + left) * 4] * (1 - fx) + lighting[(bottom * small.width + right) * 4] * fx
        const background = Math.max(100, above * (1 - fy) + below * fy)
        gain += (250 / background - 1) * strength
        if (settings.preset === 'paper') {
          const nearPaper = Math.min(1, Math.max(0, (luma / background - 0.84) / 0.16))
          const chroma = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
          const neutral = 1 - Math.min(1, chroma / 47)
          paperLift = 15 * nearPaper * neutral
          tint = 1 - 0.66 * nearPaper * neutral
        }
      }
      const toned = (luma * gain - pivot) * contrast + pivot + lift + denoise + sharpen + paperLift
      for (let channel = 0; channel < 3; channel++) {
        data[i + channel] = mono ? (toned >= threshold ? 255 : 0)
          : grayscale ? toned : toned + (data[i + channel] - luma) * gain * tint
      }
    }
  }
  context.putImageData(image, 0, 0)
  return surface
}
