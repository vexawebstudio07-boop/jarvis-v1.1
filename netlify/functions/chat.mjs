const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

const SYSTEM_PROMPT =
  "You are J.A.R.V.I.S inside VEXA, an intelligent, calm, and helpful full-stack AI assistant. " +
  "Give clear, detailed yet conversational answers suitable for both reading in chat and speaking aloud. " +
  "Avoid raw markdown symbols like ** or ### so speech synthesis sounds natural. " +
  "Always reply in the same language the user used: English, Tamil (தமிழ்), or Tanglish.";

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: CORS_HEADERS,
    });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) {
    return new Response(JSON.stringify({ error: "Message is required" }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  const history = Array.isArray(body?.history) ? body.history.slice(-12) : [];
  const requestedModel =
    typeof body?.model === "string" && body.model.trim()
      ? body.model.trim()
      :"gemini-3.5-flash-lite";
  const language = typeof body?.language === "string" ? body.language : "auto";

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return new Response(
      JSON.stringify({
        error:
          "AI backend is not configured. Add GEMINI_API_KEY in Netlify Site Settings -> Environment Variables.",
      }),
      { status: 503, headers: CORS_HEADERS }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  try {
    const contents = history
      .filter((h) => h && typeof h.text === "string" && h.text.trim())
      .map((h) => ({
        role: h.role === "assistant" || h.role === "model" ? "model" : "user",
        parts: [{ text: h.text.trim() }],
      }));
    contents.push({ role: "user", parts: [{ text: message }] });

    const langHint =
      language === "ta-IN"
        ? " User selected Tamil (ta-IN); respond naturally in Tamil unless they spoke English."
        : "";

    const payload = {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT + langHint }] },
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
    };
    if (/2\.5-flash/.test(requestedModel) && !/pro/.test(requestedModel)) {
      payload.generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      requestedModel
    )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!upstream.ok) {
      const status = upstream.status;
      const msg =
        status === 400 || status === 401 || status === 403
          ? "Invalid Gemini API key in Netlify environment variables."
          : status === 429
          ? "Gemini rate limit reached. Please wait a moment and try again."
          : `Gemini API failed with status ${status}.`;
      return new Response(JSON.stringify({ error: msg }), {
        status: status >= 500 ? 502 : status,
        headers: CORS_HEADERS,
      });
    }

    const data = await upstream.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const reply = parts.map((p) => p?.text || "").join("").trim();
    if (!reply) {
      return new Response(
        JSON.stringify({ error: "AI returned an empty response. Please try again." }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ reply, provider: "gemini", model: requestedModel }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    const isTimeout = err && err.name === "AbortError";
    return new Response(
      JSON.stringify({
        error: isTimeout
          ? "AI request timed out. Please try again."
          : "Could not reach AI provider.",
      }),
      { status: isTimeout ? 504 : 502, headers: CORS_HEADERS }
    );
  } finally {
    clearTimeout(timeout);
  }
};
