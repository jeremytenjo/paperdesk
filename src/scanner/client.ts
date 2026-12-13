import type { Operation, Operations, Request, Response } from './model'

let worker: Worker | undefined
let nextKey = 0
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./scanner.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Response>) => {
    const job = pending.get(data.key)
    if (!job) return
    pending.delete(data.key)
    if ('error' in data) job.reject(new Error(data.error))
    else job.resolve(data.result)
  }
  worker.onerror = (event) => {
    for (const job of pending.values()) job.reject(new Error(event.message || 'The scanner worker stopped. Please try again.'))
    pending.clear()
    worker?.terminate()
    worker = undefined
  }
  return worker
}

export function request<K extends Operation>(type: K, input: Operations[K]['input']): Promise<Operations[K]['result']> {
  return new Promise((resolve, reject) => {
    const target = getWorker()
    const key = ++nextKey
    pending.set(key, { resolve: (value) => resolve(value as Operations[K]['result']), reject })
    try {
      target.postMessage({ key, type, input } as Request)
    } catch (error) {
      pending.delete(key)
      reject(error)
    }
  })
}
