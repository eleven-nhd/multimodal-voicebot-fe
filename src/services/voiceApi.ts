import type { ChatVoiceResponse, ChatVoiceRequest } from '../types/voice'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000'

export async function postVoiceChat(request: ChatVoiceRequest): Promise<ChatVoiceResponse> {
  if (!request.audioBlob && !request.question) {
    throw new Error('Hay cung cap audio hoac cau hoi de gui.')
  }

  const formData = new FormData()

  if (request.audioBlob) {
    formData.append(
      'file',
      request.audioBlob,
      `recording.${getExtension(request.audioBlob.type)}`,
    )
  }

  if (request.question) {
    formData.append('question', request.question)
  }

  const response = await fetch(`${API_BASE_URL}/chat/voice`, {
    method: 'POST',
    body: formData,
  })

  if (!response.ok) {
    const message = await extractErrorMessage(response)
    throw new Error(message)
  }

  const payload = (await response.json()) as ChatVoiceResponse
  return {
    text: payload.text,
    answer: payload.answer,
    citations: payload.citations ?? [],
    audio_base64: payload.audio_base64 ?? null,
    audio_mime_type: payload.audio_mime_type ?? null,
    audio_filename: payload.audio_filename ?? null,
  }
}

function getExtension(mimeType: string): string {
  if (mimeType.includes('webm')) {
    return 'webm'
  }

  if (mimeType.includes('ogg')) {
    return 'ogg'
  }

  if (mimeType.includes('mpeg')) {
    return 'mp3'
  }

  return 'wav'
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: unknown }

    if (typeof data.detail === 'string') {
      return data.detail
    }

    return `API error ${response.status}`
  } catch {
    return `API error ${response.status}`
  }
}
