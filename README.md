# Fio

**Fio** turns a WhatsApp chat export (`.zip`) into a searchable timeline. It transcribes voice messages when you ask, and exports an evidence package that anyone can open from a pen drive.

Everything runs in the browser. The chat, the audio and the images are never uploaded anywhere. The only download is the speech-recognition model, fetched once from Hugging Face and then cached by the browser.

> 🇧🇷 [Leia em português](#português)

## What it does

- **Opens any WhatsApp export.** It reads Android and iPhone layouts, 12h and 24h clocks, day/month and month/day dates, and Portuguese, English and Spanish exports. Media from the `.zip` shows inline: voice messages, images, stickers, video and documents.
- **Shows the timeline.** Messages are grouped by day and every message shows its line number in the original `.txt`. Repeated spam can be grouped ("repeated 104×").
- **Search and filters.** Search ignores accents and covers text, names, file names and transcripts. You can step through matches or show matches only, and filter by person, type (text, audio, images and video, deleted) and date range. You can also highlight one person.
- **Transcribes on request.** Whisper runs locally with [transformers.js](https://github.com/huggingface/transformers.js). It uses WebGPU when the computer has a GPU and WebAssembly otherwise. You can transcribe one voice message or every one in a selection. A person can correct a transcript or mark it as reviewed, and the report says which transcripts were checked.
- **Transcribes a single voice message.** Drop or pick one audio file (`.opus`, `.m4a`, `.mp3`…) instead of a chat export to transcribe just that. On Android, install Fio from Chrome (⋮ › Add to Home screen) and it appears in WhatsApp's share sheet: long-press a voice message › Share › Fio. Every transcript has a **Copy** button.
- **Exports an evidence package.** Mark a range with ⟦ and ⟧ and export a folder containing:
  - `1 - ABRIR ESTE ARQUIVO - Relatorio.html`: one self-contained file with every message in the range, embedded media, transcripts, search and filters. It works offline in any browser.
  - `2 - LEIA-ME.txt`: how to open it, in plain language.
  - `3 - Transcricoes.txt`: all transcripts as plain text.
  - `arquivos_originais/`: the untouched files from the export, the full chat `.txt`, and `verificacao_SHA256.txt` checksums so anyone can confirm nothing was altered.

## Limits worth knowing

- WhatsApp exports do not include reactions, polls or view-once media.
- Automatic transcripts make mistakes, especially with slang, short clips and noise. Always listen to the audio, and use **Correct** or **Mark as correct** before sharing.
- "Sent by" is who posted the message. A forwarded voice note may be someone else's voice.
- Transcripts live in memory. Closing the tab loses them, so export the package first.
- The **Accurate** model (`whisper-large-v3-turbo`, about 800 MB) needs WebGPU. On a computer without a GPU, use **Balanced**.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # parser tests
npm run build    # static site in dist/
```

`dist/` is a static site. Host it anywhere: any static host, GitHub Pages, Netlify, Vercel or a school intranet. `public/.htaccess` sets the right MIME types and caching on Apache hosts. `.github/workflows/ci.yml` runs the tests and the build on every push and pull request. It needs to be served over `http(s)://` because browsers block web workers on `file://`. The exported report is the exception: it opens straight from disk.

## How it's built

| File | Job |
| --- | --- |
| `src/parser.ts` | WhatsApp `.txt` parser (formats, markers, multi-line messages) |
| `src/zip.ts` | Reads the `.zip`, finds the chat log, maps media files |
| `src/audio.ts` | Decodes audio to 16 kHz mono, with an Opus fallback for Safari |
| `src/whisper.worker.ts` | Whisper in a Web Worker (transformers.js) |
| `src/report.ts` | Builds the self-contained HTML report |
| `src/exportPackage.ts` | Builds the zipped folder with originals and SHA-256 checksums |
| `src/App.tsx` | Interface |
| `src/share.ts` | Single-audio mode: file detection, share-sheet pickup, clipboard |
| `public/sw.js`, `public/manifest.webmanifest` | Installable app and Android share target (no offline cache) |
| `src/i18n.ts` | Portuguese and English strings |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Export formats from other phone languages are the most useful contribution. Please send them as **made-up** sample lines, never real chats.

## License

MIT. See [LICENSE](LICENSE).

---

## Português

**Fio** transforma a exportação de uma conversa do WhatsApp (`.zip`) em uma linha do tempo pesquisável. Ele transcreve os áudios quando você pede e gera um pacote de evidências que qualquer pessoa abre direto de um pen drive.

Tudo roda no navegador. A conversa, os áudios e as imagens não são enviados para lugar nenhum. O único download é o modelo de reconhecimento de voz, baixado uma vez do Hugging Face e guardado pelo navegador.

**Como usar**

1. No WhatsApp, exporte a conversa com mídia.
   - Android: ⋮ › Mais › Exportar conversa.
   - iPhone: nome do grupo › Exportar conversa.
2. Abra o Fio e solte o `.zip`.
3. Busque, filtre e use ⟦ e ⟧ para marcar o trecho.
4. Clique em **Transcrever** em um áudio, ou transcreva todos os áudios do trecho. Ouça cada um e corrija se precisar.
5. **Exportar pacote** gera uma pasta pronta para pen drive. É só abrir `1 - ABRIR ESTE ARQUIVO - Relatorio.html`.

**Só um áudio:** solte ou escolha um único arquivo de áudio (`.opus`, `.m4a`, `.mp3`…) para transcrever só ele. No Android, instale o Fio pelo Chrome (⋮ › Adicionar à tela inicial) e ele aparece no menu Compartilhar do WhatsApp: toque e segure o áudio › Compartilhar › Fio. Toda transcrição tem o botão **Copiar**.

**Cuidados**

- A exportação do WhatsApp não traz reações nem mensagens de visualização única.
- A transcrição automática erra. Sempre ouça o áudio.
- "Enviado por" indica quem postou a mensagem, não necessariamente quem fala.
- Guarde o `.zip` original exportado do WhatsApp sem alterações.
