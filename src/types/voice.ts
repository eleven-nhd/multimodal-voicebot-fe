export interface Citation {
  source?: string | null
  doc_id?: string | null
  chunk_index?: number | null
}

export interface ChatVoiceResponse {
  text: string
  answer: string
  citations: Citation[]
  audio_base64: string | null
  audio_mime_type: string | null
  audio_filename: string | null
}

export interface ChatVoiceRequest {
  audioBlob?: Blob | null
  question?: string | null
}
