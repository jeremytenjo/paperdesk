export type Point = { x: number; y: number }
export type Corners = [Point, Point, Point, Point]
export type Size = { width: number; height: number }

export const fullFrame: Corners = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
]

export const presets = [
  { id: 'original', label: 'Original', description: 'Original tone and color' },
  { id: 'color', label: 'Enhanced color', description: 'Clearer color and detail' },
  { id: 'gray', label: 'Grayscale', description: 'Soft, neutral tones' },
  { id: 'mono', label: 'Black and white', description: 'High-contrast text' },
  { id: 'paper', label: 'Clean white paper', description: 'Bright paper, crisp details' },
] as const
export type Preset = typeof presets[number]['id']

const adjustmentDefaults = { brightness: 0, contrast: 0, sharpness: 0, shadows: 0, threshold: 0 }
export type Adjustment = keyof typeof adjustmentDefaults
export type Settings = typeof adjustmentDefaults & { preset: Preset; rotation: number; corners: Corners }

export function defaultSettings(corners = fullFrame): Settings {
  return { ...adjustmentDefaults, preset: 'paper', rotation: 0, corners }
}

export type Page = Size & {
  id: string
  projectPageId?: string
  file: File
  photo: Blob
  thumbnail: Blob
  detected: Corners
  found: boolean
  settings: Settings
}

export const paperSizes = {
  original: null,
  letter: [8.5, 11],
  a4: [210 / 25.4, 297 / 25.4],
  legal: [8.5, 14],
} as const

export type ExportOptions = {
  format: 'pdf' | 'png' | 'jpeg'
  paper: keyof typeof paperSizes
  dpi: 150 | 300
  quality: number
  scope: 'all' | 'current'
}

export type Preview = Size & { scan: Blob; before: Blob }
export type Imported = Size & { photo: Blob; thumbnail: Blob; detected: Corners; found: boolean }
export type Exported = Size & { blob: Blob; pageWidth: number; pageHeight: number }

export interface Operations {
  import: { input: { id: string; file: File }; result: Imported }
  preview: { input: { page: Pick<Page, 'id' | 'file' | 'settings'>; limit: number }; result: Preview }
  export: { input: { page: Page; options: ExportOptions }; result: Exported }
  forget: { input: { id: string }; result: undefined }
}

export type Operation = keyof Operations
export type Request = { [K in Operation]: { key: number; type: K; input: Operations[K]['input'] } }[Operation]
export type Response = { key: number; result: Operations[Operation]['result'] } | { key: number; error: string }

export function isConvex(corners: Corners) {
  return corners.every((a, index) => {
    const b = corners[(index + 1) % 4]
    const c = corners[(index + 2) % 4]
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0.001
  })
}
