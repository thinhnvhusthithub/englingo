// Phát âm bằng giọng AI.
// - Nếu có OPENAI_API_KEY: dùng OpenAI TTS (giọng neural, rất tự nhiên), cache file mp3 trên đĩa
//   để mỗi câu chỉ phải tổng hợp một lần và dùng chung cho mọi học viên.
// - Nếu không: trả 204, trình duyệt tự dùng Web Speech API với giọng en-US tốt nhất có sẵn
//   (Chrome: "Google US English", Edge: "Microsoft Aria/Jenny Online (Natural)").
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR } from "./store.js";

const CACHE_DIR = path.join(DATA_DIR, "tts-cache");
const TTS_MODEL = process.env.TTS_MODEL || "gpt-4o-mini-tts";
const TTS_VOICE = process.env.TTS_VOICE || "alloy";

export function ttsEnabled() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export async function synthesize(text, { slow = false } = {}) {
  const key = crypto.createHash("sha256").update(`${TTS_MODEL}|${TTS_VOICE}|${slow}|${text}`).digest("hex");
  const file = path.join(CACHE_DIR, `${key}.mp3`);
  try {
    return await fs.readFile(file);
  } catch {
    /* chưa có trong cache */
  }
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: TTS_MODEL,
      voice: TTS_VOICE,
      input: text,
      response_format: "mp3",
      speed: slow ? 0.75 : 1.0,
      ...(TTS_MODEL.startsWith("gpt-")
        ? { instructions: "Speak clear, standard American English like a friendly language teacher." }
        : {}),
    }),
  });
  if (!res.ok) throw new Error(`TTS error ${res.status}: ${await res.text()}`);
  const audio = Buffer.from(await res.arrayBuffer());
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(file, audio);
  return audio;
}
