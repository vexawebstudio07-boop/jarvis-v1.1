# VEXA JARVIS — Netlify Two-Way Voice Deployment

## Environment Variables (Netlify Site Settings -> Environment variables)
- `GEMINI_API_KEY` (required, or `SARVAM_API_KEY`)
- `ELEVENLABS_API_KEY` (optional, for natural cloud voice; falls back to browser SpeechSynthesis if omitted)
- `ELEVENLABS_VOICE_ID` (optional, required only if `ELEVENLABS_API_KEY` is set)

Never place secret keys in `index.html` or client-side code.
v1.1
