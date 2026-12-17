# AI UX Research Agent

A prototype UX research analysis tool. Upload interview/survey files, run an AI analysis pass, review synthesized insights, and ask an AI research agent follow-up questions — backed by Azure OpenAI or a local Ollama/LM Studio model.

## Setup

1. `npm install`
2. Choose one AI provider in `.env.local`.

   **OpenAI** — use your own API key server-side:
   ```env
   AI_PROVIDER=openai
   OPENAI_API_KEY=your-openai-api-key
   OPENAI_CHAT_MODEL=gpt-4o-mini
   OPENAI_TRANSCRIPTION_MODEL=gpt-4o-mini-transcribe
   # OPENAI_BASE_URL=https://api.openai.com/v1
   ```
   Analysis, score extraction, summaries, and Q&A use the configured chat model. Do not commit the API key or expose it in browser code.

   **Local Ollama** — install and start Ollama, then download a model in PowerShell:
   ```powershell
   ollama pull qwen3:8b
   ```
   Add:
   ```env
   AI_PROVIDER=ollama
   OLLAMA_BASE_URL=http://127.0.0.1:11434/v1
   OLLAMA_MODEL=qwen3:8b
   ```
   Change `OLLAMA_MODEL` to a model available on your computer. Smaller models need less memory, but can produce less detailed findings. With this provider selected, analysis, score extraction, hypothesis extraction, summaries, and Q&A run through Ollama on your machine, without sending those prompts to Azure OpenAI.

   **Local LM Studio** — in LM Studio, download a chat/instruct model, load it, and start the local server from the Developer tab. The default server port is `1234`. Add:
   ```env
   AI_PROVIDER=lmstudio
   LMSTUDIO_BASE_URL=http://127.0.0.1:1234/v1
   LMSTUDIO_MODEL=your-model-identifier
   ```
   Use the model identifier shown by LM Studio's server/model list. If API authentication is enabled on the server, set `LMSTUDIO_API_KEY` as well. With this provider selected, analysis, score extraction, hypothesis extraction, summaries, and Q&A use the local model instead of Azure OpenAI.

   **Azure OpenAI** — keep the API key server-side; do not put it in browser code or commit it:
   ```
   AI_PROVIDER=azure
   AZURE_OPENAI_ENDPOINT=https://af-ad-dev-sea.cognitiveservices.azure.com/openai/responses?api-version=2025-04-01-preview
   AZURE_OPENAI_API_KEY=your-rotated-key
   AZURE_OPENAI_CHAT_DEPLOYMENT=your-chat-deployment-name
   AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT=your-audio-transcription-deployment-name
   ```
   The endpoint can be the Responses API URL from Azure or just the resource endpoint. If the URL includes `api-version`, the app reads it automatically. Set `AZURE_OPENAI_API_VERSION` separately only when it is not included in the endpoint URL. AI analysis, hypothesis extraction, summaries, and Q&A use the configured chat deployment.
   Audio transcription requires a separate Azure deployment for a diarization-capable transcription model. Set its exact deployment name in `AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT`; if Azure requires a different API version for transcription, set `AZURE_OPENAI_TRANSCRIPTION_API_VERSION`. Audio is converted into two-minute chunks, transcribed with speaker labels, and joined into a timestamped transcript. Keep both deployment settings and the API key server-side.
3. Restart the dev server after changing `.env.local`.
4. `npm run dev` and open [http://localhost:3000](http://localhost:3000)

PDF/text extraction and structured spreadsheet parsing run locally. Audio transcription uses `OPENAI_TRANSCRIPTION_MODEL` with the OpenAI provider, or the configured Azure audio-transcription deployment with Azure. Selecting Ollama or LM Studio replaces text generation while continuing to use Azure transcription.
When `BLOB_READ_WRITE_TOKEN` is not set, uploaded originals are stored locally in `.local-uploads`. Set a Vercel Blob token to use Blob storage instead.

## Flow

1. **Dashboard** (`/`) — the sample project card, click "Analyse Research".
2. **Upload** (`/upload`) — add audio recordings, `.txt`/`.docx` transcripts, PDFs, or `.csv`/Excel files.
3. **AI Analysis** (`/analysis`) — the agent reads the documents and identifies themes and pain points.
4. **Insights** (`/insights`) — top themes and pain points from the analysis. The uploaded SDIS study workbook also has a manual synthesis with SUS scores; download it as Markdown or use Print / Save as PDF in the browser.
5. **Ask the Agent** (`/ask`) — ask free-form questions about the research.

Uploaded file records, analysis, and chat history are held in memory for the life of the server process by default. Without a Blob token, original uploads are stored in `.local-uploads`, but their records are cleared when the server restarts. On serverless deploys (e.g. Vercel), set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to back the store with a Turso (SQLite) database instead, since in-memory state isn't reliably shared across serverless function invocations.
