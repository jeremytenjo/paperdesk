import { execFile } from 'node:child_process'
import { constants, createWriteStream } from 'node:fs'
import { lstat, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { idPattern, parseManifest, validFileName, validateProjectName } from '@/scanner/project-format'
import type { ListedProject, Manifest } from '@/scanner/project-format'

const execFileAsync = promisify(execFile)
const manifestName = 'paperdesk.json'
const maxAssetBytes = 256 * 1024 * 1024
const maxManifestBytes = 8 * 1024 * 1024
const baseHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const

type Registry = {
  defaultParent?: string
  folders: string[]
}

const globalForCommits = globalThis as typeof globalThis & {
  __paperdeskCommits?: Map<string, Promise<unknown>>
}
const commits = (globalForCommits.__paperdeskCommits ??= new Map<string, Promise<unknown>>())

class RequestError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function jsonResponse(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...baseHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function emptyResponse(status = 204) {
  return new Response(null, { status, headers: baseHeaders })
}

function formatDisplayPath(absPath: string) {
  const home = homedir()
  if (absPath === home) return '~'
  if (absPath.startsWith(`${home}/`)) return `~${absPath.slice(home.length)}`
  return absPath
}

function registryPath() {
  return join(/* turbopackIgnore: true */ homedir(), '.paperdesk', 'projects.json')
}

async function readRegistry(): Promise<Registry> {
  try {
    const raw = await readFile(registryPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<Registry>
    const folders = Array.isArray(parsed.folders)
      ? parsed.folders.filter((item): item is string => typeof item === 'string' && isAbsolute(item))
      : []
    const defaultParent = typeof parsed.defaultParent === 'string' && isAbsolute(parsed.defaultParent)
      ? parsed.defaultParent
      : undefined
    return { defaultParent, folders: Array.from(new Set(folders.map(item => resolve(item)))) }
  } catch {
    return { folders: [] }
  }
}

async function writeRegistry(registry: Registry) {
  const dir = join(/* turbopackIgnore: true */ homedir(), '.paperdesk')
  await mkdir(dir, { recursive: true })
  const target = registryPath()
  const temp = join(/* turbopackIgnore: true */ dir, `.projects-${randomUUID()}.tmp`)
  try {
    await writeFile(temp, JSON.stringify(registry, null, 2) + '\n', { flag: 'wx' })
    await rename(temp, target)
  } finally {
    await rm(temp, { force: true })
  }
}

async function registerFolder(folderPath: string, defaultParent?: string) {
  const abs = resolve(folderPath)
  const registry = await readRegistry()
  const folders = Array.from(new Set([abs, ...registry.folders]))
  await writeRegistry({
    defaultParent: defaultParent ? resolve(defaultParent) : registry.defaultParent,
    folders,
  })
}

async function getDefaultParent() {
  const registry = await readRegistry()
  if (registry.defaultParent) {
    try {
      if ((await lstat(registry.defaultParent)).isDirectory()) return registry.defaultParent
    } catch { /* Fall back to ~/Documents. */ }
  }
  const documents = join(/* turbopackIgnore: true */ homedir(), 'Documents')
  try {
    if ((await lstat(documents)).isDirectory()) return documents
  } catch { /* Fall back to home directory. */ }
  return homedir()
}

async function pickFolderOnDisk(prompt: string): Promise<string | undefined> {
  if (process.platform !== 'darwin') {
    throw new RequestError(501, 'Native folder picker is currently supported on macOS.')
  }
  const safePrompt = prompt.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  try {
    const { stdout } = await execFileAsync('osascript', [
      '-e',
      `POSIX path of (choose folder with prompt "${safePrompt}")`,
    ])
    const chosen = stdout.trim().replace(/\/+$/, '')
    return chosen ? resolve(chosen) : undefined
  } catch (error) {
    const message = error instanceof Error ? `${error.message} ${'stderr' in error ? String((error as { stderr?: unknown }).stderr ?? '') : ''}` : ''
    if (message.includes('-128') || message.includes('User canceled')) return undefined
    throw new RequestError(500, 'Could not open the folder picker.')
  }
}

async function readJson(request: Request): Promise<unknown> {
  if (!request.body) throw new RequestError(400, 'Invalid project data.')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxManifestBytes) {
        await reader.cancel()
        throw new RequestError(413, 'Project metadata is too large.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError(400, 'Invalid project data.')
  }
}

async function checkDirectory(path: string, create = false) {
  if (create) await mkdir(path).catch(error => {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
  })
  if (!(await lstat(path)).isDirectory()) throw new RequestError(400, 'Project paths must be regular folders.')
  return path
}

async function readManifest(path: string): Promise<Manifest> {
  const file = await open(join(/* turbopackIgnore: true */ path, manifestName), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    return parseManifest(JSON.parse(await file.readFile('utf8')))
  } finally {
    await file.close()
  }
}

async function writeManifest(path: string, manifest: Manifest) {
  const temp = join(/* turbopackIgnore: true */ path, `.manifest-${randomUUID()}`)
  try {
    await writeFile(temp, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
    await rename(temp, join(/* turbopackIgnore: true */ path, manifestName))
  } finally {
    await rm(temp, { force: true })
  }
}

async function upload(request: Request, destination: string) {
  const declared = Number(request.headers.get('content-length'))
  if (declared > maxAssetBytes) throw new RequestError(413, 'A project file exceeds 256 MiB.')
  if (!request.body) throw new RequestError(400, 'Missing upload payload.')
  const temp = `${destination}.${randomUUID()}.tmp`
  let bytes = 0
  try {
    const source = Readable.fromWeb(request.body as unknown as NodeReadableStream)
    await pipeline(
      source,
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          bytes += chunk.length
          callback(bytes > maxAssetBytes ? new RequestError(413, 'A project file exceeds 256 MiB.') : null, chunk)
        },
      }),
      createWriteStream(temp, { flags: 'wx' }),
    )
    await rename(temp, destination)
  } finally {
    await rm(temp, { force: true })
  }
}

async function sendOriginal(directory: string, filename: string) {
  const file = await open(join(/* turbopackIgnore: true */ directory, filename), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (!info.isFile()) {
      await file.close()
      throw new RequestError(404, 'The original photo is missing.')
    }
    const stream = file.createReadStream({ autoClose: true })
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(info.size),
      },
    })
  } catch (error) {
    await file.close().catch(() => undefined)
    throw error
  }
}

