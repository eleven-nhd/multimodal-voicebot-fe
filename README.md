# Financial Voicebot Frontend

Frontend React + Vite cho chatbot tu van tai chinh bang giọng noi.

Luong chinh:
- Ghi am microphone tren browser
- Gui file audio len API `POST /chat/voice`
- Nhan ket qua `{ text, answer, citations }`
- Dung thu vien `speak-tts` de doc `answer` thanh giọng noi (TTS)

## API can tuong thich

App duoc xay dung de lam viec voi backend co cac endpoint:
- `POST /asr/transcribe`
- `POST /llm/answer`
- `POST /chat/voice`

Frontend hien tai goi truc tiep endpoint hop nhat: `POST /chat/voice`.

## Cau hinh moi truong

Tao file `.env` (hoac `.env.local`) trong thu muc goc:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

Neu khong khai bao, app mac dinh dung `http://127.0.0.1:8000`.

## Chay du an

```bash
npm install
npm run dev
```

Mo `http://localhost:5173`, cap quyen microphone, bam:
1. `Bat dau ghi am`
2. `Dung va gui`
3. Nghe cau tra loi duoc TTS doc tu dong (neu bat tuy chon)

## Scripts

```bash
npm run dev
npm run build
npm run preview
npm run lint
```
