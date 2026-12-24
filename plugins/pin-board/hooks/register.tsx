import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, Item } from '../types'

const PANE = 'pins'
const PIN = 'mcp__pin-board__pin'
const MOVE = 'mcp__pin-board__move'

const EMPTY: Board = { nextId: 1, items: [], undo: null }
// Change the tag when a Board's fields change: it declines what an earlier version stored.
const board = atom({ plugin: 'pin-board', key: 'board' } as const, EMPTY, { shape: 'board-1' })
const open = atom({ plugin: 'pin-board', key: 'open' } as const, [] as number[])

const INSTRUCTIONS = `# Pin board
The user has a pin board beside the chat. It is theirs to manage.
- Pin only when the user asks ("pin b and c"): call \`${PIN}\` with one entry per topic. Give a short title, a one-line summary, and the passages of your earlier answer about that topic. Each passage is given by \`from\` and \`to\`: its first and last few words, copied exactly (same punctuation and markdown) and long enough to occur only once in that answer. The mod copies the text between them, so never retype the passage. If the topic is scattered, give one passage per place, covering only that topic.
- Call \`${MOVE}\` only when the user names an item to work on or says a named item is done.
- Never suggest what to work on next, never say an item is done on your own, and do not bring up the board unasked.`

const PIN_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string', description: 'One line.' },
          passages: {
            type: 'array',
            items: {
              type: 'object',
              properties: { from: { type: 'string' }, to: { type: 'string' } },
              required: ['from', 'to'],
            },
          },
        },
        required: ['title', 'summary', 'passages'],
      },
    },
  },
  required: ['items'],
}

const MOVE_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['work', 'done'] },
    item: { type: 'string', description: 'The number or name the user used.' },
  },
  required: ['action', 'item'],
}

type Passage = { from?: unknown; to?: unknown }
type Wanted = { title?: unknown; summary?: unknown; passages?: unknown }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Matches the anchor exactly, but lets line breaks and runs of spaces differ.
const loose = (s: string) => new RegExp(s.trim().split(/\s+/).map(escape).join('\\s+'), 'g')

// The text from `from` through `to`, widened to whole lines; newest answer first.
// An anchor that occurs twice is refused: guessing could copy the wrong span.
export function slice(answers: readonly string[], from: string, to: string): string | null {
  if (!from.trim() || !to.trim()) return null
  for (let i = answers.length - 1; i >= 0; i--) {
    const text = answers[i]!
    const heads = [...text.matchAll(loose(from))]
    if (!heads.length) continue
    if (heads.length > 1) return null
    const at = heads[0]!.index
    const tails = [...text.matchAll(loose(to))].filter(t => t.index >= at)
    if (!tails.length) continue
    if (tails.length > 1) return null
    const start = text.lastIndexOf('\n', at) + 1
    const nl = text.indexOf('\n', tails[0]!.index + tails[0]![0].length)
    return text.slice(start, nl === -1 ? text.length : nl).trimEnd()
  }
  return null
}

// Terminal styles and links take no columns.
const ANSI = /\x1b\[[0-9;:]*m|\x1b\]8;[^\x07\x1b]*(\x07|\x1b\\)/g

// Right-aligns the count on the first line. With no room it goes first, since
// the end of a long line is cut off.
export function withPins(text: string | null, count: number, columns: number): string {
  const pins = `📌 Pins (${count})`
  const [first = '', ...rest] = (text ?? '').split('\n')
  // pins.length is its width (the emoji counts 2 in both); the margin covers the setting's padding.
  const gap = columns - 4 - [...first.replace(ANSI, '')].length - pins.length
  const line = gap >= 1 ? first + ' '.repeat(gap) + pins : first ? `${pins} | ${first}` : pins
  return [line, ...rest].join('\n')
}