async function commit(path: string, stage: string, match: string | null, manifest: Manifest) {
  const previous = await readManifest(path)
  if (previous.id !== manifest.id || previous.revision !== match || previous.revision === manifest.revision) {
    throw new RequestError(409, 'This project changed in another window. Reopen it before editing here.')
  }
  for (const kind of ['originals', 'scans'] as const) {
    const target = await checkDirectory(join(/* turbopackIgnore: true */ path, kind), true)
    const incoming = await checkDirectory(join(/* turbopackIgnore: true */ stage, kind)).catch(error => {
      if (missing(error)) return undefined
      throw error
    })
    if (!incoming) continue
    const permitted = new Set(manifest.pages.map(page => kind === 'originals' ? page.original : page.scan))
    for (const file of await readdir(incoming, { withFileTypes: true })) {
      if (file.isFile() && permitted.has(file.name)) {
        await rename(join(/* turbopackIgnore: true */ incoming, file.name), join(/* turbopackIgnore: true */ target, file.name))
      }
    }
  }
  await writeManifest(path, manifest)
}

type DiscoveredProject = ListedProject & { path: string; absPath: string }

async function discoverProjects(): Promise<DiscoveredProject[]> {
  const registry = await readRegistry()
  const candidates = new Set<string>(registry.folders)

  const legacyRoot = join(/* turbopackIgnore: true */ process.cwd(), 'projects')
  try {
    for (const entry of await readdir(legacyRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && validateProjectName(entry.name) === entry.name) {
        candidates.add(resolve(join(/* turbopackIgnore: true */ legacyRoot, entry.name)))
      }
    }
  } catch { /* Legacy repo projects directory is optional. */ }

  const summaries = await Promise.all(Array.from(candidates).map(async (absPath) => {
    try {
      if (!(await lstat(absPath)).isDirectory()) return undefined
      const manifest = await readManifest(absPath)
      const { mtimeMs } = await stat(join(/* turbopackIgnore: true */ absPath, manifestName))
      return {
        id: manifest.id,
        name: basename(absPath),
        path: formatDisplayPath(absPath),
        absPath,
        pages: manifest.pages.length,
        modifiedAt: mtimeMs,
      } satisfies DiscoveredProject
    } catch {
      return undefined
    }
  }))

  return summaries.filter((item): item is DiscoveredProject => item !== undefined)
}

async function resolveProjectFolder(key: string): Promise<{ name: string; path: string }> {
  const discovered = await discoverProjects()
  const match = discovered.find(item => item.name === key || item.id === key)
  if (match) return { name: match.name, path: match.absPath }
  throw new RequestError(404, 'The project folder could not be found.')
}

