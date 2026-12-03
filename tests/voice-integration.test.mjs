import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

import healthHandler from "../netlify/functions/health.mjs";
import chatHandler from "../netlify/functions/chat.mjs";
import ttsHandler from "../netlify/functions/tts.mjs";

const htmlPath = path.resolve(__dirname, "../index.html");
const htmlContent = fs.readFileSync(htmlPath, "utf8");

test("1. Security: frontend contains zero hardcoded API keys or client-side secret storage", () => {
  assert.equal(/AIza[0-9A-Za-z_-]{20,}/.test(htmlContent), false);
  assert.equal(/sk_[0-9A-Za-z]{20,}/.test(htmlContent), false);
  assert.equal(/xi-api-key/.test(htmlContent), false);
  assert.equal(/generativelanguage\.googleapis\.com/.test(htmlContent), false);
  assert.equal(/api\.elevenlabs\.io/.test(htmlContent), false);
  assert.equal(htmlContent.includes("/.netlify/functions/chat"), true);
  assert.equal(htmlContent.includes("/.netlify/functions/tts"), true);
  assert.equal(htmlContent.includes("/.netlify/functions/health"), true);
});

test("2. Health endpoint reports configuration booleans without leaking secrets", async () => {
  const prevGem = process.env.GEMINI_API_KEY;
  const prevEl = process.env.ELEVENLABS_API_KEY;
  process.env.GEMINI_API_KEY = "test-secret-gem";
  delete process.env.ELEVENLABS_API_KEY;

  const res = await healthHandler(new Request("https://example.com/.netlify/functions/health"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.aiConfigured, true);
  assert.equal(body.provider, "gemini");
  assert.equal(body.ttsConfigured, false);
  assert.equal(JSON.stringify(body).includes("test-secret-gem"), false);

  if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = prevGem;
  if (prevEl !== undefined) process.env.ELEVENLABS_API_KEY = prevEl;
});

test("3. English & Tamil speech/text queries return AI responses via chat function", async () => {
  const prevGem = process.env.GEMINI_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-gem-key";

  const seenBodies = [];
  globalThis.fetch = async (_url, opts) => {
    const parsed = JSON.parse(opts.body);
    seenBodies.push(parsed);
    const lastUserText = parsed.contents[parsed.contents.length - 1].parts[0].text;
    const reply = /[\u0B80-\u0BFF]/.test(lastUserText)
      ? "வணக்கம் கிஷோர், நான் ஜார்விஸ். உங்களுக்கு எப்படி உதவலாம்?"
      : "Hello Kishore, all systems are online and ready.";
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  try {
    // English
    const resEn = await chatHandler(
      new Request("https://example.com/.netlify/functions/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello Jarvis", language: "en-IN", history: [] }),
      })
    );
    assert.equal(resEn.status, 200);
    const dataEn = await resEn.json();
    assert.equal(dataEn.reply, "Hello Kishore, all systems are online and ready.");

    // Tamil
    const resTa = await chatHandler(
      new Request("https://example.com/.netlify/functions/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "வணக்கம் ஜார்விஸ்", language: "ta-IN", history: [{ role: "user", text: "Hello Jarvis" }] }),
      })
    );
    assert.equal(resTa.status, 200);
    const dataTa = await resTa.json();
    assert.match(dataTa.reply, /வணக்கம்/);
    assert.equal(seenBodies[1].contents.length, 2);
  } finally {
    globalThis.fetch = origFetch;
    if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGem;
  }
});

test("4. API failure returns clear error JSON without crashing", async () => {
  const prevGem = process.env.GEMINI_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-gem-key";
  globalThis.fetch = async () => new Response("rate limit", { status: 429 });

  try {
    const res = await chatHandler(
      new Request("https://example.com/.netlify/functions/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Test failure" }),
      })
    );
    assert.equal(res.status, 429);
    const data = await res.json();
    assert.match(data.error, /rate limit/i);
  } finally {
    globalThis.fetch = origFetch;
    if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.ELEVENLABS_API_KEY;
  }
});

test("5. TTS endpoint signals browser fallback when ElevenLabs is unconfigured and streams audio when configured", async () => {
  const prevKey = process.env.ELEVENLABS_API_KEY;
  const prevVid = process.env.ELEVENLABS_VOICE_ID;
  const origFetch = globalThis.fetch;

  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_VOICE_ID;
  const resFallback = await ttsHandler(
    new Request("https://example.com/.netlify/functions/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello" }),
    })
  );
  assert.equal(resFallback.status, 501);
  const fbJson = await resFallback.json();
  assert.equal(fbJson.fallback, "browser");

  process.env.ELEVENLABS_API_KEY = "el-secret";
  process.env.ELEVENLABS_VOICE_ID = "voice-123";
  globalThis.fetch = async () =>
    new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
  try {
    const resAudio = await ttsHandler(
      new Request("https://example.com/.netlify/functions/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello Jarvis", language: "en-IN" }),
      })
    );
    assert.equal(resAudio.status, 200);
    assert.equal(resAudio.headers.get("Content-Type"), "audio/mpeg");
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    if (prevVid === undefined) delete process.env.ELEVENLABS_VOICE_ID;
    else process.env.ELEVENLABS_VOICE_ID = prevVid;
  }
});

test("6. Frontend includes state machine, language options, interrupt, mute, stop-all, and permission error handling", () => {
  for (const token of [
    "VOICE_STATES",
    "LISTENING",
    "PROCESSING",
    "SPEAKING",
    "ta-IN",
    "en-IN",
    "en-US",
    "continuousToggle",
    "muteBtn",
    "stopAllBtn",
    "not-allowed",
    "inFlightRequest",
    "stopListeningOnly",
    "stopSpeechOnly",
  ]) {
    assert.equal(htmlContent.includes(token), true, `Missing ${token} in index.html`);
  }
});
