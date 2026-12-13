import { isConvex, presets } from './model'
import type { Corners, Settings } from './model'

export const idPattern = /^[a-f\d-]{36}$/i
// Control characters are invalid in project filenames.
// oxlint-disable-next-line eslint/no-control-regex
export const invalidFileCharacters = /[<>:"/\\|?*\u0000-\u001f]/

export type ProjectPage = {
  id: string
  name: string
  type: string
  original: string
  scan: string
  settings: Settings
}

export type Manifest = {
  version: 1
  id: string
  revision: string
  pages: ProjectPage[]
}

export type ListedProject = {
  id: string
  name: string
  path?: string
  pages: number
  modifiedAt: number
}

export type Project = { name: string; path?: string; manifest: Manifest }

export function validateProjectName(name: string) {
  const clean = name.trim()
  if (!clean || clean.startsWith('.') || clean.length > 100 || !validFileName(clean) || clean.endsWith('.')
    || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(clean)) {
    throw new Error('Enter a valid folder name of up to 100 characters.')
  }
  return clean
}

export function validFileName(name: unknown): name is string {
  return typeof name === 'string' && !!name && name !== '.' && name !== '..' && !invalidFileCharacters.test(name)
}

function isCorners(value: unknown): value is Corners {
  return Array.isArray(value) && value.length === 4 && value.every(point =>
    point && typeof point.x === 'number' && typeof point.y === 'number'
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1) && isConvex(value as Corners)
}

function isSettings(value: unknown): value is Settings {
  if (!value || typeof value !== 'object') return false
  const settings = value as Settings
  return [0, 90, 180, 270].includes(settings.rotation)
    && presets.some(preset => preset.id === settings.preset)
    && ['brightness', 'contrast', 'sharpness', 'shadows', 'threshold'].every(key => {
      const amount = settings[key as keyof Settings]
      return typeof amount === 'number' && Number.isFinite(amount) && Math.abs(amount) <= 100
    })
    && isCorners(settings.corners)
}

export function parseManifest(parsed: unknown): Manifest {
  if (!parsed || typeof parsed !== 'object') throw new Error('The project file is invalid.')
  const manifest = parsed as Manifest
  if (manifest.version !== 1 || typeof manifest.id !== 'string' || !idPattern.test(manifest.id)
    || typeof manifest.revision !== 'string' || !idPattern.test(manifest.revision) || !Array.isArray(manifest.pages)
    || manifest.pages.some(page => !page || typeof page.id !== 'string' || !idPattern.test(page.id)
      || typeof page.name !== 'string' || !page.name || typeof page.type !== 'string'
      || !validFileName(page.original) || !validFileName(page.scan) || !isSettings(page.settings))
    || new Set(manifest.pages.map(page => page.id)).size !== manifest.pages.length
    || new Set(manifest.pages.map(page => page.original)).size !== manifest.pages.length
    || new Set(manifest.pages.map(page => page.scan)).size !== manifest.pages.length) {
    throw new Error('The project file is invalid or uses an unsupported version.')
  }
  return manifest
}