// Items a number or name refers to.
export function matching(items: readonly Item[], name: string): Item[] {
  const wanted = name.trim().replace(/^#/, '').toLowerCase()
  if (!wanted) return []
  if (/^\d+$/.test(wanted)) return items.filter(i => i.id === Number(wanted))
  const exact = items.filter(i => i.title.toLowerCase() === wanted)
  if (exact.length) return exact
  // Whole words only: "b" must not pick "Database".
  const word = new RegExp(`(?<![\\p{L}\\p{N}])${escape(wanted)}(?![\\p{L}\\p{N}])`, 'u')
  return items.filter(i => word.test(i.title.toLowerCase()))
}

const choices = (items: readonly Item[]) =>
  items.length ? items.map(i => `${i.id}. ${i.title}${i.isNow ? ' (Now)' : ''}`).join('\n') : 'Nothing to choose from.'

const workPrompt = (i: Item) => `Let's work on this pinned item: ${i.title}\n\n${i.text}`

const keyOf = (id: string) => `board:${id}`

const save = async ($: EngineInterface, value: Board) => {
  const key = keyOf(await $.session.id())
  if (value.items.length || value.undo) await $.store.set(key, value)
  else await $.store.delete(key)
}

// Every change goes through here: state (what is drawn), then store (what is kept).
const change = async ($: EngineInterface, fn: (b: Board) => Board) => {
  let after = EMPTY
  await update($, board, b => (after = fn(b)))
  await save($, after)
  if (!after.items.length && !after.undo) await $.ui.close({ id: PANE })
  return after
}

const show = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Pins' })

const setNow = ($: EngineInterface, id: number, isNow: boolean) =>
  change($, b => ({ ...b, items: b.items.map(i => (i.id === id ? { ...i, isNow } : i)) }))

const remove = ($: EngineInterface, id: number) =>
  change($, b => ({
    ...b,
    items: b.items.filter(i => i.id !== id),
    undo: b.items.find(i => i.id === id) ?? b.undo,
  }))

const restore = ($: EngineInterface) =>
  change($, b =>
    b.undo ? { ...b, items: [...b.items, b.undo].sort((x, y) => x.id - y.id), undo: null } : b,
  )

const load = async ($: EngineInterface, id: string) => {
  const kept = (await $.store.get(keyOf(id))) as Board | undefined
  await update($, board, () => kept ?? EMPTY)
  await update($, open, () => [])
  if (!kept) await $.ui.close({ id: PANE })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'pin',
      description: "Pin topics from your earlier answer to the user's board. Only when asked.",
      inputSchema: PIN_SCHEMA,
      isDeferred: false,
    })
    await $.tool.register({
      name: 'move',
      description: 'Start work on, or finish, a pinned item the user named.',
      inputSchema: MOVE_SCHEMA,
      isDeferred: false,
    })
    await $.command.register({ name: 'pin', description: 'Pin topics from the last answer' })
    await $.command.register({ name: 'pin-start', description: 'Start working on a pinned item' })
    await $.command.register({ name: 'pin-done', description: 'Clear a pinned or current item' })
    await $.command.register({ name: 'pins', description: 'Open or close the pin board' })
    await load($, await $.session.id())
    return next(e)
  })

  // /clear and /branch move to a new session id: the board goes with it.
  on('session.load', async ($, e, next) => {
    const before = await read($, board)
    const result = await next(e)
    if (result.id === undefined) return result
    if (e.id === undefined) {
      await update($, board, () => before)
      await save($, before)
    } else {
      await load($, result.id)
    }
    return result
  }).catch(($, e, next) => next(e))

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    return {
      sections: [...r.sections, { id: 'pin-board:instructions', text: INSTRUCTIONS, scope: 'session' as const }],
    }
  })

  on('tool.run', { tool: PIN }, async ($, e) => {
    const wanted = (e as unknown as { items?: unknown }).items
    if (!Array.isArray(wanted) || !wanted.length) return { deny: 'Give at least one item.' }

    const answers = (await $.session.messages()) as readonly { role: string; text: string }[]
    const said = answers.filter(m => m.role === 'assistant' && m.text).map(m => m.text)

    const found: Omit<Item, 'id'>[] = []
    for (const w of wanted as Wanted[]) {
      const title = typeof w.title === 'string' ? w.title.trim() : ''
      const summary = typeof w.summary === 'string' ? w.summary.trim() : ''
      const passages = Array.isArray(w.passages) ? (w.passages as Passage[]) : []
      if (!title || !passages.length) return { deny: 'Each item needs a title and a passage.' }
      const parts: string[] = []
      for (const p of passages) {
        const part = slice(said, String(p.from ?? ''), String(p.to ?? ''))
        if (part === null) {
          return { deny: `Nothing was pinned. Passage for "${title}" not found or ambiguous: copy "from" and "to" exactly from your earlier answer, long enough to occur only once, and call again.` }
        }
        parts.push(part)
      }
      found.push({ title, summary, text: parts.join('\n\n'), isNow: false })
    }

    await change($, b => ({
      ...b,
      nextId: b.nextId + found.length,
      items: [...b.items, ...found.map((f, n) => ({ ...f, id: b.nextId + n }))],
    }))
    await show($)
    return { result: `Pinned: ${found.map(f => f.title).join(', ')}.` }
  }).catch(() => ({ deny: 'pin-board: could not pin.' }))

  on('tool.run', { tool: MOVE }, async ($, e) => {
    const a = e as unknown as { action?: unknown; item?: unknown }
    const isWork = a.action === 'work'
    if (!isWork && a.action !== 'done') return { deny: 'action must be work or done.' }
    const { items } = await read($, board)
    const pool = isWork ? items.filter(i => !i.isNow) : items
    const hits = matching(items, String(a.item ?? ''))
    const [hit] = hits
    if (!hit || hits.length > 1) {
      return { result: `Nothing changed. Ask the user which one:\n${choices(hits.length ? hits : pool)}` }
    }
    if (isWork && hit.isNow) return { result: `"${hit.title}" is already Now.` }
    if (isWork) {
      await setNow($, hit.id, true)
      return { result: `Now working on "${hit.title}". Its pinned text:\n\n${hit.text}` }
    }
    await remove($, hit.id)
    return { result: `Removed "${hit.title}".` }
  }).catch(() => ({ deny: 'pin-board: could not update the board.' }))

  on('command.run', { command: 'pin' }, async ($, e) => {
    const topics = e.args.trim()
    if (!topics) return { text: 'Usage: /pin <topics>, for example /pin b and c' }
    const text = `Pin these topics from your earlier answer to my pin board: ${topics}`
    // A command.run hook may not submit itself; a timer does it once the hook has returned.
    $.clock.after(0, () => void $.prompt.submit({ text }))
    return { text: `Pinning: ${topics}` }
  })

  on('command.run', { command: 'pins' }, async $ => {
    const { items, undo } = await read($, board)
    if (!items.length && !undo) return { text: 'Nothing pinned.' }
    const isShowing = (await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)
    if (isShowing) await $.ui.close({ id: PANE })
    else await show($)
    return { text: isShowing ? 'Pin board closed.' : 'Pin board opened.' }
  })

  on('command.run', { command: 'pin-start' }, async ($, e) => {
    const { items } = await read($, board)
    const hits = matching(items, e.args)
    const [hit] = hits
    if (!hit || hits.length > 1) {
      return { text: `Which one?\n${choices(hits.length ? hits : items.filter(i => !i.isNow))}` }
    }
    if (hit.isNow) return { text: `Already Now: ${hit.title}` }
    await setNow($, hit.id, true)
    $.clock.after(0, () => void $.prompt.submit({ text: workPrompt(hit) }))
    return { text: `Working on: ${hit.title}` }
  })

  on('command.run', { command: 'pin-done' }, async ($, e) => {
    const { items } = await read($, board)
    const hits = matching(items, e.args)
    const [hit] = hits
    if (!hit || hits.length > 1) return { text: `Which one?\n${choices(hits.length ? hits : items)}` }
    await remove($, hit.id)
    return { text: `Cleared: ${hit.title}` }
  })

  // The pin count shares the status line's row, so it goes into that line's text.
  // This site takes no Button: /pins opens and closes the pane.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const count = (await read($, board)).items.length
    if (!count) return next(e)
    const text = withPins(e.props.text, count, e.props.columns)
    return next({ ...e, props: { ...e.props, text } })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const b = await read($, board)
    const expanded = await read($, open)

    const row = (i: Item) => (
      <Box key={`item-${i.id}`} flexDirection="column" marginTop={1}>
        <Text bold>{`${i.id}. ${i.title}`}</Text>
        <Text dimColor>{i.summary}</Text>
        {expanded.includes(i.id) ? <Text>{i.text}</Text> : null}
        <Box key={`acts-${i.id}`} gap="sm">
          <Button
            key={`show-${i.id}`}
            label={expanded.includes(i.id) ? 'Hide' : 'Show'}
            onPress={async () => {
              await update($, open, ids => (ids.includes(i.id) ? ids.filter(x => x !== i.id) : [...ids, i.id]))
            }}
          />
          {i.isNow ? (
            <Button key={`done-${i.id}`} label="Done" onPress={async () => void (await remove($, i.id))} />
          ) : (
            <Button
              key={`work-${i.id}`}
              label="Work on this"
              onPress={async () => {
                await setNow($, i.id, true)
                void $.prompt.submit({ text: workPrompt(i) })
              }}
            />
          )}
          {i.isNow ? (
            <Button key={`back-${i.id}`} label="Put back" onPress={async () => void (await setNow($, i.id, false))} />
          ) : (
            <Button key={`unpin-${i.id}`} label="Unpin" onPress={async () => void (await remove($, i.id))} />
          )}
        </Box>
      </Box>
    )

    const now = b.items.filter(i => i.isNow)
    const pinned = b.items.filter(i => !i.isNow)

    return (
      <Box flexDirection="column">
        {now.length ? <Text bold color="suggestion">Now</Text> : null}
        {now.map(row)}
        {pinned.length ? (
          <Box key="pinned-head" marginTop={now.length ? 1 : 0}>
            <Text bold color="suggestion">Pinned</Text>
          </Box>
        ) : null}
        {pinned.map(row)}
        {b.items.length === 0 ? <Text dimColor>Nothing pinned.</Text> : null}
        {b.undo ? (
          <Box key="undo-row" marginTop={1}>
            <Button key="undo" label={`Undo: ${b.undo.title}`} onPress={async () => void (await restore($))} />
          </Box>
        ) : null}
      </Box>
    )
  })
}
