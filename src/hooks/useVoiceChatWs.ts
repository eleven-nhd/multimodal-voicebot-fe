import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatVoiceResponse } from '../types/voice'

const DEFAULT_WS_URL = 'ws://127.0.0.1:8000/chat/voice/ws'
const DEFAULT_TIMESLICE_MS = 400

type VoiceWsStatus = 'idle' | 'connecting' | 'connected' | 'recording' | 'error'
type VoiceStreamPhase = 'idle' | 'transcribing' | 'answering'

interface VoiceWsMessage {
  raw: string
  parsed?: unknown
}

interface UseVoiceChatWsOptions {
  wsUrl?: string
  chunkMs?: number
  onResult?: (result: ChatVoiceResponse) => void
  onMessage?: (message: VoiceWsMessage) => void
}

interface StartStreamingOptions {
  deviceId?: string | null
}

type StreamControlEvent = 'start' | 'end'
type UnknownRecord = Record<string, unknown>

interface UseVoiceChatWsResult {
  status: VoiceWsStatus
  streamPhase: VoiceStreamPhase
  isConnected: boolean
  isRecording: boolean
  hasMicrophonePermission: boolean | null
  error: string | null
  lastResult: ChatVoiceResponse | null
  connect: () => Promise<void>
  disconnect: () => void
  startStreaming: (options?: StartStreamingOptions) => Promise<void>
  stopStreaming: () => Promise<void>
  sendText: (question: string) => Promise<void>
  clearError: () => void
}

const PREFERRED_VI_MIME_TYPE = 'audio/webm;codecs=opus'

function isChatVoiceResponse(payload: unknown): payload is ChatVoiceResponse {
  if (!payload || typeof payload !== 'object') {
    return false
  }

  const maybe = payload as Partial<ChatVoiceResponse>
  return typeof maybe.text === 'string' && typeof maybe.answer === 'string'
}

function isObject(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null
}

function readString(payload: UnknownRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = payload[key]
    if (typeof value === 'string') {
      return value
    }
  }

  return undefined
}

function readBoolean(payload: UnknownRecord, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = payload[key]
    if (typeof value === 'boolean') {
      return value
    }
  }

  return undefined
}

function readCitations(payload: UnknownRecord): ChatVoiceResponse['citations'] | undefined {
  const value = payload.citations
  return Array.isArray(value) ? (value as ChatVoiceResponse['citations']) : undefined
}

function getPayloadRoot(parsed: unknown): UnknownRecord | null {
  if (!isObject(parsed)) {
    return null
  }

  if (isObject(parsed.data)) {
    return parsed.data
  }

  return parsed
}

function mergeStreamResult(
  parsed: unknown,
  previous: ChatVoiceResponse | null,
): ChatVoiceResponse | null {
  if (typeof parsed === 'string') {
    const chunk = parsed.trim()
    if (!chunk) {
      return null
    }

    return {
      text: previous?.text ?? '',
      answer: `${previous?.answer ?? ''}${chunk}`,
      citations: previous?.citations ?? [],
      audio_base64: previous?.audio_base64 ?? null,
      audio_mime_type: previous?.audio_mime_type ?? null,
      audio_filename: previous?.audio_filename ?? null,
    }
  }

  const payload = getPayloadRoot(parsed)
  if (!payload) {
    return null
  }

  if (isChatVoiceResponse(payload)) {
    return {
      text: payload.text,
      answer: payload.answer,
      citations: payload.citations ?? [],
      audio_base64: payload.audio_base64 ?? null,
      audio_mime_type: payload.audio_mime_type ?? null,
      audio_filename: payload.audio_filename ?? null,
    }
  }

  const textSnapshot = readString(payload, ['text', 'question', 'transcript', 'asr_text', 'user_text'])
  const answerSnapshot = readString(payload, ['answer', 'response', 'llm_answer', 'assistant_text'])
  const textDelta = readString(payload, ['text_delta', 'question_delta', 'transcript_delta'])
  const answerDelta = readString(payload, ['answer_delta', 'response_delta', 'llm_answer_delta'])
  const audioBase64Snapshot = readString(payload, ['audio_base64'])
  const audioMimeSnapshot = readString(payload, ['audio_mime_type'])
  const audioFilenameSnapshot = readString(payload, ['audio_filename'])

  const nextText = textDelta
    ? `${previous?.text ?? ''}${textDelta}`
    : (textSnapshot ?? previous?.text ?? '')
  const nextAnswer = answerDelta
    ? `${previous?.answer ?? ''}${answerDelta}`
    : (answerSnapshot ?? previous?.answer ?? '')
  const nextCitations = readCitations(payload) ?? previous?.citations ?? []
  const nextAudioBase64 = audioBase64Snapshot ?? previous?.audio_base64 ?? null
  const nextAudioMime = audioMimeSnapshot ?? previous?.audio_mime_type ?? null
  const nextAudioFilename = audioFilenameSnapshot ?? previous?.audio_filename ?? null

  const hasStreamContent =
    textSnapshot !== undefined ||
    answerSnapshot !== undefined ||
    textDelta !== undefined ||
    answerDelta !== undefined ||
    readCitations(payload) !== undefined ||
    audioBase64Snapshot !== undefined ||
    audioMimeSnapshot !== undefined ||
    audioFilenameSnapshot !== undefined

  if (!hasStreamContent) {
    return null
  }

  return {
    text: nextText,
    answer: nextAnswer,
    citations: nextCitations,
    audio_base64: nextAudioBase64,
    audio_mime_type: nextAudioMime,
    audio_filename: nextAudioFilename,
  }
}

