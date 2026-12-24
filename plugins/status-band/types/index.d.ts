export type BandStatus = 'done' | 'blocked' | 'failed'

export type Report = {
  task: string
  status: BandStatus
  asks: string[]
  /** A dim line under the task, e.g. when the reply carried no tag. */
  note?: string
}

declare module 'claude-code' {
  interface PluginState {
    'status-band': {
      last: Report | null
      draft: string | null
      started: boolean
    }
  }
}
