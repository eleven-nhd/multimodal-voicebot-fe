declare module 'speak-tts' {
  export interface SpeechListeners {
    onend?: () => void
    onstart?: () => void
    onresume?: () => void
    onboundary?: () => void
  }

  export interface SpeechInitConfig {
    volume?: number
    lang?: string
    rate?: number
    pitch?: number
    splitSentences?: boolean
  }

  export interface SpeechInitResult {
    voices?: SpeechSynthesisVoice[]
  }

  export interface SpeechSpeakConfig {
    text: string
    voice?: string
    listeners?: SpeechListeners
  }

  export default class Speech {
    static hasBrowserSupport?: () => boolean
    hasBrowserSupport?: () => boolean
    init(config?: SpeechInitConfig): Promise<SpeechInitResult>
    speak(config: SpeechSpeakConfig): Promise<void>
    cancel(): void
  }
}