function inferStreamPhase(parsed: unknown, current: VoiceStreamPhase): VoiceStreamPhase {
  const payload = getPayloadRoot(parsed)
  if (!payload) {
    return current
  }

  const explicitPhase = readString(payload, ['phase', 'stage', 'state', 'event', 'type'])
  if (explicitPhase) {
    const normalized = explicitPhase.toLowerCase()

    if (
      normalized.includes('transcript') ||
      normalized.includes('asr') ||
      normalized.includes('listening') ||
      normalized.includes('transcrib')
    ) {
      return 'transcribing'
    }

    if (
      normalized.includes('answer') ||
      normalized.includes('response') ||
      normalized.includes('llm') ||
      normalized.includes('generate')
    ) {
      return 'answering'
    }
  }

  const hasTranscriptSignal =
    readString(payload, ['text_delta', 'question_delta', 'transcript_delta', 'transcript', 'asr_text']) !==
    undefined
  if (hasTranscriptSignal) {
    return 'transcribing'
  }

  const hasAnswerSignal =
    readString(payload, ['answer_delta', 'response_delta', 'llm_answer_delta', 'answer', 'response']) !==
    undefined
  if (hasAnswerSignal) {
    return 'answering'
  }

  return current
}

function isFinalStreamEvent(parsed: unknown): boolean {
  const payload = getPayloadRoot(parsed)
  if (!payload) {
    return false
  }

  const finalFlag = readBoolean(payload, ['final', 'is_final', 'done', 'completed'])
  if (finalFlag === true) {
    return true
  }

  const marker = readString(payload, ['event', 'type', 'phase', 'state', 'status'])
  if (!marker) {
    return false
  }

  const normalized = marker.toLowerCase()
  return (
    normalized.includes('final') ||
    normalized.includes('done') ||
    normalized.includes('complete') ||
    normalized.includes('completed')
  )
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return 'Da xay ra loi khong xac dinh.'
}

async function getAudioStream(preferredDeviceId?: string | null): Promise<MediaStream> {
  if (!preferredDeviceId) {
    return navigator.mediaDevices.getUserMedia({ audio: true })
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: preferredDeviceId } },
    })
  } catch {
    // Device may be unplugged or unavailable; fall back to system default input.
    return navigator.mediaDevices.getUserMedia({ audio: true })
  }
}

function sendStreamControlEvent(
  ws: WebSocket,
  event: StreamControlEvent,
): void {
  ws.send(JSON.stringify({ event }))
}

