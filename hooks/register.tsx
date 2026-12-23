import { atom, memberOf, read, update } from 'claude-code'
import type { EngineInterface, ModelEffort, Register } from 'claude-code'

import {
  hasHan,
  parsePrompt,
  parseReply,
  PROMPT_SYSTEM,
  promptRequest,
  REPLY_SYSTEM,
  replyRequest,
  splitBlocks,
  textId,
} from './text'

// What translates: the person's `model` and `effort` options.
type Translator = { model: string; effort: ModelEffort }

// Past this a prompt is mostly pasted material, which is sent as it is.
const MAX_AUTO_PROMPT = 6000

// One translation per reply, keyed by the reply's own text.
const replies = atom({ plugin: 'bilingual', key: 'replies' } as const, null)

// The last draft translated, so Alt+E also swaps it back and forth.
let draft: { chinese: string; english: string } | undefined
let isDraftRunning = false
// The replies being translated by this load of the module.
const running = new Set<string>()

async function toEnglish(
  $: EngineInterface,
  translator: Translator,
  text: string,
): Promise<string | undefined> {
  $.ui.status('正在翻译成英文…')

  try {
    const reply = await $.model.complete({
      model: translator.model,
      effort: translator.effort,
      system: PROMPT_SYSTEM,
      prompt: promptRequest(text),
      maxTokens: Math.min(32000, 1024 + text.length * 3),
      timeoutMs: 45_000,
    })

    return reply.isAnswered ? parsePrompt(text, reply.text) : undefined
  } catch {
    return undefined
  } finally {
    $.ui.status(undefined)
  }
}

/** Alt+E: Chinese draft to English, or back to what was typed. */
async function swapDraft($: EngineInterface, translator: Translator): Promise<void> {
  const { text } = await $.prompt.read()

  if (draft !== undefined && text === draft.english) {
    await $.prompt.fill({ text: draft.chinese })
    return
  }
  if (draft !== undefined && text === draft.chinese) {
    await $.prompt.fill({ text: draft.english })
    return
  }
  if (!hasHan(text)) {
    $.ui.toast(text.trim() === '' ? '输入框是空的' : '输入框里没有中文')
    return
  }
  if (isDraftRunning) return

  isDraftRunning = true
  const english = await toEnglish($, translator, text)
  isDraftRunning = false

  if (english === undefined) {
    $.ui.toast('翻译失败，输入框内容未改动')
    return
  }

  draft = { chinese: text, english }

  // Typed on meanwhile: what the person wrote since wins.
  if ((await $.prompt.read()).text !== text) {
    $.ui.toast('翻译期间输入有改动，未替换；请再按一次 Alt+E')
    return
  }

  await $.prompt.fill({ text: english })
}

/** Translates one reply, showing each block as it is done. */
async function translateReply(
  $: EngineInterface,
  translator: Translator,
  source: string,
): Promise<boolean> {
  const blocks = splitBlocks(source)
  const id = { requestId: textId(source) }

  if (!blocks.some(block => block.isTranslatable)) return false
  if (running.has(source)) return true

  running.add(source)
  await update($, memberOf(replies, id), () => ({
    source,
    status: 'running' as const,
    isVisible: true,
    blocks: {},
  }))

  let text = ''
  let isAnswered = false

  try {
    const stream = $.model.stream({
      model: translator.model,
      effort: translator.effort,
      system: REPLY_SYSTEM,
      prompt: replyRequest(blocks),
      maxTokens: Math.min(32000, 1024 + source.length * 2),
      timeoutMs: 180_000,
    })
    let finished = 0

    for await (const piece of stream) {
      text += piece.text
      const translated = parseReply(text)
      const count = Object.keys(translated).length

      if (count > finished) {
        finished = count
        await update($, memberOf(replies, id), now => now && { ...now, blocks: translated })
      }
    }

    isAnswered = (await stream.result).isAnswered
  } catch {
    isAnswered = false
  } finally {
    running.delete(source)
  }

  const translated = parseReply(text)
  const isWhole = blocks.every(
    (block, i) => !block.isTranslatable || translated[i] !== undefined,
  )
  const status = isAnswered && isWhole ? ('done' as const) : ('failed' as const)
  await update($, memberOf(replies, id), now => now && { ...now, status })

  return true
}

