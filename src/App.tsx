import { useCallback, useEffect, useRef, useState } from 'react'
import { useTts } from './hooks/useTts'
import { useVoiceChatWs } from './hooks/useVoiceChatWs'
import { postVoiceChat } from './services/voiceApi'
import type { ChatVoiceResponse } from './types/voice'

interface AudioInputDevice {
  deviceId: string
  label: string
}

function App() {
  const [isSubmittingText, setIsSubmittingText] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [latestResult, setLatestResult] = useState<ChatVoiceResponse | null>(null)
  const [autoSpeak, setAutoSpeak] = useState(true)
  const [textQuestion, setTextQuestion] = useState('')
  const [microphones, setMicrophones] = useState<AudioInputDevice[]>([])
  const [selectedMicId, setSelectedMicId] = useState('')
  const [audioPlaybackInfo, setAudioPlaybackInfo] = useState<string | null>(null)
  const [isAudioPlaying, setIsAudioPlaying] = useState(false)
  const responseAudioRef = useRef<HTMLAudioElement | null>(null)
  const lastAutoPlayKeyRef = useRef('')

  const {
    status,
    streamPhase,
    isConnected,
    isRecording,
    hasMicrophonePermission,
    error: wsError,
    lastResult,
    startStreaming,
    stopStreaming,
    sendText,
    clearError,
  } = useVoiceChatWs()

  const { speak, cancel, speaking, voices, isSupported: ttsSupported } = useTts()

  const refreshMicrophones = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return
    }

    const devices = await navigator.mediaDevices.enumerateDevices()
    const inputs = devices
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Microphone ${index + 1}`,
      }))

    setMicrophones(inputs)
    setSelectedMicId((previous) => {
      if (previous && inputs.some((mic) => mic.deviceId === previous)) {
        return previous
      }

      return inputs[0]?.deviceId ?? ''
    })
  }, [])

  useEffect(() => {
    void refreshMicrophones()

    const mediaDevices = navigator.mediaDevices
    if (!mediaDevices?.addEventListener) {
      return
    }

    const handleDeviceChange = () => {
      void refreshMicrophones()
    }

    mediaDevices.addEventListener('devicechange', handleDeviceChange)

    return () => {
      mediaDevices.removeEventListener('devicechange', handleDeviceChange)
    }
  }, [refreshMicrophones])

  useEffect(() => {
    setLatestResult(lastResult)
  }, [lastResult])

  const stopResponseAudio = useCallback(() => {
    const player = responseAudioRef.current
    if (!player) {
      return
    }

    player.pause()
    player.currentTime = 0
    responseAudioRef.current = null
    setIsAudioPlaying(false)
  }, [])

  useEffect(() => {
    return () => {
      stopResponseAudio()
    }
  }, [stopResponseAudio])

  const playBackendAudio = useCallback(
    async (result: ChatVoiceResponse): Promise<boolean> => {
      const audioBase64 = result.audio_base64?.trim()
      if (!audioBase64) {
        return false
      }

      const mimeType = result.audio_mime_type?.trim() || 'audio/webm'
      const src = audioBase64.startsWith('data:')
        ? audioBase64
        : `data:${mimeType};base64,${audioBase64}`

      cancel()
      stopResponseAudio()

      const player = new Audio(src)
      player.preload = 'auto'
      player.onplay = () => setIsAudioPlaying(true)
      player.onended = () => {
        setIsAudioPlaying(false)
        responseAudioRef.current = null
      }
      player.onerror = () => {
        setIsAudioPlaying(false)
        responseAudioRef.current = null
      }

      responseAudioRef.current = player
      await player.play()
      setAudioPlaybackInfo(result.audio_filename || `Backend audio (${mimeType})`)
      return true
    },
    [cancel, stopResponseAudio],
  )

  const speakAnswer = useCallback(
    async (text: string) => {
      if (!text.trim() || !ttsSupported) {
        return
      }

      await speak(text, 'vi')
    },
    [speak, ttsSupported],
  )

  useEffect(() => {
    if (!autoSpeak || !latestResult) {
      return
    }

    const autoPlayKey = [
      latestResult.audio_filename,
      latestResult.audio_mime_type,
      latestResult.audio_base64?.length,
      latestResult.answer,
    ].join('|')

    if (!autoPlayKey || autoPlayKey === lastAutoPlayKeyRef.current) {
      return
    }

    lastAutoPlayKeyRef.current = autoPlayKey

    void (async () => {
      try {
        const playedAudio = await playBackendAudio(latestResult)
        if (!playedAudio && latestResult.answer) {
          await speakAnswer(latestResult.answer)
          setAudioPlaybackInfo('Fallback TTS')
        }
      } catch {
        if (latestResult.answer) {
          await speakAnswer(latestResult.answer)
          setAudioPlaybackInfo('Fallback TTS')
        }
      }
    })()
  }, [autoSpeak, latestResult, playBackendAudio, speakAnswer])

  const handleStartRecording = async () => {
    stopResponseAudio()
    cancel()
    setLocalError(null)
    clearError()

    try {
      await startStreaming({ deviceId: selectedMicId || undefined })
      void refreshMicrophones()
    } catch (err) {
      setLocalError(getErrorMessage(err))
    }
  }

  const handleStopStreaming = async () => {
    setLocalError(null)
    clearError()

    try {
      await stopStreaming()
    } catch (err) {
      setLocalError(getErrorMessage(err))
    }
  }

  const handleSendText = async () => {
    const question = textQuestion.trim()
    if (!question) {
      setLocalError('Hay nhap cau hoi de gui.')
      return
    }

    setLocalError(null)
    clearError()

    try {
      await sendText(question)
      setTextQuestion('')
    } catch {
      // Fallback to HTTP text request when WebSocket text send is unavailable.
      try {
        setIsSubmittingText(true)
        const result = await postVoiceChat({ question })
        setLatestResult(result)
      } catch (err) {
        setLocalError(getErrorMessage(err))
      } finally {
        setIsSubmittingText(false)
      }
    } finally {
      setIsSubmittingText(false)
    }
  }

  const isBusy = isSubmittingText || status === 'connecting'
  const activeError = localError ?? wsError
  const phaseLabel =
    streamPhase === 'transcribing'
      ? 'Dang nhan transcript'
      : streamPhase === 'answering'
        ? 'Dang sinh cau tra loi'
        : 'Cho stream'
  const hasBackendAudio = Boolean(latestResult?.audio_base64?.trim())

  return (
    <main className="relative min-h-screen px-6 py-10">
      <div className="pointer-events-none absolute inset-0 bg-radial-glow opacity-80" />

      <section className="glass-panel relative mx-auto flex w-full max-w-4xl flex-col gap-8 rounded-3xl px-8 py-10 backdrop-blur">
        <header className="flex flex-wrap items-center gap-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-cyan-400/40 bg-slate-950/80 shadow-glow">
            <span className="text-3xl">🤖</span>
          </div>
          <div className="flex-1">
            <p className="text-sm uppercase tracking-[0.4em] text-cyan-300/70">virtual voicebot</p>
            <h1 className="mt-2 text-3xl font-semibold text-slate-100 md:text-4xl">
              Financial Voicebot
            </h1>
            <p className="mt-3 text-sm text-slate-300/90 md:text-base">
              Stream âm thanh realtime qua websocket{' '}
              <code className="rounded bg-slate-900/80 px-2 py-1 text-xs text-cyan-200">
                /chat/voice/ws
              </code>{' '}
              và đọc câu trả lời. Nếu websocket lỗi, gửi text sẽ tự fallback sang API HTTP.
            </p>
          </div>
          <div className="flex flex-col gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.6)]" />
              Neural core online
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.6)]" />
              Audio relay active
            </div>
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-5">
            <div className="rounded-2xl border border-cyan-400/20 bg-slate-950/50 p-4">
              <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Text input</p>
              <textarea
                className="mt-3 min-h-[120px] w-full resize-none rounded-xl border border-cyan-300/30 bg-slate-950/80 p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-300 focus:outline-none"
                placeholder="Nhap cau hoi neu khong can ghi am..."
                value={textQuestion}
                onChange={(event) => setTextQuestion(event.target.value)}
              />
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  className="rounded-xl bg-cyan-400/90 px-5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isBusy}
                  onClick={handleSendText}
                  type="button"
                >
                  Gửi câu hỏi
                </button>
                <button
                  className="rounded-xl border border-slate-500/40 bg-transparent px-5 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!textQuestion}
                  onClick={() => setTextQuestion('')}
                  type="button"
                >
                  Xóa
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-cyan-400/20 bg-slate-950/50 p-4">
              <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Microphone input</p>
              <select
                className="mt-3 w-full rounded-xl border border-cyan-300/30 bg-slate-950/80 p-3 text-sm text-slate-100 focus:border-cyan-300 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                value={selectedMicId}
                onChange={(event) => setSelectedMicId(event.target.value)}
                disabled={isRecording || isBusy || microphones.length === 0}
              >
                {microphones.length === 0 ? <option value="">Khong tim thay microphone</option> : null}
                {microphones.map((mic) => (
                  <option key={mic.deviceId} value={mic.deviceId}>
                    {mic.label}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-slate-400">
                Chon micro can stream, he thong se fallback ve mac dinh neu thiet bi khong kha dung.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                className="rounded-xl bg-cyan-400/90 px-5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={isRecording || isBusy}
                onClick={handleStartRecording}
                type="button"
              >
                {isRecording ? 'Dang stream...' : 'Bat dau stream'}
              </button>

              <button
                className="rounded-xl border border-cyan-300/40 bg-cyan-500/10 px-5 py-2 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!isRecording || isBusy}
                onClick={handleStopStreaming}
                type="button"
              >
                Dung stream
              </button>

              <button
                className="rounded-xl border border-slate-500/40 bg-transparent px-5 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!speaking}
                onClick={cancel}
                type="button"
              >
                Dừng đọc
              </button>

              <button
                className="rounded-xl border border-slate-500/40 bg-transparent px-5 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!isAudioPlaying}
                onClick={stopResponseAudio}
                type="button"
              >
                Dung audio
              </button>
            </div>

            <label className="flex items-center gap-3 text-sm text-slate-300">
              <input
                checked={autoSpeak}
                onChange={(event) => setAutoSpeak(event.target.checked)}
                type="checkbox"
                disabled={!ttsSupported}
                className="h-4 w-4 rounded border border-cyan-400/50 bg-slate-950 text-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
              />
              Tự động đọc kết quả bằng TTS
            </label>

            {!ttsSupported ? (
              <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100">
                Trình duyệt không hỗ trợ TTS. Bạn vẫn có thể đọc câu trả lời ở bên phải.
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Microphone</p>
                <p className="mt-2 text-slate-100">
                  {hasMicrophonePermission === null
                    ? 'Chưa cấp quyền'
                    : hasMicrophonePermission
                      ? 'Sẵn sàng'
                      : 'Từ chối quyền'}
                </p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Recording</p>
                <p className="mt-2 text-slate-100">{isRecording ? 'Dang stream mic' : 'Dung'}</p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Voice phase</p>
                <p className="mt-2 text-slate-100">{phaseLabel}</p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">WebSocket</p>
                <p className="mt-2 text-slate-100">
                  {status === 'connecting'
                    ? 'Dang ket noi...'
                    : isConnected
                      ? 'Da ket noi'
                      : 'Chua ket noi'}
                </p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">TTS</p>
                <p className="mt-2 text-slate-100">{speaking ? 'Đang đọc' : 'Dừng'}</p>
                <p className="mt-1 text-xs text-slate-400">Voices: {voices.length}</p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Audio response</p>
                <p className="mt-2 text-slate-100">
                  {isAudioPlaying ? 'Dang phat audio backend' : hasBackendAudio ? 'San sang phat' : 'Chua co'}
                </p>
                <p className="mt-1 text-xs text-slate-400">{audioPlaybackInfo ?? 'Khong co thong tin file'}</p>
              </div>
            </div>

            {activeError ? <p className="text-sm text-rose-400">{activeError}</p> : null}
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl border border-cyan-400/30 bg-slate-950/60 p-5">
              <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Session log</p>
              <div className="mt-4 space-y-4 text-sm text-slate-200">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Nội dung phản hồi</h2>
                  <p className="mt-2 text-slate-300">
                    {latestResult?.text ?? 'Chua co du lieu hoi dap.'}
                  </p>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Câu trả lời</h2>
                  <p className="mt-2 text-slate-300">
                    {latestResult?.answer ?? 'Hay dat cau hoi bang giong noi hoac text.'}
                  </p>
                </div>
              </div>
            </div>

            {!ttsSupported ? (
              <div className="rounded-2xl border border-cyan-400/30 bg-slate-950/60 p-5">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Text response</p>
                <textarea
                  className="mt-4 min-h-[160px] w-full resize-none rounded-xl border border-cyan-300/30 bg-slate-950/80 p-3 text-sm text-slate-100"
                  readOnly
                  value={latestResult?.answer ?? ''}
                  placeholder="Câu trả lời sẽ hiển thị ở bên phải."
                />
              </div>
            ) : null}

            <button
              className="w-full rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-4 py-3 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => {
                if (!latestResult) {
                  return
                }

                void (async () => {
                  try {
                    const playedAudio = await playBackendAudio(latestResult)
                    if (!playedAudio && latestResult.answer) {
                      await speakAnswer(latestResult.answer)
                      setAudioPlaybackInfo('Fallback TTS')
                    }
                  } catch {
                    if (latestResult.answer) {
                      await speakAnswer(latestResult.answer)
                      setAudioPlaybackInfo('Fallback TTS')
                    }
                  }
                })()
              }}
              type="button"
              disabled={!latestResult?.answer && !hasBackendAudio}
            >
              Phat lai audio/tts
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return 'Da co loi khong xac dinh xay ra.'
}

export default App