export function useVoiceChatWs(options?: UseVoiceChatWsOptions): UseVoiceChatWsResult {
  const wsUrl = options?.wsUrl ?? DEFAULT_WS_URL
  const chunkMs = options?.chunkMs ?? DEFAULT_TIMESLICE_MS

  const wsRef = useRef<WebSocket | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const connectPromiseRef = useRef<Promise<void> | null>(null)
  const isManualCloseRef = useRef(false)
  const isStoppingRef = useRef(false)
  const isAwaitingFinalRef = useRef(false)
  const shouldCloseAfterFinalRef = useRef(false)
  const stopFinalizeResolveRef = useRef<(() => void) | null>(null)
  const hasSentStartEventRef = useRef(false)
  const lastResultRef = useRef<ChatVoiceResponse | null>(null)

  const [status, setStatus] = useState<VoiceWsStatus>('idle')
  const [streamPhase, setStreamPhase] = useState<VoiceStreamPhase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [hasMicrophonePermission, setHasMicrophonePermission] = useState<boolean | null>(null)
  const [lastResult, setLastResult] = useState<ChatVoiceResponse | null>(null)

  const isConnected = status === 'connected' || status === 'recording'
  const isRecording = status === 'recording'

  const clearError = useCallback(() => {
    setError(null)
    if (status === 'error') {
      setStatus('idle')
    }
  }, [status])

  const cleanupStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  const closeSocket = useCallback((reason: string) => {
    const ws = wsRef.current
    if (!ws || ws.readyState >= WebSocket.CLOSING) {
      wsRef.current = null
      connectPromiseRef.current = null
      return
    }

    isManualCloseRef.current = true
    ws.close(1000, reason)
  }, [])

  const resolveStopFinalize = useCallback(() => {
    const resolve = stopFinalizeResolveRef.current
    if (!resolve) {
      return
    }

    stopFinalizeResolveRef.current = null
    resolve()
  }, [])

  const sendEndEventIfNeeded = useCallback((): boolean => {
    const currentWs = wsRef.current
    if (currentWs?.readyState !== WebSocket.OPEN || !hasSentStartEventRef.current) {
      return false
    }

    sendStreamControlEvent(currentWs, 'end')
    hasSentStartEventRef.current = false
    return true
  }, [])

  const connect = useCallback(async () => {
    const existing = wsRef.current
    if (existing?.readyState === WebSocket.OPEN) {
      return
    }

    if (connectPromiseRef.current) {
      return connectPromiseRef.current
    }

    setStatus('connecting')
    setError(null)
    isManualCloseRef.current = false

    connectPromiseRef.current = new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      wsRef.current = ws

      ws.onopen = () => {
        connectPromiseRef.current = null
        isStoppingRef.current = false
        setStatus((prev) => (prev === 'recording' ? 'recording' : 'connected'))
        resolve()
      }

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') {
          return
        }

        let parsed: unknown
        try {
          parsed = JSON.parse(event.data)
        } catch {
          parsed = undefined
        }

        options?.onMessage?.({ raw: event.data, parsed })

        const merged = mergeStreamResult(parsed, lastResultRef.current)
        if (merged) {
          setStreamPhase((prev) => inferStreamPhase(parsed, prev))
          lastResultRef.current = merged
          setLastResult(merged)
          options?.onResult?.(merged)
        }

        const isFinalMessage = isFinalStreamEvent(parsed)
        if (isAwaitingFinalRef.current && isFinalMessage) {
          isAwaitingFinalRef.current = false
          shouldCloseAfterFinalRef.current = false
          closeSocket('Stream finalized')
        }
      }

      ws.onerror = () => {
        const message = 'Khong the ket noi den voice websocket.'
        connectPromiseRef.current = null
        setStatus('error')
        setError(message)
        reject(new Error(message))
      }

      ws.onclose = () => {
        connectPromiseRef.current = null
        wsRef.current = null
        isStoppingRef.current = false
        isAwaitingFinalRef.current = false
        shouldCloseAfterFinalRef.current = false
        resolveStopFinalize()

        if (isManualCloseRef.current) {
          setStreamPhase('idle')
          setStatus('idle')
          return
        }

        if (mediaRecorderRef.current?.state === 'recording') {
          setStatus('error')
          setError('WebSocket bi dong trong luc dang stream audio.')
          return
        }

        setStatus('idle')
        setStreamPhase('idle')
      }
    })

    return connectPromiseRef.current
  }, [closeSocket, options, resolveStopFinalize, wsUrl])

  const disconnect = useCallback(() => {
    isStoppingRef.current = false
    isAwaitingFinalRef.current = false
    shouldCloseAfterFinalRef.current = false
    resolveStopFinalize()
    isManualCloseRef.current = true

    const recorder = mediaRecorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop()
    }
    mediaRecorderRef.current = null

    cleanupStream()

    const ws = wsRef.current
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      setStreamPhase('idle')
      setStatus('idle')
      return
    }

    closeSocket('Client disconnect')
  }, [cleanupStream, closeSocket, resolveStopFinalize])

  const sendText = useCallback(
    async (question: string) => {
      const normalizedQuestion = question.trim()
      if (!normalizedQuestion) {
        return
      }

      const seeded: ChatVoiceResponse = {
        text: normalizedQuestion,
        answer: '',
        citations: [],
        audio_base64: null,
        audio_mime_type: null,
        audio_filename: null,
      }
      setStreamPhase('answering')
      lastResultRef.current = seeded
      setLastResult(seeded)

      await connect()

      const ws = wsRef.current
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        throw new Error('WebSocket chua san sang de gui cau hoi.')
      }

      ws.send(JSON.stringify({ question: normalizedQuestion }))
    },
    [connect],
  )

  const startStreaming = useCallback(async (streamingOptions?: StartStreamingOptions) => {
    setError(null)
    isStoppingRef.current = false
    isAwaitingFinalRef.current = false
    shouldCloseAfterFinalRef.current = false
    resolveStopFinalize()
    setStreamPhase('transcribing')
    lastResultRef.current = null
    setLastResult(null)

    if (mediaRecorderRef.current?.state === 'recording') {
      return
    }

    await connect()

    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket khong san sang.')
    }

    try {
      const stream = await getAudioStream(streamingOptions?.deviceId)
      streamRef.current = stream
      setHasMicrophonePermission(true)

      const recorder = MediaRecorder.isTypeSupported(PREFERRED_VI_MIME_TYPE)
        ? new MediaRecorder(stream, { mimeType: PREFERRED_VI_MIME_TYPE })
        : new MediaRecorder(stream)

      sendStreamControlEvent(ws, 'start')
      hasSentStartEventRef.current = true

      recorder.ondataavailable = async (event: BlobEvent) => {
        if (event.data.size <= 0) {
          return
        }

        if (!hasSentStartEventRef.current) {
          return
        }

        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          return
        }

        try {
          const buffer = await event.data.arrayBuffer()
          wsRef.current.send(buffer)
        } catch (err) {
          setStatus('error')
          setError(toErrorMessage(err))
        }
      }

      recorder.onstop = () => {
        const sentEnd = sendEndEventIfNeeded()
        if (isStoppingRef.current && shouldCloseAfterFinalRef.current) {
          isAwaitingFinalRef.current = sentEnd
        }

        mediaRecorderRef.current = null
        cleanupStream()

        if (isAwaitingFinalRef.current) {
          setStreamPhase('answering')
          setStatus('connected')
          return
        }

        if (wsRef.current?.readyState === WebSocket.OPEN) {
          setStreamPhase('idle')
          setStatus('connected')
        } else {
          setStreamPhase('idle')
          setStatus('idle')
        }
      }

      recorder.onerror = (event: Event) => {
        setStatus('error')
        const recorderError = (event as Event & { error?: Error }).error
        setError(recorderError?.message ?? 'Recorder gap loi khi thu am.')
      }

      recorder.start(chunkMs)
      mediaRecorderRef.current = recorder
      setStatus('recording')
    } catch (err) {
      hasSentStartEventRef.current = false
      isAwaitingFinalRef.current = false
      shouldCloseAfterFinalRef.current = false
      setHasMicrophonePermission(false)
      setStatus('error')
      setStreamPhase('idle')
      setError(toErrorMessage(err))
      cleanupStream()
      resolveStopFinalize()
      throw err
    }
  }, [chunkMs, cleanupStream, connect, resolveStopFinalize, sendEndEventIfNeeded])

  const stopStreaming = useCallback(async () => {
    isStoppingRef.current = true
    shouldCloseAfterFinalRef.current = true
    isAwaitingFinalRef.current = false

    const waitForFinalize = new Promise<void>((resolve) => {
      stopFinalizeResolveRef.current = resolve
      window.setTimeout(() => {
        if (stopFinalizeResolveRef.current === resolve) {
          stopFinalizeResolveRef.current = null
          resolve()
        }
      }, 15000)
    })

    const recorder = mediaRecorderRef.current
    if (!recorder || recorder.state === 'inactive') {
      cleanupStream()
      isAwaitingFinalRef.current = sendEndEventIfNeeded()

      if (isAwaitingFinalRef.current) {
        setStreamPhase('answering')
        await waitForFinalize
      } else {
        closeSocket('Client stopped streaming')
      }

      setStreamPhase('idle')
      setStatus('idle')
      isStoppingRef.current = false
      shouldCloseAfterFinalRef.current = false
      return
    }

    await new Promise<void>((resolve) => {
      const previousOnStop = recorder.onstop
      recorder.onstop = (event: Event) => {
        if (typeof previousOnStop === 'function') {
          previousOnStop.call(recorder, event)
        }
        resolve()
      }

      recorder.stop()
    })

    if (isAwaitingFinalRef.current) {
      await waitForFinalize
    } else {
      closeSocket('Client stopped streaming')
    }

    setStreamPhase('idle')
    setStatus('idle')
    isStoppingRef.current = false
    shouldCloseAfterFinalRef.current = false
  }, [cleanupStream, closeSocket, sendEndEventIfNeeded])

  useEffect(() => {
    return () => {
      isManualCloseRef.current = true

      const recorder = mediaRecorderRef.current
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop()
      }
      mediaRecorderRef.current = null
      hasSentStartEventRef.current = false
      isAwaitingFinalRef.current = false
      shouldCloseAfterFinalRef.current = false
      resolveStopFinalize()
      setStreamPhase('idle')

      cleanupStream()

      const ws = wsRef.current
      if (ws && ws.readyState < WebSocket.CLOSING) {
        ws.close(1000, 'Component unmount')
      }
      wsRef.current = null
      connectPromiseRef.current = null
    }
  }, [cleanupStream, resolveStopFinalize])

  return {
    status,
    streamPhase,
    isConnected,
    isRecording,
    hasMicrophonePermission,
    error,
    lastResult,
    connect,
    disconnect,
    startStreaming,
    stopStreaming,
    sendText,
    clearError,
  }
}

