import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { BandStatus, Report } from '../types'

const PLUGIN = 'status-band'

const last = atom({ plugin: 'status-band', key: 'last' } as const, null)
const draft = atom({ plugin: 'status-band', key: 'draft' } as const, null)
const started = atom({ plugin: 'status-band', key: 'started' } as const, false)

type Phase = 'idle' | 'working' | BandStatus

// Bar colors: background / contrasting text. Hex, so they hold on any theme.
const BAR: Record<Phase, { label: string; bg: string; fg: string }> = {
  idle: { label: 'IDLE', bg: '#e6e6e6', fg: '#1a1a1a' },
  working: { label: 'IN PROGRESS', bg: '#f2c230', fg: '#1a1a1a' },
  done: { label: 'COMPLETED', bg: '#3fb950', fg: '#0b1f10' },
  blocked: { label: 'NEEDS INPUT', bg: '#1f6feb', fg: '#ffffff' },
  failed: { label: 'FAILED', bg: '#da3633', fg: '#ffffff' },
}

const INSTRUCTIONS = `# Status band
The user sees a status band fed by one tag line. End every reply with this as its very last line, and do not call any report tool:
[band: <task, 2-5 words> | <done|blocked|failed> | <ask 1> ; <ask 2>]
- done: nothing left to do. blocked: not done, you need the user's input to continue. failed: you could not complete it.
- Asks are short numbered decisions, separated by " ; ". Three kinds. Yes/no: end the ask with "(y/n)", e.g. "Continue with task 2 (y/n)". Choice: list lettered options inline, e.g. "Select solution for task 3: (a) cache (b) queue (c) skip". Open question: plain text with neither marker, e.g. "Provide your requirements for task 4"; the user answers in free text. The band turns the first two into a "[y/n]" or "[a/b/c]" hint itself, so never write the brackets. Leave them empty if none. Never put "]" or ";" inside a field.
- The user may answer by number, e.g. "1 yes 2 do this instead". Their message reaches you already expanded with each ask's text.`

const TAG = /\[band:\s*([^|\]]*?)\s*\|\s*(done|blocked|failed)\s*\|([^\]]*)\]/gi

function parseTag(text: string): Report | null {
  let m: RegExpExecArray | null
  let found: RegExpExecArray | null = null
  TAG.lastIndex = 0
  while ((m = TAG.exec(text)) !== null) found = m
  if (!found) return null
  const asks = (found[3] ?? '')
    .split(';')
    .map(s => s.trim())
    .filter(Boolean)
  return { task: found[1]?.trim() || 'Task', status: found[2]!.toLowerCase() as BandStatus, asks }
}

// y/n only: letters a/b/c are choices, so they pass through for the model to match against the ask's options.
const SHORT: Record<string, string> = { y: 'yes', yes: 'yes', n: 'no', no: 'no' }

// "1 yes 2 do this instead" → "1 (ask): yes; 2 (ask): do this instead". Null when the text is not numbered answers.
function expand(text: string, asks: readonly string[]): string | null {
  const t = text.trim()
  if (!/^\d{1,2}[\s.):]/.test(t)) return null
  const marks: { n: number; at: number; end: number }[] = []
  const re = /(^|[\s,;])(\d{1,2})[.):]?(?=\s|$)/g
  let m: RegExpExecArray | null
  let prev = 0
  while ((m = re.exec(t)) !== null) {
    const n = Number(m[2])
    // A marker counts only if it names a later ask than the one before it: "3 files" inside an answer stays text.
    if (n > prev && n <= asks.length) {
      marks.push({ n, at: m.index + m[1]!.length, end: m.index + m[0].length })
      prev = n
    }
  }
  if (!marks.length || marks[0]!.at !== 0) return null
  const out: string[] = []
  marks.forEach((mk, i) => {
    const body = t
      .slice(mk.end, i + 1 < marks.length ? marks[i + 1]!.at : t.length)
      .trim()
      .replace(/[,;]+$/, '')
      .trim()
    if (!body) return
    const word = SHORT[body.toLowerCase()] ?? body
    out.push(`${mk.n} (${splitAsk(asks[mk.n - 1]!).text}): ${word}`)
  })
  return out.length ? `Answers to your asks: ${out.join('; ')}` : null
}

