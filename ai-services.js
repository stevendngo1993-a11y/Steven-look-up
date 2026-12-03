/**
 * AI Sentence Coach, US Speech (TTS) Engine, and Quick Dictionary Lookup for Steven-Look-up iOS PWA.
 *
 * Strict user preferences honored:
 * - US English ONLY (no UK accent)
 * - API TTS ONLY (OpenAI TTS, Groq Orpheus, ElevenLabs) + saved dictionary US MP3 — ZERO Google/browser speech!
 * - AI Sentence Coach supports OpenAI, Groq, xAI Grok, and Google Gemini.
 */

const AUDIO_CACHE = new Map();
let activeAudioEl = null;

export function cleanKey(raw) {
  return String(raw || '')
    .replace(/^Bearer\s+/i, '')
    .replace(/\s+/g, '')
    .trim();
}

export function resolveAiProvider(settings) {
  const pref = settings?.aiProvider || 'auto';
  if (pref === 'none') return null;
  const has = {
    openai: Boolean(cleanKey(settings?.openaiApiKey)),
    groq: Boolean(cleanKey(settings?.groqApiKey)),
    grok: Boolean(cleanKey(settings?.grokApiKey)),
    gemini: Boolean(cleanKey(settings?.geminiApiKey)),
  };
  if (pref !== 'auto') return has[pref] ? pref : null;
  for (const p of ['openai', 'groq', 'grok', 'gemini']) {
    if (has[p]) return p;
  }
  return null;
}

export function resolveTtsProvider(settings) {
  const pref = settings?.ttsProvider || 'auto';
  const has = {
    openai: Boolean(cleanKey(settings?.openaiApiKey)),
    groq: Boolean(cleanKey(settings?.groqApiKey)),
    elevenlabs: Boolean(cleanKey(settings?.elevenlabsApiKey)),
  };
  if (pref !== 'auto') return has[pref] ? pref : null;
  for (const p of ['openai', 'groq', 'elevenlabs']) {
    if (has[p]) return p;
  }
  return null;
}

