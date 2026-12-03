const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const hasGemini = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  const hasElevenLabs = Boolean(
    process.env.ELEVENLABS_API_KEY &&
      process.env.ELEVENLABS_API_KEY.trim() &&
      process.env.ELEVENLABS_VOICE_ID &&
      process.env.ELEVENLABS_VOICE_ID.trim()
  );

  return new Response(
    JSON.stringify({
      ok: true,
      aiConfigured: hasGemini,
      provider: hasGemini ? "gemini" : null,
      ttsConfigured: hasElevenLabs,
      ttsProvider: hasElevenLabs ? "elevenlabs" : "browser",
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};