async function route(request: Request, parts: string[]): Promise<Response> {
  if (!parts.length && request.method === 'GET') {
    const discovered = await discoverProjects()
    return jsonResponse(200, discovered.map(({ absPath: _abs, ...item }) => item))
  }

  if (parts.length === 1 && parts[0] === 'default-location' && request.method === 'GET') {
    const parent = await getDefaultParent()
    return jsonResponse(200, { path: parent, displayPath: formatDisplayPath(parent) })
  }

  if (parts.length === 1 && parts[0] === 'pick-folder' && request.method === 'POST') {
    const payload = await readJson(request).catch(() => ({}))
    const prompt = typeof payload === 'object' && payload && 'prompt' in payload && typeof payload.prompt === 'string'
      ? payload.prompt
      : 'Choose a folder'
    const chosen = await pickFolderOnDisk(prompt)
    if (!chosen) return jsonResponse(200, { cancelled: true })
    return jsonResponse(200, { path: chosen, displayPath: formatDisplayPath(chosen) })
  }

  if (parts.length === 1 && parts[0] === 'export-file' && request.method === 'PUT') {
    const url = new URL(request.url)
    const dir = url.searchParams.get('dir') ?? ''
    const name = url.searchParams.get('name') ?? ''
    if (!dir || !isAbsolute(dir)) throw new RequestError(400, 'Choose a valid destination folder.')
    if (!validFileName(name) || !/\.(pdf|png|jpe?g)$/i.test(name)) {
      throw new RequestError(400, 'Enter a valid export file name.')
    }
    const targetDir = await checkDirectory(resolve(/* turbopackIgnore: true */ dir))
    const destination = join(/* turbopackIgnore: true */ targetDir, name)
    await upload(request, destination)
    return jsonResponse(200, { filename: name, filePath: destination, displayPath: formatDisplayPath(targetDir) })
  }

  if (parts.length === 1 && parts[0] === 'reveal-path' && request.method === 'POST') {
    const payload = await readJson(request).catch(() => ({}))
    const rawPath = typeof payload === 'object' && payload && 'path' in payload && typeof payload.path === 'string'
      ? payload.path
      : ''
    if (!rawPath || !isAbsolute(rawPath)) throw new RequestError(400, 'Invalid path.')
    const targetPath = resolve(/* turbopackIgnore: true */ rawPath)
    const info = await lstat(targetPath)
    if (process.platform === 'darwin') {
      await execFileAsync('open', info.isFile() ? ['-R', targetPath] : [targetPath])
    } else if (process.platform === 'win32') {
      await execFileAsync('explorer', info.isFile() ? [`/select,${targetPath}`] : [targetPath])
    } else {
      await execFileAsync('xdg-open', [info.isFile() ? resolve(/* turbopackIgnore: true */ targetPath, '..') : targetPath])
    }
    return emptyResponse(204)
  }

  if (parts.length === 1 && parts[0] === 'open-folder' && request.method === 'POST') {
    const payload = await readJson(request).catch(() => ({}))
    let chosen = typeof payload === 'object' && payload && 'path' in payload && typeof payload.path === 'string' && isAbsolute(payload.path)
      ? resolve(payload.path)
      : undefined
    if (!chosen) {
      chosen = await pickFolderOnDisk('Choose a project folder to open in Paperdesk')
      if (!chosen) return jsonResponse(200, { cancelled: true })
    }
    const folderPath = await checkDirectory(chosen)
    let manifest: Manifest
    try {
      manifest = await readManifest(folderPath)
    } catch (error) {
      if (!missing(error)) throw error
      await checkDirectory(join(/* turbopackIgnore: true */ folderPath, 'originals'), true)
      await checkDirectory(join(/* turbopackIgnore: true */ folderPath, 'scans'), true)
      manifest = { version: 1, id: randomUUID(), revision: randomUUID(), pages: [] }
      await writeManifest(folderPath, manifest)
    }
    await registerFolder(folderPath)
    return jsonResponse(200, { name: basename(folderPath), path: formatDisplayPath(folderPath), manifest })
  }

  if (!parts.length && request.method === 'POST') {
    const payload = await readJson(request)
    let name: string
    try {
      name = validateProjectName(typeof payload === 'object' && payload && 'name' in payload && typeof payload.name === 'string' ? payload.name : '')
    } catch (error) {
      throw new RequestError(400, (error as Error).message)
    }
    const requestedParent = typeof payload === 'object' && payload && 'parentDir' in payload && typeof payload.parentDir === 'string' && isAbsolute(payload.parentDir)
      ? resolve(payload.parentDir)
      : await getDefaultParent()
    await checkDirectory(requestedParent)
    const path = join(/* turbopackIgnore: true */ requestedParent, name)
    await mkdir(path).catch(error => {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') throw new RequestError(409, 'A folder with that name already exists in that location.')
      throw error
    })
    await checkDirectory(join(/* turbopackIgnore: true */ path, 'originals'), true)
    await checkDirectory(join(/* turbopackIgnore: true */ path, 'scans'), true)
    const manifest: Manifest = { version: 1, id: randomUUID(), revision: randomUUID(), pages: [] }
    await writeManifest(path, manifest)
    await registerFolder(path, requestedParent)
    return jsonResponse(201, { name, path: formatDisplayPath(path), manifest })
  }

  const [key, action, version, kind, filename] = parts
  if (!key) throw new RequestError(400, 'Invalid project folder name.')
  const resolved = await resolveProjectFolder(key)
  const path = await checkDirectory(resolved.path)

  if (parts.length === 1 && request.method === 'GET') {
    return jsonResponse(200, { name: resolved.name, path: formatDisplayPath(path), manifest: await readManifest(path) })
  }

  if (action === 'reveal' && parts.length === 2 && request.method === 'POST') {
    await readManifest(path)
    const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
    await execFileAsync(command, [path])
    return emptyResponse(204)
  }

  if (action === 'originals' && parts.length === 3 && request.method === 'GET' && validFileName(version)) {
    const manifest = await readManifest(path)
    if (!manifest.pages.some(page => page.original === version)) throw new RequestError(404, 'The original photo is missing.')
    return sendOriginal(await checkDirectory(join(/* turbopackIgnore: true */ path, action)), version)
  }

  if (action === 'exports' && parts.length === 3 && request.method === 'PUT' && validFileName(version)
    && /\.(pdf|png|jpe?g)$/i.test(version)) {
    await readManifest(path)
    const exportsDir = await checkDirectory(join(/* turbopackIgnore: true */ path, action), true)
    const destination = join(/* turbopackIgnore: true */ exportsDir, version)
    await upload(request, destination)
    return jsonResponse(200, { filename: version, filePath: destination, displayPath: formatDisplayPath(exportsDir) })
  }

  if (action === 'save' && version && idPattern.test(version)) {
    if (parts.length === 5 && request.method === 'PUT' && (kind === 'originals' || kind === 'scans') && validFileName(filename)) {
      const stageRoot = await checkDirectory(join(/* turbopackIgnore: true */ path, '.pending'), true)
      const stage = await checkDirectory(join(/* turbopackIgnore: true */ stageRoot, version), true)
      await upload(request, join(/* turbopackIgnore: true */ await checkDirectory(join(/* turbopackIgnore: true */ stage, kind), true), filename))
      return emptyResponse(204)
    }
    if (parts.length === 3 && request.method === 'DELETE') {
      const staging = await checkDirectory(join(/* turbopackIgnore: true */ path, '.pending')).catch(error => {
        if (!missing(error)) throw error
      })
      if (staging) await rm(join(/* turbopackIgnore: true */ staging, version), { recursive: true, force: true })
      return emptyResponse(204)
    }
    if (parts.length === 3 && request.method === 'POST') {
      let manifest: Manifest
      try {
        manifest = parseManifest(await readJson(request))
        if (manifest.revision !== version) throw new Error()
      } catch (error) {
        if (error instanceof RequestError) throw error
        throw new RequestError(400, 'Invalid project metadata.')
      }
      const stage = join(/* turbopackIgnore: true */ path, '.pending', version)
      const pending = commits.get(path) ?? Promise.resolve()
      const current = pending.catch(() => undefined).then(async () => {
        const staging = await checkDirectory(join(/* turbopackIgnore: true */ path, '.pending')).catch(error => {
          if (missing(error)) return undefined
          throw error
        })
        if (staging) await checkDirectory(stage).catch(error => { if (!missing(error)) throw error })
        try {
          await commit(path, stage, request.headers.get('if-match'), manifest)
        } finally {
          if (staging) await rm(stage, { recursive: true, force: true })
        }
      })
      commits.set(path, current)
      try { await current } finally { if (commits.get(path) === current) commits.delete(path) }
      return emptyResponse(204)
    }
  }

  throw new RequestError(404, 'Project operation not found.')
}

export async function handleProjectRequest(request: Request, parts: string[]): Promise<Response> {
  const host = request.headers.get('host') ?? ''
  const origin = request.headers.get('origin')
  const sameOrigin = origin === `http://${host}` || origin === `https://${host}`
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)
    || (origin && !sameOrigin)
    || (request.method !== 'GET' && !sameOrigin)) {
    return jsonResponse(403, { error: 'Project folders are available from the local Paperdesk app.' })
  }

  try {
    return await route(request, parts)
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse(error.status, { error: error.message })
    if (error instanceof URIError) return jsonResponse(400, { error: 'Invalid project path.' })
    if (missing(error)) return jsonResponse(404, { error: 'The project or file could not be found.' })
    return jsonResponse(500, { error: 'Paperdesk could not read or write the project folder.' })
  }
}
