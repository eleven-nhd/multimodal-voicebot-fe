import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Speech from 'speak-tts'

interface UseTtsResult {
  speaking: boolean
  voices: SpeechSynthesisVoice[]
  speak: (text: string, preferredLang?: string) => Promise<void>
  cancel: () => void
  isSupported: boolean
}

interface SpeakData {
  voices?: SpeechSynthesisVoice[]
}

export function useTts(): UseTtsResult {
  const speechRef = useRef<Speech | null>(null)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [speaking, setSpeaking] = useState(false)

  const speechInstance = useMemo(() => {
    try {
      return new Speech()
    } catch {
      return null
    }
  }, [])

  const isSupported = useMemo(() => {
    if (!speechInstance) {
      return false
    }

    const instanceSupport =
      typeof (speechInstance as { hasBrowserSupport?: () => boolean }).hasBrowserSupport ===
      'function'
        ? (speechInstance as { hasBrowserSupport: () => boolean }).hasBrowserSupport()
        : null

    const staticSupport =
      typeof (Speech as unknown as { hasBrowserSupport?: () => boolean }).hasBrowserSupport ===
      'function'
        ? (Speech as unknown as { hasBrowserSupport: () => boolean }).hasBrowserSupport()
        : null

    return (
      (instanceSupport ?? staticSupport) ??
      (typeof window !== 'undefined' && 'speechSynthesis' in window)
    )
  }, [speechInstance])

  useEffect(() => {
    if (!speechInstance || !isSupported) {
      return
    }

    speechRef.current = speechInstance

    speechInstance
      .init({
        volume: 1,
        lang: 'vi-VN',
        rate: 1,
        pitch: 1,
        splitSentences: false,
      })
      .then((data: SpeakData) => {
        setVoices(data.voices ?? [])
      })
      .catch(() => {
        setVoices([])
      })

    return () => {
      speechInstance.cancel()
      speechRef.current = null
    }
  }, [isSupported, speechInstance])

  const cancel = useCallback(() => {
    speechRef.current?.cancel()
    setSpeaking(false)
  }, [])

  const voiceByLang = useMemo(() => {
    return new Map(voices.map((voice) => [voice.lang, voice]))
  }, [voices])

  const speak = useCallback(
    async (text: string, preferredLang = 'vi-VN') => {
      const speech = speechRef.current
      if (!speech || !text.trim()) {
        return
      }

      const targetVoice =
        voices.find((voice) => voice.lang.toLowerCase().startsWith(preferredLang.toLowerCase())) ??
        voiceByLang.get(preferredLang) ??
        voices[0]

      setSpeaking(true)

      try {
        await speech.speak({
          text,
          voice: targetVoice?.name,
          listeners: {
            onend: () => setSpeaking(false),
          },
        })
      } catch {
        setSpeaking(false)
      }
    },
    [voiceByLang, voices],
  )

  return {
    speaking,
    voices,
    speak,
    cancel,
    isSupported,
  }
}
