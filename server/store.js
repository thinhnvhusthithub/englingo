// Lưu trữ chủ đề (topic) dạng file JSON trong thư mục data/.
// Mỗi chủ đề là một file, được dùng chung cho mọi học viên.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(here, "..", "data");
const TOPIC_DIR = path.join(DATA_DIR, "topics");

const SAFE_ID = /^[a-z0-9-]{1,80}$/;

export async function init() {
  await fs.mkdir(TOPIC_DIR, { recursive: true });
  // Chủ đề bị ngắt giữa chừng (máy chủ khởi động lại khi đang soạn) -> đánh dấu lỗi để soạn lại.
  for (const f of await fs.readdir(TOPIC_DIR)) {
    if (!f.endsWith(".json")) continue;
    const file = path.join(TOPIC_DIR, f);
    try {
      const t = JSON.parse(await fs.readFile(file, "utf8"));
      if (t.status === "generating") {
        await fs.writeFile(file, JSON.stringify({ ...t, status: "error", icon: "⚠️", error: "Máy chủ khởi động lại khi đang soạn. Hãy tạo lại chủ đề." }, null, 2));
      }
    } catch {
      /* bỏ qua */
    }
  }
}

function topicPath(id) {
  if (!SAFE_ID.test(id)) throw new Error("invalid topic id");
  return path.join(TOPIC_DIR, `${id}.json`);
}

export async function listTopics() {
  const files = (await fs.readdir(TOPIC_DIR)).filter((f) => f.endsWith(".json"));
  const topics = [];
  for (const f of files) {
    try {
      const t = JSON.parse(await fs.readFile(path.join(TOPIC_DIR, f), "utf8"));
      topics.push(summary(t));
    } catch {
      /* bỏ qua file hỏng */
    }
  }
  return topics.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

function summary(t) {
  const lessons = (t.units || []).reduce((n, u) => n + u.lessons.length, 0);
  const words = (t.units || []).reduce(
    (n, u) => n + u.lessons.reduce((m, l) => m + l.vocabulary.length, 0),
    0,
  );
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    level: t.level,
    icon: t.icon || "📘",
    status: t.status,
    error: t.error,
    sourceName: t.sourceName,
    createdBy: t.createdBy,
    createdAt: t.createdAt,
    units: (t.units || []).length,
    lessons,
    words,
  };
}

export async function getTopic(id) {
  try {
    return JSON.parse(await fs.readFile(topicPath(id), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

export async function saveTopic(topic) {
  const file = topicPath(topic.id);
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(topic, null, 2));
  await fs.rename(tmp, file);
  return topic;
}

export async function deleteTopic(id) {
  await fs.rm(topicPath(id), { force: true });
}

export function slugify(text) {
  const base = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return `${base || "topic"}-${Math.random().toString(36).slice(2, 7)}`;
}
