import { config } from '../config.ts';
import { HttpError } from '../http.ts';

// ElevenLabs text-to-speech: voce italiana naturale per reel e storie.

const API = 'https://api.elevenlabs.io/v1';

function key() {
  if (!config.elevenlabs.key) throw new HttpError(503, 'Voce AI non configurata');
  return config.elevenlabs.key;
}

export interface Voice {
  id: string;
  name: string;
  preview?: string;
}

let cache: { at: number; voices: Voice[] } | null = null;

export async function listVoices(): Promise<Voice[]> {
  if (cache && Date.now() - cache.at < 3_600_000) return cache.voices;
  const res = await fetch(`${API}/voices`, {
    headers: { 'xi-api-key': key() },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new HttpError(502, `ElevenLabs ${res.status}`);
  const data = (await res.json()) as {
    voices: Array<{ voice_id: string; name: string; preview_url?: string }>;
  };
  const voices = data.voices.map(v => ({ id: v.voice_id, name: v.name, preview: v.preview_url }));
  cache = { at: Date.now(), voices };
  return voices;
}

export async function textToSpeech(text: string, voiceId?: string): Promise<Buffer> {
  const voice = voiceId || config.elevenlabs.voiceId;
  if (!voice) throw new HttpError(400, 'Scegli una voce');
  if (!/^[\w-]{6,64}$/.test(voice)) throw new HttpError(400, 'Voce non valida');
  const res = await fetch(`${API}/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: config.elevenlabs.model, language_code: 'it' }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const body = await res.text();
    let msg = body.slice(0, 200);
    try {
      msg = JSON.parse(body).detail?.message ?? msg;
    } catch {
      /* testo */
    }
    throw new HttpError(502, `ElevenLabs: ${msg}`);
  }
  return Buffer.from(await res.arrayBuffer());
}
