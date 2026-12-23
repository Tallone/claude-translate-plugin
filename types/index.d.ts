/** The Chinese translation of one reply, drawn between its paragraphs. */
export type Translation = {
  /** The reply it translates, trimmed. */
  source: string
  status: 'running' | 'done' | 'failed'
  isVisible: boolean
  /** The translated text by block index; a block not translated has no entry. */
  blocks: Record<string, string>
}

declare module 'claude-code' {
  interface PluginState {
    bilingual: { replies: StateFamily<Translation | null> }
  }
}
