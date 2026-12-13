import { request } from './client'
import type { ExportOptions, Page, Settings } from './model'
import { invalidFileCharacters } from './project-format'
import type { ListedProject, Manifest, Project, ProjectPage } from './project-format'
export type { Project } from './project-format'

const endpoint = '/api/paperdesk/projects'
const scanOptions: ExportOptions = { format: 'png', paper: 'original', dpi: 300, quality: 100, scope: 'current' }

function projectUrl(name: string) {
  return `${endpoint}/${encodeURIComponent(name)}`
}

async function localRequest(url: string, init?: RequestInit) {
  const response = await fetch(url, init)
  if (!response.ok) {
    const data = await response.json().catch(() => undefined)
    throw new Error(data?.error ?? 'Start Paperdesk with npm run dev or npm run start to access project folders.')
  }
  return response
}

export async function listProjects(): Promise<ListedProject[]> {
  const response = await localRequest(endpoint)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Start Paperdesk with npm run dev or npm run start to access project folders.')
  }
  return response.json()
}

export async function createProject(name: string, parentDir?: string): Promise<Project> {
  const response = await localRequest(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, parentDir }),
  })
  return response.json()
}

export async function getDefaultLocation(): Promise<{ path: string; displayPath: string }> {
  const response = await localRequest(`${endpoint}/default-location`)
  return response.json()
}

export async function pickFolder(prompt?: string): Promise<{ path: string; displayPath: string } | undefined> {
  const response = await localRequest(`${endpoint}/pick-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  })
  const data = await response.json() as { cancelled?: boolean; path?: string; displayPath?: string }
  if (data.cancelled || !data.path) return undefined
  return { path: data.path, displayPath: data.displayPath ?? data.path }
}

export async function openFolderOnDisk(): Promise<Project | undefined> {
  const response = await localRequest(`${endpoint}/open-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const data = await response.json() as ({ cancelled: true } | Project)
  if ('cancelled' in data && data.cancelled) return undefined
  return data as Project
}

export async function openProject(name: string, signal?: AbortSignal) {
  const url = projectUrl(name)
  const project: Project = await (await localRequest(url, { signal })).json()
  const pages: Page[] = []
  for (const saved of project.manifest.pages) {
    const original = await localRequest(`${url}/originals/${encodeURIComponent(saved.original)}`, { signal })
    const file = new File([await original.blob()], saved.name, { type: saved.type })
    const id = crypto.randomUUID()
    const image = await request('import', { id, file })
    signal?.throwIfAborted()
    pages.push({ id, projectPageId: saved.id, file, ...image, settings: saved.settings })
  }
  return { project, pages }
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

export async function saveProject(project: Project, pages: Page[]) {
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

  const manifest: Manifest = { ...project.manifest, revision: crypto.randomUUID(), pages: entries }
  const url = `${projectUrl(project.name)}/save/${manifest.revision}`
  try {
    for (const [index, entry] of entries.entries()) {
      if (!changed[index]) continue
      const page = pages[index]
      const { blob } = await request('export', { page, options: scanOptions })
      if (!existing.has(entry.id)) {
        await localRequest(`${url}/originals/${encodeURIComponent(entry.original)}`, { method: 'PUT', body: page.file })
      }
      await localRequest(`${url}/scans/${encodeURIComponent(entry.scan)}`, { method: 'PUT', body: blob })
    }
    await localRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': project.manifest.revision },
      body: JSON.stringify(manifest),
    })
    project.manifest = manifest
  } catch (error) {
    await localRequest(url, { method: 'DELETE' }).catch(() => undefined)
    throw error
  }
}

export type SavedExport = { filename: string; filePath: string; displayPath: string }

export async function saveProjectExport(project: Project, blob: Blob, name: string): Promise<SavedExport> {
  const extension = name.match(/\.[a-z\d]+$/i)?.[0] ?? '.pdf'
  const rawStem = name.match(/\.[a-z\d]+$/i) ? name.slice(0, name.length - extension.length) : name
  const stem = rawStem.replaceAll(new RegExp(invalidFileCharacters, 'g'), '-').trim().slice(0, 90) || 'scan'
  const filename = `${stem}${extension}`
  const response = await localRequest(`${projectUrl(project.name)}/exports/${encodeURIComponent(filename)}`, { method: 'PUT', body: blob })
  return response.json()
}

export async function saveExportToFolder(dir: string, blob: Blob, name: string): Promise<SavedExport> {
  const extension = name.match(/\.[a-z\d]+$/i)?.[0] ?? '.pdf'
  const rawStem = name.match(/\.[a-z\d]+$/i) ? name.slice(0, name.length - extension.length) : name
  const stem = rawStem.replaceAll(new RegExp(invalidFileCharacters, 'g'), '-').trim().slice(0, 90) || 'scan'
  const filename = `${stem}${extension}`
  const params = new URLSearchParams({ dir, name: filename })
  const response = await localRequest(`${endpoint}/export-file?${params}`, { method: 'PUT', body: blob })
  return response.json()
}

export async function revealPathInFinder(path: string) {
  await localRequest(`${endpoint}/reveal-path`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  })
}

export async function openProjectFolder(name: string) {
  await localRequest(`${projectUrl(name)}/reveal`, { method: 'POST' })
}
