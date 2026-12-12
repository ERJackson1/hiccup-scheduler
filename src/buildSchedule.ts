import { generateSchedule, type EngineInput, type EngineResult } from './model/engine'

/**
 * Builds the best schedule with the exact solver in a background worker. If the solver can't run
 * (an old browser, or the solver file didn't load), falls back to the quick search in engine.ts.
 */
export function buildSchedule(input: EngineInput): Promise<EngineResult> {
  return new Promise((resolve) => {
    let worker: Worker
    const fallback = () => {
      worker?.terminate()
      resolve(generateSchedule(input))
    }
    try {
      worker = new Worker(new URL('./solverWorker.ts', import.meta.url), { type: 'module' })
    } catch {
      fallback()
      return
    }
    worker.onmessage = (event: MessageEvent<{ ok: true; result: EngineResult } | { ok: false; error: string }>) => {
      if (event.data.ok) {
        worker.terminate()
        resolve(event.data.result)
      } else fallback()
    }
    worker.onerror = fallback
    worker.postMessage(input)
  })
}
