import { request } from './client'
import { isConvex, presets } from './model'
import type { Corners, ExportOptions, Page, Settings } from './model'

const manifestName = 'paperdesk.json'
const scanOptions: ExportOptions = { format: 'png', paper: 'original', dpi: 300, quality: 100, scope: 'current' }
const idPattern = /^[a-f\d-]{36}$/i
// Control characters are invalid in project filenames.
// oxlint-disable-next-line eslint/no-control-regex
const invalidFileCharacters = /[<>:"/\\|?*\u0000-\u001f]/

type ProjectPage = {
  id: string
  name: string
  type: string
  original: string
  scan: string
  settings: Settings
}

type Manifest = {
  version: 1
  id: string
  revision: string
  pages: ProjectPage[]
}

export type Project = {
  folder: FileSystemDirectoryHandle
  originals: FileSystemDirectoryHandle
  scans: FileSystemDirectoryHandle
  manifest: Manifest
}

type FolderPicker = (options: { id: string; mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>

export function supportsProjectFolders() {
  return typeof (window as Window & { showDirectoryPicker?: FolderPicker }).showDirectoryPicker === 'function'
}

export async function pickProjectFolder(action: 'new' | 'open', projectId?: string) {
  const browser = window as Window & { showDirectoryPicker?: FolderPicker }
  if (!browser.showDirectoryPicker) throw new Error('Project folders require a browser with local folder access, such as Chrome or Edge.')
  const pickerId = projectId ? `pd-${projectId.replace(/[^a-f0-9]/gi, '').slice(0, 29)}` : `paperdesk-${action}`
  return browser.showDirectoryPicker({ id: pickerId, mode: 'readwrite' })
}

export function validateProjectName(name: string) {
  const clean = name.trim()
  if (!clean || clean.length > 100 || !validFileName(clean) || clean.endsWith('.')
    || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(clean)) {
    throw new Error('Enter a valid folder name of up to 100 characters.')
  }
  return clean
}

function validFileName(name: unknown): name is string {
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

function isMissing(error: unknown) {
  return error instanceof DOMException && error.name === 'NotFoundError'
}

async function write(folder: FileSystemDirectoryHandle, name: string, content: Blob | string) {
  const file = await folder.getFileHandle(name, { create: true })
  const stream = await file.createWritable()
  try {
    await stream.write(content)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => undefined)
    throw error
  }
}

async function writeManifest(folder: FileSystemDirectoryHandle, manifest: Manifest) {
  await write(folder, manifestName, JSON.stringify(manifest, null, 2) + '\n')
}

async function readManifest(folder: FileSystemDirectoryHandle): Promise<Manifest> {
  const handle = await folder.getFileHandle(manifestName).catch(error => {
    if (isMissing(error)) throw new Error('This folder does not contain a Paperdesk project.')
    throw error
  })
  const parsed: unknown = await (await handle.getFile()).text().then(text => {
    try { return JSON.parse(text) } catch { throw new Error('The project file could not be read.') }
  })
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

export async function createProject(parent: FileSystemDirectoryHandle, name: string): Promise<Project> {
  const folderName = validateProjectName(name)
  return navigator.locks.request(`paperdesk-new-project-${folderName.toLowerCase()}`, async () => {
    try {
      await parent.getDirectoryHandle(folderName)
      throw new Error('A folder with this name already exists. Open it as a project or choose a different name.')
    } catch (error) {
      if (!isMissing(error)) throw error
    }
    const folder = await parent.getDirectoryHandle(folderName, { create: true })
    const originals = await folder.getDirectoryHandle('originals', { create: true })
    const scans = await folder.getDirectoryHandle('scans', { create: true })
    const manifest: Manifest = { version: 1, id: crypto.randomUUID(), revision: crypto.randomUUID(), pages: [] }
    await writeManifest(folder, manifest)
    return { folder, originals, scans, manifest }
  })
}

export async function openProject(folder: FileSystemDirectoryHandle, expectedId?: string) {
  const manifest = await readManifest(folder)
  if (expectedId && manifest.id !== expectedId) {
    throw new Error('That folder belongs to a different project. Choose the original folder or use Open folder to add a different project.')
  }
  const originals = await folder.getDirectoryHandle('originals')
  const scans = await folder.getDirectoryHandle('scans')
  const pages: Page[] = []
  for (const saved of manifest.pages) {
    const original = await originals.getFileHandle(saved.original).catch(error => {
      if (isMissing(error)) throw new Error(`The original photo for “${saved.name}” is missing.`)
      throw error
    })
    const stored = await original.getFile()
    const file = new File([stored], saved.name, { type: saved.type, lastModified: stored.lastModified })
    // Use a fresh runtime ID so an edited file on disk cannot reuse an older preview.
    const id = crypto.randomUUID()
    const image = await request('import', { id, file })
    pages.push({ id, projectPageId: saved.id, file, ...image, settings: saved.settings })
  }
  return { project: { folder, originals, scans, manifest }, pages }
}

function describePage(page: Page): ProjectPage {
  const id = page.projectPageId ?? page.id
  const extension = page.file.name.match(/\.[a-z\d]{1,8}$/i)?.[0].toLowerCase() ?? ''
  const basename = (extension ? page.file.name.slice(0, -extension.length) : page.file.name)
    .replaceAll(new RegExp(invalidFileCharacters, 'g'), '-').trim().slice(0, 65) || 'photo'
  const stem = `${basename}-${id}`
  return { id, name: page.file.name, type: page.file.type, original: stem + extension, scan: stem + '.png', settings: page.settings }
}

function serializeSettings(settings: Settings) {
  const { preset, rotation, corners, brightness, contrast, sharpness, shadows, threshold } = settings
  return JSON.stringify([preset, rotation, corners.map(({ x, y }) => [x, y]), brightness, contrast, sharpness, shadows, threshold])
}

async function saveProjectSnapshot(project: Project, pages: Page[]) {
  const existing = new Map(project.manifest.pages.map(page => [page.id, page]))
  const entries = pages.map(page => {
    const previous = existing.get(page.projectPageId ?? page.id)
    return previous ? { ...previous, settings: page.settings } : describePage(page)
  })
  const changed = entries.map(entry => {
    const saved = existing.get(entry.id)
    return !saved || serializeSettings(entry.settings) !== serializeSettings(saved.settings)
  })
  if (!changed.some(Boolean) && entries.length === existing.size
    && entries.every((page, index) => page.id === project.manifest.pages[index].id)) return

  const onDisk = await readManifest(project.folder)
  if (onDisk.id !== project.manifest.id || onDisk.revision !== project.manifest.revision) {
    throw new Error('This project changed in another tab. Reopen the folder before editing it here.')
  }

  for (const [index, entry] of entries.entries()) {
    if (!changed[index]) continue
    const page = pages[index]
    if (!existing.has(entry.id)) await write(project.originals, entry.original, page.file)
    const { blob } = await request('export', { page, options: scanOptions })
    await write(project.scans, entry.scan, blob)
  }
  // Removed pages are omitted from the project index. Their source and scan files remain on disk.
  const manifest: Manifest = { ...project.manifest, revision: crypto.randomUUID(), pages: entries }
  await writeManifest(project.folder, manifest)
  project.manifest = manifest
}

export function saveProject(project: Project, pages: Page[]) {
  // Serialize writes to the same project across Paperdesk tabs.
  return navigator.locks.request(`paperdesk-project-${project.manifest.id}`, () => saveProjectSnapshot(project, pages))
}

export async function saveProjectExport(project: Project, blob: Blob, name: string) {
  const exports = await project.folder.getDirectoryHandle('exports', { create: true })
  const extension = name.match(/\.[a-z\d]+$/i)?.[0] ?? ''
  const stem = name.slice(0, name.length - extension.length).replaceAll(new RegExp(invalidFileCharacters, 'g'), '-').slice(0, 90)
  await write(exports, `${stem}-${crypto.randomUUID().slice(0, 8)}${extension}`, blob)
}