// An ask's display text and how to answer it. Three kinds:
//   ends with "(y/n)"           → text without the marker, hint [y/n]
//   lists "(a) ... (b) ..."     → text as is, hint [a/b/...]
//   neither                     → open question, no hint
function splitAsk(ask: string): { text: string; hint: string } {
  if (/\s*\(y\/n\)\s*$/i.test(ask)) return { text: ask.replace(/\s*\(y\/n\)\s*$/i, ''), hint: '[y/n]' }
  const letters = [...ask.matchAll(/\(([a-z])\)/gi)].map(m => m[1]!.toLowerCase())
  return { text: ask, hint: letters.length >= 2 ? `[${letters.join('/')}]` : '' }
}

function brief(text: string): string {
  const words = text.trim().split(/\s+/)
  return words.length > 6 ? `${words.slice(0, 6).join(' ')}…` : text.trim()
}

export const register: Register = on => {
  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    return {
      sections: [...r.sections, { id: `${PLUGIN}:instructions`, text: INSTRUCTIONS, scope: 'session' as const }],
    }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta) return next(e)
    const prev = await read($, last)
    const expanded = prev && prev.asks.length ? expand(e.text, prev.asks) : null
    await update($, started, () => true)
    await update($, draft, () => (expanded ? 'Answering your asks' : brief(e.text)))
    return next(expanded ? { ...e, text: expanded } : e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId) return r

    const tag = parseTag(r.text)
    if (tag) {
      await update($, last, () => tag)
    } else {
      const d = await read($, draft)
      const status: BandStatus = e.reason === 'error' ? 'failed' : e.reason === 'aborted' ? 'blocked' : 'done'
      await update($, last, () => ({
        task: d ?? 'Task',
        status,
        asks: [],
        note: e.reason === 'aborted' ? 'Interrupted' : "Reply carried no [band:] tag",
      }))
    }
    await update($, draft, () => null)
    return r
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const r = await read($, last)
    const d = await read($, draft)
    const isStarted = await read($, started)

    const { Box, Text } = $.ui.resolve(e)
    const working = e.props.isWorking
    const phase: Phase = working ? 'working' : r ? r.status : isStarted ? 'done' : 'idle'
    const bar = BAR[phase]

    // One blank line above and below the 1-line colored bar; its text is left-aligned with the body below.
    const bar$ = (
      <Box flexDirection="column" width="100%">
        <Box height={1} />
        <Box width="100%" height={1} backgroundColor={bar.bg} justifyContent="flex-start" paddingX={1}>
          <Text bold color={bar.fg} backgroundColor={bar.bg}>{bar.label}</Text>
        </Box>
        <Box height={1} />
      </Box>
    )

    if (!r && !d) return bar$

    const task = working ? (d ?? r?.task ?? '') : (r?.task ?? d ?? '')
    const asks = working ? [] : (r?.asks ?? [])
    const note = !working ? r?.note : undefined
    const narrow = e.props.bodyColumns < 80
    const rows = Math.max(2 + (note ? 1 : 0), 1 + asks.length)
    const divider = narrow ? (
      <Box width="100%" overflow="hidden">
        <Text color="subtle" wrap="clip">{'─'.repeat(500)}</Text>
      </Box>
    ) : (
      <Box flexShrink={0}>
        <Text color="subtle">{Array(rows).fill('│').join('\n')}</Text>
      </Box>
    )

    return (
      <Box flexDirection="column" width="100%">
        {bar$}
        <Box flexDirection={narrow ? 'column' : 'row'} columnGap={2} paddingX={1} paddingY="xs">
          <Box flexDirection="column" flexShrink={1}>
            <Text bold color="suggestion" dimColor={working}>Task</Text>
            <Text dimColor={working} wrap="truncate-end">{task}</Text>
            {note ? <Text dimColor>{note}</Text> : null}
          </Box>
          {divider}
          <Box flexDirection="column" flexShrink={1}>
            <Text bold color="suggestion" dimColor={working}>Decision</Text>
            {asks.length === 0 ? (
              <Text dimColor>—</Text>
            ) : (
              asks.map((a, i) => {
                const { text, hint } = splitAsk(a)
                return (
                  <Text key={`a${i}`} dimColor={working} wrap="wrap">
                    {i + 1}. {text}{hint ? ' ' : ''}<Text color="suggestion">{hint}</Text>
                  </Text>
                )
              })
            )}
          </Box>
        </Box>
      </Box>
    )
  })
}
