import { constants, createWriteStream } from 'node:fs'
import { lstat, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { idPattern, parseManifest, validFileName, validateProjectName } from '@/scanner/project-format'
import type { ListedProject, Manifest } from '@/scanner/project-format'

const manifestName = 'paperdesk.json'
const maxAssetBytes = 256 * 1024 * 1024
const maxManifestBytes = 8 * 1024 * 1024
const baseHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const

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
  const file = await open(join(path, manifestName), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    return parseManifest(JSON.parse(await file.readFile('utf8')))
  } finally {
    await file.close()
  }
}

async function writeManifest(path: string, manifest: Manifest) {
  const temp = join(path, `.manifest-${randomUUID()}`)
  try {
    await writeFile(temp, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
    await rename(temp, join(path, manifestName))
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
  const file = await open(join(directory, filename), constants.O_RDONLY | constants.O_NOFOLLOW)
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

async function route(request: Request, parts: string[]): Promise<Response> {
  const projectRoot = join(process.cwd(), 'projects')

  if (!parts.length && request.method === 'GET') {
    await checkDirectory(projectRoot, true)
    const summaries = await Promise.all((await readdir(projectRoot, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(async entry => {
      try {
        if (validateProjectName(entry.name) !== entry.name) return undefined
        const path = join(projectRoot, entry.name)
        const manifest = await readManifest(path)
        const { mtimeMs } = await stat(join(path, manifestName))
        return { id: manifest.id, name: entry.name, pages: manifest.pages.length, modifiedAt: mtimeMs } satisfies ListedProject
      } catch {
        return undefined
      }
    }))
    return jsonResponse(200, summaries.filter(project => project !== undefined))
  }

  if (!parts.length && request.method === 'POST') {
    const payload = await readJson(request)
    let name: string
    try {
      name = validateProjectName(typeof payload === 'object' && payload && 'name' in payload && typeof payload.name === 'string' ? payload.name : '')
    } catch (error) {
      throw new RequestError(400, (error as Error).message)
    }
    await checkDirectory(projectRoot, true)
    const path = join(projectRoot, name)
    await mkdir(path).catch(error => {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') throw new RequestError(409, 'A folder with that name already exists.')
      throw error
    })
    await checkDirectory(join(path, 'originals'), true)
    await checkDirectory(join(path, 'scans'), true)
    const manifest: Manifest = { version: 1, id: randomUUID(), revision: randomUUID(), pages: [] }
    await writeManifest(path, manifest)
    return jsonResponse(201, { name, manifest })
  }

  const [name, action, version, kind, filename] = parts
  try {
    if (validateProjectName(name ?? '') !== name) throw new Error()
  } catch {
    throw new RequestError(400, 'Invalid project folder name.')
  }
  await checkDirectory(projectRoot)
  const path = await checkDirectory(join(projectRoot, name))

  if (parts.length === 1 && request.method === 'GET') {
    return jsonResponse(200, { name, manifest: await readManifest(path) })
  }

  if (action === 'originals' && parts.length === 3 && request.method === 'GET' && validFileName(version)) {
    const manifest = await readManifest(path)
    if (!manifest.pages.some(page => page.original === version)) throw new RequestError(404, 'The original photo is missing.')
    return sendOriginal(await checkDirectory(join(path, action)), version)
  }

  if (action === 'exports' && parts.length === 3 && request.method === 'PUT' && validFileName(version)
    && /\.(pdf|png|jpe?g)$/i.test(version)) {
    await readManifest(path)
    await upload(request, join(await checkDirectory(join(path, action), true), version))
    return emptyResponse(204)
  }

  if (action === 'save' && version && idPattern.test(version)) {
    if (parts.length === 5 && request.method === 'PUT' && (kind === 'originals' || kind === 'scans') && validFileName(filename)) {
      const stageRoot = await checkDirectory(join(path, '.pending'), true)
      const stage = await checkDirectory(join(stageRoot, version), true)
      await upload(request, join(await checkDirectory(join(stage, kind), true), filename))
      return emptyResponse(204)
    }
    if (parts.length === 3 && request.method === 'DELETE') {
      const staging = await checkDirectory(join(path, '.pending')).catch(error => {
        if (!missing(error)) throw error
      })
      if (staging) await rm(join(staging, version), { recursive: true, force: true })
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
      const stage = join(path, '.pending', version)
      const pending = commits.get(path) ?? Promise.resolve()
      const current = pending.catch(() => undefined).then(async () => {
        const staging = await checkDirectory(join(path, '.pending')).catch(error => {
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
