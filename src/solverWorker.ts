/// <reference lib="webworker" />
import loadHighs from 'highs'
import wasmUrl from 'highs/runtime?url'
import type { EngineInput } from './model/engine'
import { bestSchedule } from './model/solver'

/** Builds a schedule off the main thread, so the page stays responsive while the solver works. */
const ready = loadHighs({ locateFile: () => wasmUrl })

self.onmessage = async (event: MessageEvent<EngineInput>) => {
  try {
    const highs = await ready
    self.postMessage({ ok: true, result: bestSchedule(event.data, highs) })
  } catch (error) {
    self.postMessage({ ok: false, error: (error as Error).message })
  }
}
