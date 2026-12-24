import { expect, mock, test } from 'claude-code/testing'

import { matching, register, slice, withPins } from '../hooks/register'

const PIN = 'mcp__pin-board__pin'
const MOVE = 'mcp__pin-board__move'

const ANSWER = `Three problems:

**A. Login** fails because the token expired.

**B. CSV** drops the last row.
The loop stops at length - 1.

**C. Chart** has no legend.`

const PANE = {
  plugin: 'pin-board',
  component: 'Pane',
  requestId: 'pins',
  props: {
    title: 'Pins',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const LINE = {
  plugin: 'pin-board',
  component: 'StatusLine',
  requestId: 'status',
  props: { text: 'status', isManaged: false, isWorking: false, maxRows: 5, columns: 120 },
} as const

const B = {
  title: 'CSV rows',
  summary: 'Last row dropped',
  passages: [{ from: '**B. CSV**', to: 'at length - 1.' }],
}
const C = {
  title: 'Chart legend',
  summary: 'No legend',
  passages: [{ from: '**C. Chart**', to: 'no legend.' }],
}
const B_TEXT = '**B. CSV** drops the last row.\nThe loop stops at length - 1.'

type Args = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>

// Stands for the engine beneath the mod.
async function start($: Args[0], on: Args[1], session = { id: 's1' }, kept: Record<string, unknown> = {}) {
  const sent: string[] = []
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.component === 'StatusLine' ? String(e.props.text) : 'engine'}</Text>
  })
  mock.store(on, kept)
  on('session.id', () => ({ value: session.id }))
  on('session.messages', () => ({ value: [{ role: 'assistant' as const, text: ANSWER, toolUses: [] }] }))
  on('tool.register', () => ({ value: { tool: PIN } }))
  on('command.register', () => ({ value: { command: 'pin' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [] }))
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return sent
}

const pane = ($: Args[0]) => $.ui.mount({ ...PANE, surface: 'terminal' })
const has = async (ui: Awaited<ReturnType<typeof pane>>, text: string) =>
  (await ui.find({ type: 'Text', text })) !== undefined

test('pins hold the original text word for word', async ($, on) => {
  await start($, on)
  await $.tool.run({ tool: PIN, items: [B, C] } as never)

  const ui = await pane($)
  expect(await has(ui, '1. CSV rows')).toBe(true)
  expect(await has(ui, '2. Chart legend')).toBe(true)
  expect(await has(ui, B_TEXT)).toBe(false)
  await ui.press({ key: 'show-1' })
  expect(await has(ui, B_TEXT)).toBe(true)
  await ui.unmount()
})

test('one passage not found pins nothing', async ($, on) => {
  await start($, on)
  await $.tool.run({ tool: PIN, items: [B, { ...C, passages: [{ from: 'nope', to: 'nada' }] }] } as never)

  const ui = await pane($)
  expect(await has(ui, 'Nothing pinned.')).toBe(true)
  await ui.unmount()
})

test('work on this, put back, done and undo', async ($, on) => {
  const sent = await start($, on)
  await $.tool.run({ tool: PIN, items: [B, C] } as never)

  const ui = await pane($)
  await ui.press({ key: 'work-1' })
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain(B_TEXT)
  expect(await has(ui, 'Now')).toBe(true)

  await ui.press({ key: 'back-1' })
  expect(await has(ui, 'Now')).toBe(false)

  await ui.press({ key: 'unpin-2' })
  expect(await has(ui, '2. Chart legend')).toBe(false)
  await ui.press({ key: 'undo' })
  expect(await has(ui, '2. Chart legend')).toBe(true)

  await ui.press({ key: 'work-1' })
  await ui.press({ key: 'done-1' })
  expect(await has(ui, '1. CSV rows')).toBe(false)
  await ui.unmount()
})

test('pin-start and pin-done, and an unclear name changes nothing', async ($, on) => {
  const clock = mock.clock(on)
  const sent = await start($, on)
  await $.tool.run({ tool: PIN, items: [B, C] } as never)
  const run = async (command: string, args: string) => {
    const result = await $.command.run({ command, args } as never)
    await clock.advance(1)
    return result
  }

  expect((await run('pin-done', 'c')).text).toContain('Which one?')
  expect((await run('pin-start', '')).text).toContain('Which one?')
  expect(sent).toHaveLength(0)

  await run('pin-start', 'csv')
  expect(sent[0]).toContain(B_TEXT)
  await run('pin-done', '1')
  await run('pin-done', 'chart')

  const ui = await pane($)
  expect(await has(ui, 'Nothing pinned.')).toBe(true)
  await ui.unmount()

  await run('pin', 'b and c')
  expect(sent[1]).toContain('b and c')
})

