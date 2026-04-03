export interface Citation {
  source?: string | null
  doc_id?: string | null
  chunk_index?: number | null
}

export interface ChatVoiceResponse {
  text: string
  answer: string
  citations: Citation[]
}

export interface ChatVoiceRequest {
  audioBlob?: Blob | null
  question?: string | null
}
