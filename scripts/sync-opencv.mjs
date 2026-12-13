import { copyFile, mkdir, stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, 'node_modules/@techstark/opencv-js/dist/opencv.js')
const destination = resolve(root, 'public/opencv.js')

const sourceInfo = await stat(source)
const destInfo = await stat(destination).catch(() => undefined)

if (!destInfo || destInfo.size !== sourceInfo.size) {
  await mkdir(dirname(destination), { recursive: true })
  await copyFile(source, destination)
}