test('chat moves only a named item', async ($, on) => {
  await start($, on)
  await $.tool.run({ tool: PIN, items: [B, C] } as never)
  await $.tool.run({ tool: MOVE, action: 'work', item: 'chart' } as never)
  await $.tool.run({ tool: MOVE, action: 'done', item: 'zzz' } as never)

  const ui = await pane($)
  expect(await has(ui, 'Now')).toBe(true)
  expect(await has(ui, '1. CSV rows')).toBe(true)
  expect(await has(ui, '2. Chart legend')).toBe(true)
  await ui.unmount()
})

test('the pin count shows only when there are items, and /pins answers', async ($, on) => {
  await start($, on)
  const run = async () => (await $.command.run({ command: 'pins', args: '' } as never)).text
  let ui = await $.ui.mount({ ...LINE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /📌 Pins \(1\)/ })).toBeUndefined()
  await ui.unmount()
  expect(await run()).toBe('Nothing pinned.')

  await $.tool.run({ tool: PIN, items: [B] } as never)
  ui = await $.ui.mount({ ...LINE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /📌 Pins \(1\)/ })).toBeDefined()
  await ui.unmount()
  expect(await run()).toBe('Pin board opened.')
})

// The test kit cannot answer session.load (its { id } is the engine's alone),
// so this calls the mod's own hook over a stand-in engine.
test('clear carries the board over, resume reads that session only', async () => {
  const hooks: Record<string, Function> = {}
  register(((event: string, a: unknown, b?: unknown) => {
    hooks[event] = (b ?? a) as Function
    return { catch: () => {} }
  }) as never, {} as never)

  let id = 's1'
  const kept = new Map<string, unknown>()
  const state = new Map<string, unknown>()
  const item = { id: 1, title: 'CSV rows', summary: 's', text: 't', isNow: false }
  state.set('board', { shape: 'board-1', value: { nextId: 2, items: [item], undo: null } })
  const $ = {
    session: { id: async () => id },
    store: {
      get: async (k: string) => kept.get(k),
      set: async (k: string, v: unknown) => void kept.set(k, v),
      delete: async (k: string) => void kept.delete(k),
    },
    ui: { close: async () => {} },
    state: {
      get: async (r: { key: string }) => ({ value: state.get(r.key), version: 0 }),
      set: async (r: { key: string }, v: unknown) => {
        state.set(r.key, v)
        return { isSet: true, version: 0 }
      },
    },
  }
  const load = (e: { id?: string }, now: string) =>
    hooks['session.load']!($, e, async () => {
      id = now
      return { id: now }
    })

  await load({}, 's2') // /clear
  const saved = { nextId: 2, items: [item], undo: null }
  expect(kept.get('board:s2')).toEqual(saved)

  const drawn = () => (state.get('board') as { value: unknown }).value
  expect(drawn()).toEqual(saved)

  // Resuming a session with no pins is blank; going back restores them.
  await load({ id: 'other' }, 'other')
  expect(drawn()).toEqual({ nextId: 1, items: [], undo: null })
  await load({ id: 's2' }, 's2')
  expect(drawn()).toEqual(saved)
})

test('a restarted session reads its own board only', async ($, on) => {
  const item = { id: 1, title: 'Kept', summary: 's', text: 't', isNow: false }
  await start($, on, { id: 's9' }, { 'board:s9': { nextId: 2, items: [item], undo: null } })
  const ui = await pane($)
  expect(await has(ui, '1. Kept')).toBe(true)
  await ui.unmount()
})

test('a name matches whole words, and a repeated anchor is refused', () => {
  const item = (id: number, title: string) => ({ id, title, summary: '', text: '', isNow: false })
  const items = [item(1, 'CSV rows'), item(2, 'Database timeout'), item(3, 'CSV export')]
  expect(matching(items, 'b')).toHaveLength(0)
  expect(matching(items, 'csv')).toHaveLength(2)

  const answer = 'Issues: CSV export.\n\nCSV export drops a row.'
  expect(slice([answer], 'CSV export', 'a row.')).toBe(null)
  expect(slice([answer], 'CSV export drops', 'a row.')).toBe('CSV export drops a row.')
})

test('the pin count is right-aligned, or goes first when the line is full', () => {
  const styled = '\x1b[1mabc\x1b[0m'
  expect(withPins(styled, 1, 30)).toBe(styled + ' '.repeat(12) + '📌 Pins (1)')
  expect(withPins('x'.repeat(40), 2, 30)).toBe('📌 Pins (2) | ' + 'x'.repeat(40))
  expect(withPins(null, 1, 30)).toContain('📌 Pins (1)')
})