export function parseCoachFeedback(rawText) {
  const clean = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\*\*/g, '')
    .trim();

  const extract = (labelPattern) => {
    const regex = new RegExp(
      `(?:^|\\n)\\s*(?:[-*]\\s*)?(?:${labelPattern})\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*(?:[-*]\\s*)?(?:Rating|Verdict|Feedback|Natural Version|Natural Rewrite|Better Version|Vietnamese Tip|Tip|Follow-up Question|Follow-up)\\s*:|$)`,
      'i'
    );
    const m = clean.match(regex);
    return m ? m[1].replace(/\s+/g, ' ').trim() : '';
  };

  const ratingRaw = extract('Rating|Verdict');
  let rating = 'almost';
  let ratingLabel = 'Almost there';
  if (/natural|great|perfect|excellent|good|correct/i.test(ratingRaw) && !/almost|needs?\s*fix/i.test(ratingRaw)) {
    rating = 'natural';
    ratingLabel = 'Natural ✓';
  } else if (/needs?\s*fix|incorrect|wrong|awkward|unnatural/i.test(ratingRaw)) {
    rating = 'fix';
    ratingLabel = 'Needs fix';
  }

  return {
    rating,
    ratingLabel,
    feedback: extract('Feedback') || (!ratingRaw ? clean.slice(0, 320) : ''),
    naturalVersion: extract('Natural Version|Natural Rewrite|Better Version').replace(/^["']|["']$/g, ''),
    viTip: extract('Vietnamese Tip|Tip'),
    followUp: extract('Follow-up Question|Follow-up'),
    raw: clean,
  };
}

const COACH_SYSTEM =
  'You are a friendly, concise American English speaking & writing coach for a Vietnamese learner. Evaluate the learner\'s sentence strictly using the 5 requested labels. Be encouraging, specific, and practical for everyday American English.';

export async function coachSentence(
  { targetWords = [], userSentence = '', contextHint = '', mode = 'single' },
  settings,
  fetchImpl = fetch
) {
  const words = (Array.isArray(targetWords) ? targetWords : [targetWords])
    .map((w) => String(w || '').trim())
    .filter(Boolean)
    .slice(0, 5);
  const sentence = String(userSentence || '').trim();
  if (!sentence) return { ok: false, error: 'Write a sentence first.' };
  if (words.length === 0) return { ok: false, error: 'Select a target word.' };

  const provider = resolveAiProvider(settings);
  if (!provider) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Add an OpenAI, Groq, xAI Grok, or Gemini key in Sync & Settings to unlock AI Coaching.',
    };
  }

  const styleGuidance = {
    everyday: 'Tone: Natural everyday spoken American English.',
    intermediate: 'Tone: Clear intermediate B1/B2 English with gentle grammar tips.',
    advanced: 'Tone: Advanced C1/C2 nuance, natural idioms, and register polish.',
    business: 'Tone: Polished workplace, tech & business American English.',
    ielts: 'Tone: Strong academic / IELTS Band 7.5+ phrasing and collocations.',
  };
  const isStory = mode === 'story' || words.length > 1;
  const prompt = [
    isStory
      ? `Task: The learner wrote a short everyday mini-story using: ${words.map((w) => `"${w}"`).join(', ')}.`
      : `Task: The learner wrote an everyday sentence practicing: "${words[0]}".`,
    styleGuidance[settings?.aiStyle] || styleGuidance.everyday,
    contextHint ? `Meaning / reference: ${String(contextHint).slice(0, 200)}` : '',
    `Learner's sentence: "${sentence}"`,
    '',
    'Reply in EXACTLY these 5 lines (no markdown bold, no extra intro):',
    'Rating: Natural | Almost there | Needs fix',
    'Feedback: 1-2 short sentences in simple English explaining if the target word(s) are used naturally and accurately.',
    'Natural Version: One polished everyday American English version keeping their idea and target word(s).',
    'Vietnamese Tip: 1 short practical Vietnamese tip on nuance, collocation, or when to say this in real life.',
    'Follow-up Question: 1 short friendly everyday conversation question in English encouraging them to reuse the target word.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    let rawText = '';
    let providerLabel = '';
    if (provider === 'gemini') {
      const apiKey = cleanKey(settings.geminiApiKey);
      const model = settings.geminiExplainModel || 'gemini-2.5-flash';
      providerLabel = `Gemini (${model})`;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${COACH_SYSTEM}\n\n${prompt}` }] }],
          generationConfig: { temperature: 0.25, maxOutputTokens: 900 },
        }),
      });
      if (!res.ok) throw new Error(`Gemini error (HTTP ${res.status})`);
      const data = await res.json();
      rawText = (data?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('').trim();
    } else {
      const cfg = {
        openai: {
          url: 'https://api.openai.com/v1/chat/completions',
          key: cleanKey(settings.openaiApiKey),
          model: settings.openaiExplainModel || 'gpt-6-luna',
          label: 'OpenAI',
        },
        groq: {
          url: 'https://api.groq.com/openai/v1/chat/completions',
          key: cleanKey(settings.groqApiKey),
          model: settings.groqExplainModel || 'openai/gpt-oss-120b',
          label: 'Groq',
        },
        grok: {
          url: 'https://api.x.ai/v1/chat/completions',
          key: cleanKey(settings.grokApiKey),
          model: settings.grokExplainModel || 'grok-2-latest',
          label: 'xAI Grok',
        },
      }[provider];

      providerLabel = `${cfg.label} (${cfg.model})`;
      const isOpenAiReasoning =
        provider === 'openai' && /^(gpt-5|gpt-6|o1|o3|o4|chatgpt-)/i.test(cfg.model);
      const body = {
        model: cfg.model,
        messages: [
          { role: 'system', content: COACH_SYSTEM },
          { role: 'user', content: prompt },
        ],
        ...(isOpenAiReasoning
          ? { max_completion_tokens: 1200 }
          : { temperature: 0.25, max_tokens: 900 }),
      };
      const res = await fetchImpl(cfg.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        throw new Error(`${cfg.label} error (HTTP ${res.status}): ${errTxt.slice(0, 120)}`);
      }
      const data = await res.json();
      rawText = String(data?.choices?.[0]?.message?.content || '').trim();
    }

    if (!rawText) throw new Error('AI Coach returned an empty response.');
    return { ok: true, coach: parseCoachFeedback(rawText), providerLabel };
  } catch (err) {
    return { ok: false, error: err?.message || 'AI Coach request failed.' };
  }
}

let activeAudioCtx = null;
let activeAudioSource = null;

function stopActiveIosAudio() {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (activeAudioSource) {
    try {
      activeAudioSource.onended = null;
      activeAudioSource.stop();
    } catch {
      // ignore
    }
    activeAudioSource = null;
  }
  if (activeAudioCtx) {
    try {
      activeAudioCtx.close().catch(() => {});
    } catch {
      // ignore
    }
    activeAudioCtx = null;
  }
}

async function playAudioSrc(src, rate = 0.95) {
  stopActiveIosAudio();
  const safeRate = Math.max(0.6, Math.min(1.6, Number(rate) || 0.95));
  const audio = new Audio(src);
  audio.playbackRate = safeRate;
  activeAudioEl = audio;
  audio.onended = () => {
    if (activeAudioEl === audio) activeAudioEl = null;
  };
  try {
    await audio.play();
  } catch {
    activeAudioEl = null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && String(src).startsWith('data:')) {
      const comma = src.indexOf(',');
      const bin = atob(src.slice(comma + 1));
      const buf = new ArrayBuffer(bin.length);
      const view = new Uint8Array(buf);
      for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
      const ctx = new AudioCtx();
      activeAudioCtx = ctx;
      const decoded = await ctx.decodeAudioData(buf);
      if (activeAudioCtx !== ctx) {
        ctx.close().catch(() => {});
        return;
      }
      const source = ctx.createBufferSource();
      activeAudioSource = source;
      source.buffer = decoded;
      source.playbackRate.value = safeRate;
      source.connect(ctx.destination);
      source.onended = () => {
        if (activeAudioSource === source) activeAudioSource = null;
        if (activeAudioCtx === ctx) activeAudioCtx = null;
        ctx.close().catch(() => {});
      };
      source.start(0);
    } else {
      throw new Error('Playback blocked');
    }
  }
}

/**
 * Plays natural US English audio via OpenAI TTS, Groq Orpheus, ElevenLabs,
 * or saved dictionary US MP3. Never uses browser/Google Speech.
 */
export async function speakUsText(text, audioUrl, settings, fetchImpl = fetch) {
  const clean = String(text || '').trim();
  if (!clean) return { ok: false, error: 'Nothing to pronounce.' };

  const provider = resolveTtsProvider(settings);
  const rate = Number(settings?.ttsRate) || 0.95;

  if (!provider) {
    if (audioUrl) {
      try {
        await playAudioSrc(audioUrl, rate);
        return { ok: true, provider: 'dictionary-us' };
      } catch {
        // fall through to message
      }
    }
    return {
      ok: false,
      error: 'Add an OpenAI, Groq, or ElevenLabs API key in Settings for US Voice TTS.',
    };
  }

  const cacheKey = `${provider}:${clean.toLowerCase()}`;
  if (AUDIO_CACHE.has(cacheKey)) {
    try {
      await playAudioSrc(AUDIO_CACHE.get(cacheKey), rate);
      return { ok: true, provider, cached: true };
    } catch {
      AUDIO_CACHE.delete(cacheKey);
    }
  }

  try {
    let res;
    if (provider === 'openai') {
      res = await fetchImpl('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanKey(settings.openaiApiKey)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: settings.openaiTtsModel || 'gpt-4o-mini-tts',
          voice: settings.openaiTtsVoice || 'alloy',
          input: clean,
          response_format: 'mp3',
        }),
      });
    } else if (provider === 'groq') {
      res = await fetchImpl('https://api.groq.com/openai/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanKey(settings.groqApiKey)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: settings.groqTtsModel || 'canopylabs/orpheus-v1-english',
          voice: settings.groqTtsVoice || 'autumn',
          input: clean,
          response_format: 'wav',
        }),
      });
    } else if (provider === 'elevenlabs') {
      const voiceId = settings.elevenlabsTtsVoice || 'EXAVITQu4vr4xnSDxMaL';
      res = await fetchImpl(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': cleanKey(settings.elevenlabsApiKey),
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: clean,
            model_id: settings.elevenlabsTtsModel || 'eleven_flash_v2_5',
          }),
        }
      );
    }

    if (!res?.ok) {
      throw new Error(`TTS error (HTTP ${res?.status || 'network'})`);
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    if (AUDIO_CACHE.size > 40) {
      const firstKey = AUDIO_CACHE.keys().next().value;
      URL.revokeObjectURL(AUDIO_CACHE.get(firstKey));
      AUDIO_CACHE.delete(firstKey);
    }
    AUDIO_CACHE.set(cacheKey, objUrl);
    await playAudioSrc(objUrl, rate);
    return { ok: true, provider };
  } catch (err) {
    if (audioUrl) {
      try {
        await playAudioSrc(audioUrl, rate);
        return { ok: true, provider: 'dictionary-us' };
      } catch {
        // ignore
      }
    }
    return { ok: false, error: err?.message || 'Speech playback failed.' };
  }
}

/**
 * Quick online auto-fill when adding a new word on the go on iPhone.
 * Uses Free Dictionary API (US audio + IPA + definition) + MyMemory EN->VI.
 */
export async function autoFillWordOnMobile(rawWord, fetchImpl = fetch) {
  const query = String(rawWord || '').trim();
  if (!query) return { ok: false };

  const [dictRes, trRes] = await Promise.all([
    fetchImpl(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(query)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchImpl(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(query)}&langpair=en|vi`
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  let phonetic = '';
  let partOfSpeech = '';
  let definition = '';
  let audioUrl = '';
  let example = '';

  if (Array.isArray(dictRes) && dictRes[0]) {
    const entry = dictRes[0];
    const phonetics = Array.isArray(entry.phonetics) ? entry.phonetics : [];
    const usPh = phonetics.find((p) => /-us\b|us\.mp3/i.test(p?.audio || ''));
    const anyPh = phonetics.find((p) => p?.text || p?.audio);
    phonetic = entry.phonetic || usPh?.text || anyPh?.text || '';
    audioUrl = usPh?.audio || phonetics.find((p) => p?.audio && !/-uk\b|uk\.mp3/i.test(p.audio))?.audio || '';
    const firstMeaning = entry.meanings?.[0];
    if (firstMeaning) {
      partOfSpeech = firstMeaning.partOfSpeech || '';
      const firstDef = firstMeaning.definitions?.[0];
      definition = firstDef?.definition || '';
      example = firstDef?.example || '';
    }
  }

  const vietnamese = String(trRes?.responseData?.translatedText || '').trim();
  const cleanVi = vietnamese.toLowerCase() === query.toLowerCase() ? '' : vietnamese;

  return {
    ok: Boolean(phonetic || definition || cleanVi),
    word: query,
    phonetic,
    partOfSpeech,
    definition,
    vietnamese: cleanVi,
    example,
    audioUrl,
  };
}
