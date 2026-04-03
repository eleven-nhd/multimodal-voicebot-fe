import { useCallback, useEffect, useRef, useState } from 'react'

interface UseVoiceRecorderResult {
  isRecording: boolean
  hasMicrophonePermission: boolean | null
  recordedBlob: Blob | null
  startRecording: () => Promise<void>
  stopRecording: () => Promise<Blob | null>
  resetRecording: () => void
}

function resolvePreferredMimeType(): string {
  const candidates = ['audio/webm', 'audio/ogg', 'audio/mp4']
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? ''
}

export function useVoiceRecorder(): UseVoiceRecorderResult {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])

  const [isRecording, setIsRecording] = useState(false)
  const [hasMicrophonePermission, setHasMicrophonePermission] = useState<boolean | null>(null)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      mediaRecorderRef.current = null
    }
  }, [])

  const resetRecording = useCallback(() => {
    setRecordedBlob(null)
  }, [])

  const startRecording = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    setHasMicrophonePermission(true)
    streamRef.current = stream

    const mimeType = resolvePreferredMimeType()
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream)

    chunksRef.current = []

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data.size > 0) {
        chunksRef.current.push(event.data)
      }
    }

    recorder.start()
    mediaRecorderRef.current = recorder
    setIsRecording(true)
  }, [])

  const stopRecording = useCallback(async () => {
    const recorder = mediaRecorderRef.current
    if (!recorder || recorder.state === 'inactive') {
      return null
    }

    const mimeType = recorder.mimeType || 'audio/webm'

    const blob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const completedBlob = new Blob(chunksRef.current, { type: mimeType })
        setRecordedBlob(completedBlob)
        setIsRecording(false)

        streamRef.current?.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        mediaRecorderRef.current = null

        resolve(completedBlob)
      }

      recorder.stop()
    })

    return blob
  }, [])

  return {
    isRecording,
    hasMicrophonePermission,
    recordedBlob,
    startRecording: async () => {
      try {
        await startRecording()
      } catch (error) {
        setHasMicrophonePermission(false)
        throw error
      }
    },
    stopRecording,
    resetRecording,
  }
}


