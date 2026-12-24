export type Item = { id: number; title: string; summary: string; text: string; isNow: boolean }

export type Board = {
  nextId: number
  items: Item[]
  /** The last item removed, for Undo. */
  undo: Item | null
}

declare module 'claude-code' {
  interface PluginState {
    'pin-board': {
      board: Shaped<Board>
      /** Ids of items whose original text is expanded in the pane. */
      open: number[]
    }
  }
}