/** Alt+R and /tr: translates the latest reply, or shows or hides that. */
async function toggleReply($: EngineInterface, translator: Translator): Promise<string> {
  const messages = await $.session.messages({ last: 50 })
  const source = ('deny' in messages ? [] : messages)
    .filter(({ role, text }) => role === 'assistant' && text.trim() !== '')
    .at(-1)
    ?.text.trim()

  if (source === undefined) return '还没有可以翻译的回复'

  const id = { requestId: textId(source) }
  const now = await read($, memberOf(replies, id))

  if (now !== null && (now.status === 'done' || running.has(source))) {
    await update(
      $,
      memberOf(replies, id),
      kept => kept && { ...kept, isVisible: !kept.isVisible },
    )
    return now.isVisible ? '已收起译文' : '已显示译文'
  }

  return (await translateReply($, translator, source))
    ? '已翻译最新回复'
    : '最新回复里没有需要翻译的英文'
}

export const register: Register = (on, options) => {
  const translator: Translator = {
    model: String(options.model ?? 'haiku'),
    effort: (options.effort ?? 'low') as ModelEffort,
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'tr',
      description: '显示或收起最新回复的中文译文（Alt+R）',
      immediate: true,
    })

    return next(e)
  })

  // For the person alone: the translation never enters the conversation.
  on('command.run', { command: 'tr' }, async $ => ({
    text: await toggleReply($, translator),
    isTextDisplayOnly: true,
  }))

  // A key is held 50 ms at most, so both go on after the hook has answered.
  on('ui.key', { component: 'Prompt', key: 'e', meta: true }, $ => {
    void swapDraft($, translator)

    return {}
  })

  on('ui.key', { component: 'Prompt', key: 'r', meta: true }, $ => {
    void toggleReply($, translator).then(said => {
      if (said.includes('没有')) $.ui.toast(said)
    })

    return {}
  })

  on('prompt.submit', async ($, e, next) => {
    const isTyped = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    const isToTranslate =
      options.autoTranslatePrompt === true &&
      isTyped &&
      !e.command &&
      !e.isMeta &&
      hasHan(e.text) &&
      e.text !== draft?.english

    if (!isToTranslate) return next(e)

    if (e.text.length > MAX_AUTO_PROMPT) {
      $.ui.toast('内容较长，已按原文发送')
      return next(e)
    }

    const english = await toEnglish($, translator, e.text)

    if (english === undefined) {
      $.ui.toast('翻译失败，已按原文发送')
      return next(e)
    }

    return next({ ...e, text: english })
  })

  on('turn.complete', ($, e, next) => {
    const isFinalReply = e.agentId === undefined && e.reason === 'answer'

    if (options.autoTranslateReply === true && isFinalReply) {
      void translateReply($, translator, e.answer.trim())
    }

    return next(e)
  })

  // Only the drawing changes; the stored reply stays as the model wrote it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const source = e.props.text.trim()
    const id = { requestId: textId(source) }
    const translation = await read($, memberOf(replies, id))

    if (
      translation === null ||
      translation.source !== source ||
      !translation.isVisible ||
      e.props.isSummary
    ) {
      return next(e)
    }

    const { Box, Markdown, Text } = $.ui.resolve(e)
    const { status, blocks } = translation

    return (
      <Box flexDirection="row">
        <Text>{e.props.isFirstOfReply ? '● ' : '  '}</Text>
        <Box flexDirection="column" gap={1} flexGrow={1} flexShrink={1}>
          {splitBlocks(source).map((block, i) => {
            const translated = blocks[i]

            return (
              <Box flexDirection="column">
                <Markdown text={block.text} />
                {translated !== undefined && <Markdown text={translated} dimColor />}
              </Box>
            )
          })}
          {status === 'running' && <Text dimColor>正在翻译…</Text>}
          {status === 'failed' && (
            <Text color="error">翻译没有完成，按 Alt+R 重试</Text>
          )}
        </Box>
      </Box>
    )
  })
}
