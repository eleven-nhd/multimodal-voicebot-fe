import { useEffect, useState } from 'react'
import { useTts } from './hooks/useTts'
import { useVoiceRecorder } from './hooks/useVoiceRecorder'
import { postVoiceChat } from './services/voiceApi'
import type { ChatVoiceResponse } from './types/voice'

function App() {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [latestResult, setLatestResult] = useState<ChatVoiceResponse | null>(null)
  const [autoSpeak, setAutoSpeak] = useState(true)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [textQuestion, setTextQuestion] = useState('')

  const {
    isRecording,
    hasMicrophonePermission,
    recordedBlob,
    startRecording,
    stopRecording,
    resetRecording,
  } = useVoiceRecorder()

  const { speak, cancel, speaking, voices, isSupported: ttsSupported } = useTts()

  useEffect(() => {
    if (!recordedBlob) {
      setPreviewUrl(null)
      return
    }

    const objectUrl = URL.createObjectURL(recordedBlob)
    setPreviewUrl(objectUrl)

    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [recordedBlob])

  const speakAnswer = async (text: string) => {
    if (!text.trim() || !ttsSupported) {
      return
    }

    await speak(text, 'vi')
  }

  const handleStartRecording = async () => {
    cancel()
    setError(null)
    resetRecording()

    try {
      await startRecording()
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  const handleStopAndSend = async () => {
    setError(null)

    try {
      const audioBlob = await stopRecording()
      if (!audioBlob) {
        return
      }

      setIsSubmitting(true)
      const result = await postVoiceChat({
        audioBlob,
        question: textQuestion.trim() || undefined,
      })
      setLatestResult(result)

      if (autoSpeak) {
        speakAnswer(result.answer)
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSendText = async () => {
    const question = textQuestion.trim()
    if (!question) {
      setError('Hay nhap cau hoi de gui.')
      return
    }

    setError(null)

    try {
      setIsSubmitting(true)
      const result = await postVoiceChat({ question })
      setLatestResult(result)

      if (autoSpeak) {
        speakAnswer(result.answer)
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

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
              Nhận ghi âm, đặt câu hỏi bằng giọng nói, hệ thống sẽ gọi API{' '}
              <code className="rounded bg-slate-900/80 px-2 py-1 text-xs text-cyan-200">
                /chat/voice
              </code>{' '}
              và đọc câu trả lời.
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
                  disabled={isSubmitting}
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

            <div className="flex flex-wrap gap-3">
              <button
                className="rounded-xl bg-cyan-400/90 px-5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={isRecording || isSubmitting}
                onClick={handleStartRecording}
                type="button"
              >
                {isRecording ? 'Đang ghi âm...' : 'Bắt đầu ghi âm'}
              </button>

              <button
                className="rounded-xl border border-cyan-300/40 bg-cyan-500/10 px-5 py-2 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!isRecording || isSubmitting}
                onClick={handleStopAndSend}
                type="button"
              >
                Dừng và gửi
              </button>

              <button
                className="rounded-xl border border-slate-500/40 bg-transparent px-5 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!speaking}
                onClick={cancel}
                type="button"
              >
                Dừng đọc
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
                <p className="mt-2 text-slate-100">{isRecording ? 'Dang ghi am' : 'Khong'}</p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Upload</p>
                <p className="mt-2 text-slate-100">
                  {isSubmitting ? 'Dang gui API...' : 'Ranh'}
                </p>
              </div>
              <div className="rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-sm">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">TTS</p>
                <p className="mt-2 text-slate-100">{speaking ? 'Đang đọc' : 'Dừng'}</p>
                <p className="mt-1 text-xs text-slate-400">Voices: {voices.length}</p>
              </div>
            </div>

            {previewUrl && !isSubmitting ? (
              <audio className="w-full" controls src={previewUrl} />
            ) : null}

            {error ? <p className="text-sm text-rose-400">{error}</p> : null}
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl border border-cyan-400/30 bg-slate-950/60 p-5">
              <p className="text-xs uppercase tracking-[0.3em] text-cyan-300/70">Session log</p>
              <div className="mt-4 space-y-4 text-sm text-slate-200">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Nội dung phản hồi</h2>
                  <p className="mt-2 text-slate-300">
                    {latestResult?.text ?? 'Chưa có dữ liệu ghi âm.'}
                  </p>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Câu trả lời</h2>
                  <p className="mt-2 text-slate-300">
                    {latestResult?.answer ?? 'Hãy đặt câu hỏi bằng giọng nói.'}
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
              onClick={() => latestResult?.answer && speakAnswer(latestResult.answer)}
              type="button"
              disabled={!latestResult?.answer || !ttsSupported}
            >
              Đọc lại câu trả lời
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
