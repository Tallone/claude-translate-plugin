import { describe, expect, test } from 'claude-code/testing'

import { parsePrompt, parseReply, replyRequest, splitBlocks, textId } from './text'

const REPLY = [
  'The bug is in `parse()`.',
  '```ts\nconst a = 1\n\nconst b = 2\n```',
  '- First item\n- Second item',
].join('\n\n')

const USAGE = {
  input_tokens: 1,
  output_tokens: 1,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
}

const message = (text: string) =>
  ({
    plugin: 'bilingual',
    component: 'AssistantMessage',
    requestId: 'message-1',
    surface: 'terminal',
    props: { text, isFirstOfReply: true },
  }) as const

const TR = {
  command: 'tr',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 100 },
} as const

describe('text', () => {
  test('code is kept out of what is translated', () => {
    const blocks = splitBlocks(REPLY)

    expect(blocks.map(block => block.isTranslatable)).toEqual([true, false, true])
    expect(blocks.map(block => block.text).join('\n\n')).toBe(REPLY)
    expect(replyRequest(blocks)).not.toContain('const a')
  })

  test('what is nested in a list stays with the list', () => {
    const list = '1. Run it:\n\n   ```sh\n   make\n\n   make test\n   ```\n\n   Then wait.\n2. Done now'

    expect(splitBlocks(`${list}\n\nThe end.`).map(block => block.text)).toEqual([
      list,
      'The end.',
    ])
  })

  test('a heading is a block, and Chinese is left alone', () => {
    const blocks = splitBlocks('## The title\nSome text.\n\n已经是中文了，见 README。')

    expect(blocks.map(block => block.text)).toEqual([
      '## The title',
      'Some text.',
      '已经是中文了，见 README。',
    ])
    expect(blocks.map(block => block.isTranslatable)).toEqual([true, true, false])
  })

  test('only finished blocks of a streaming reply count', () => {
    expect(parseReply('<block id="0">\n一\n</block>\n<block id="2">\n二')).toEqual({
      '0': '一',
    })
  })

  test('a prompt that lost a paste is not used', () => {
    const source = '看看 [Pasted text #1 +20 lines]'

    expect(parsePrompt(source, 'Look at this')).toBeUndefined()
    expect(parsePrompt(source, 'See [Pasted text #1 +20 lines]')).toBe(
      'See [Pasted text #1 +20 lines]',
    )
  })

  test('ids differ by text', () => {
    expect(textId('a')).not.toBe(textId('b'))
  })
})

test(
  'a prompt whose translation failed is sent as it was typed',
  { options: { autoTranslatePrompt: true } },
  async ($, on) => {
    let sent = ''
    let said = ''
    on('ui.status', () => ({ value: undefined }))
    on('ui.toast', (_, e) => {
      said = String(e.text)
      return { value: undefined }
    })
    on('model.complete', () => ({
      value: { isAnswered: false, reason: 'aborted', usage: USAGE },
    }))
    on('prompt.submit', (_, e) => {
      sent = e.text
      return { text: e.text }
    })

    await $.prompt.submit({
      text: '你好世界',
      wait: false,
      origin: { kind: 'composer' },
    })
    expect(sent).toBe('你好世界')
    expect(said).toContain('翻译失败')
  },
)

for (const isOn of [true, false]) {
  test(
    `a Chinese prompt is ${isOn ? 'translated' : 'sent as it is'} on Enter`,
    { options: { autoTranslatePrompt: isOn } },
    async ($, on) => {
      let sent = ''
      on('ui.status', () => ({ value: undefined }))
      on('model.complete', () => ({
        value: { isAnswered: true, text: 'Run the tests', usage: USAGE },
      }))
      on('prompt.submit', (_, e) => {
        sent = e.text
        return { text: e.text }
      })

      await $.prompt.submit({
        text: '运行测试',
        wait: false,
        origin: { kind: 'composer' },
      })
      expect(sent).toBe(isOn ? 'Run the tests' : '运行测试')
    },
  )
}

for (const [options, expected] of [
  [{}, { model: 'haiku', effort: 'low' }],
  [{ model: 'sonnet', effort: 'medium' }, { model: 'sonnet', effort: 'medium' }],
] as const) {
  test(
    `translates with ${expected.model} at ${expected.effort} effort`,
    { options: { autoTranslatePrompt: true, ...options } },
    async ($, on) => {
      let asked: unknown
      on('ui.status', () => ({ value: undefined }))
      on('model.complete', (_, e) => {
        asked = { model: e.model, effort: e.effort }
        return { value: { isAnswered: true, text: 'Run the tests', usage: USAGE } }
      })
      on('prompt.submit', (_, e) => ({ text: e.text }))

      await $.prompt.submit({
        text: '运行测试',
        wait: false,
        origin: { kind: 'composer' },
      })
      expect(asked).toEqual(expected)
    },
  )
}

test('/tr draws the translation under each block, then hides it', async ($, on) => {
  on('session.messages', () => ({
    value: [{ role: 'assistant', text: REPLY, toolUses: [] }],
  }))
  on('model.complete', () => ({
    value: {
      isAnswered: true,
      text: '<block id="0">\n问题在 `parse()`。\n</block>\n<block id="2">\n- 第一项\n- 第二项\n</block>',
      usage: USAGE,
    },
  }))

  const ui = await $.ui.mount(message(REPLY))
  const drawn = async () =>
    (await ui.findAll({ type: 'Markdown' })).map(element => element.text)

  await $.command.run(TR)
  expect(await drawn()).toEqual([
    'The bug is in `parse()`.',
    '问题在 `parse()`。',
    '```ts\nconst a = 1\n\nconst b = 2\n```',
    '- First item\n- Second item',
    '- 第一项\n- 第二项',
  ])

  await $.command.run(TR)
  expect(await drawn()).not.toContain('问题在 `parse()`。')
  await ui.unmount()
})
