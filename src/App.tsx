import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Input,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd'
import {
  AudioOutlined, BorderOutlined,
  CheckCircleOutlined, DeleteOutlined,
  LoadingOutlined, SendOutlined,
  SoundOutlined, StopOutlined,
  WifiOutlined,
} from '@ant-design/icons'
import './App.css'
import { useTts } from './hooks/useTts'
import { useVoiceChatWs } from './hooks/useVoiceChatWs'
import { postVoiceChat } from './services/voiceApi'
import type { ChatVoiceResponse } from './types/voice'
import robotImage from './assets/robot.png'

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
    error: wsError,
    lastResult,
    startStreaming,
    stopStreaming,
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
      setLocalError('Hãy nhập câu hỏi để gửi.')
      return
    }

    setLocalError(null)
    clearError()
    setIsSubmittingText(true)

    try {
      if (isRecording) {
        try {
          await stopStreaming()
        } catch (err) {
          setLocalError(getErrorMessage(err))
          return
        }
      }

      // Text question uses HTTP because WS endpoint only accepts start/end control and audio chunks.
      try {
        const result = await postVoiceChat({ question })
        setLatestResult(result)
        setTextQuestion('')
      } catch (err) {
        setLocalError(getErrorMessage(err))
      }
    } finally {
      setIsSubmittingText(false)
    }
  }

  const isBusy = isSubmittingText || status === 'connecting'
  const activeError = localError ?? wsError
  const hasBackendAudio = Boolean(latestResult?.audio_base64?.trim())

  const phaseStatus =
    streamPhase === 'transcribing'
      ? { text: 'Đang nhận transcript', className: 'is-busy' }
      : streamPhase === 'answering'
        ? { text: 'Đang sinh câu trả lời', className: 'is-busy' }
        : { text: 'Chờ stream', className: '' }

  const wsStatusClass =
    status === 'connecting' ? 'status-tag is-busy' : isConnected ? 'status-tag is-on' : 'status-tag'
  const micStatusClass = isRecording ? 'status-tag is-busy' : 'status-tag'
  const audioStatusClass = speaking || isAudioPlaying ? 'status-tag is-on' : 'status-tag'

  return (
    <main className="app-shell">
      <div className="app-backdrop" />

      <section className="glass-panel app-container">
        <Typography.Title level={3} className="app-title">
          Voicebot tư vấn tài chính
        </Typography.Title>

        <Row gutter={[16, 16]} align="middle">
          <Col xs={24} md={16} lg={17}>
            <Card className="app-card">
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Input.TextArea
                    className="app-input"
                    rows={4}
                    placeholder="Nhập câu hỏi hoặc chọn ghi âm..."
                    value={textQuestion}
                    onChange={(event) => setTextQuestion(event.target.value)}
                />

                <Space wrap>
                  <Button icon={<SendOutlined/>} className="app-btn app-btn-primary" onClick={handleSendText} disabled={isBusy}>
                    Gửi câu hỏi
                  </Button>
                  <Button icon={<DeleteOutlined/>} className="app-btn app-btn-danger" onClick={() => setTextQuestion('')} disabled={!textQuestion}>
                    Xóa
                  </Button>
                  <Button
                    className="app-btn app-btn-primary"
                    icon={<AudioOutlined />}
                    onClick={handleStartRecording}
                    disabled={isRecording || isBusy}
                  >
                    {isRecording ? 'Đang stream...' : 'Bắt đầu stream'}
                  </Button>
                  <Button icon={<BorderOutlined/>} className="app-btn app-btn-danger" onClick={handleStopStreaming} disabled={!isRecording || isBusy}>
                    Dừng stream
                  </Button>
                  <Button icon={<StopOutlined/>} className="app-btn" onClick={cancel} disabled={!speaking}>
                    Dừng đọc
                  </Button>
                  <Button icon={<StopOutlined/>} className="app-btn" onClick={stopResponseAudio} disabled={!isAudioPlaying}>
                    Dừng audio
                  </Button>
                </Space>

                <Select
                  className="app-select"
                  value={selectedMicId || undefined}
                  onChange={(value) => setSelectedMicId(value)}
                  disabled={isRecording || isBusy || microphones.length === 0}
                  placeholder="Chọn microphone"
                  style={{ width: '100%' }}
                  options={microphones.map((mic) => ({ value: mic.deviceId, label: mic.label }))}
                  notFoundContent="Không tìm thấy microphone"
                />

                <Space align="center" size="small">
                  <Switch checked={autoSpeak} onChange={setAutoSpeak} disabled={!ttsSupported} />
                  <Typography.Text className="app-muted-text">Tự động đọc kết quả bằng TTS</Typography.Text>
                </Space>

                <Space wrap size={[8, 8]}>
                  <Tag icon={status === 'connecting' ? <LoadingOutlined /> : <WifiOutlined />} className={wsStatusClass}>
                    WS
                  </Tag>
                  <Tag icon={isRecording ? <LoadingOutlined /> : <AudioOutlined />} className={micStatusClass}>
                    Mic
                  </Tag>
                  <Tag icon={<SoundOutlined />} className={audioStatusClass}>
                    Audio
                  </Tag>
                  <Tag icon={<CheckCircleOutlined />} className={`status-tag ${phaseStatus.className}`.trim()}>
                    {phaseStatus.text}
                  </Tag>
                </Space>
              </Space>
            </Card>
          </Col>
          <Col xs={24} md={16} lg={7}>
            <div className="flex flex-col items-center justify-center gap-3">
              <img
                  src={robotImage}
                  alt="Virtual robot assistant"
                  className="robot-image"
              />
            </div>
          </Col>
        </Row>

        {activeError ? <Alert type="error" showIcon message={activeError} /> : null}

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}>
            <Card title={<p className="app-card-title">Nội dung phản hồi</p>} className="app-card">
              <Typography.Paragraph className="app-muted-text app-no-margin">
                {latestResult?.text ?? 'Chưa có dữ liệu hồi đáp.'}
              </Typography.Paragraph>
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card
              title={<p className="app-card-title">Câu trả lời</p>}
              extra={<Tag className="status-tag">{audioPlaybackInfo ?? `Voices: ${voices.length}`}</Tag>}
              className="app-card"
            >
              <Typography.Paragraph className="app-muted-text">
                {latestResult?.answer ?? 'Hãy đặt câu hỏi bằng giọng nói hoặc text.'}
              </Typography.Paragraph>
              <Button
                className="app-btn app-btn-primary"
                block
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
                disabled={!latestResult?.answer && !hasBackendAudio}
              >
                Phát lại audio/TTS
              </Button>
            </Card>
          </Col>
        </Row>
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
