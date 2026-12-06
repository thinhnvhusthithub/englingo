import express from "express";
import multer from "multer";
import mammoth from "mammoth";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import { generateCourse, MODEL } from "./generator.js";
import { streamTutorReply } from "./tutor.js";
import { synthesize, ttsEnabled } from "./tts.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const MAX_TEXT_CHARS = 400_000;

const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(here, "..", "public")));

app.get("/api/config", (_req, res) => {
  res.json({ ai: aiEnabled(), tts: ttsEnabled(), model: MODEL });
});

app.get("/api/topics", async (_req, res, next) => {
  try {
    res.json(await store.listTopics());
  } catch (e) {
    next(e);
  }
});

app.get("/api/topics/:id", async (req, res, next) => {
  try {
    const topic = await store.getTopic(req.params.id);
    if (!topic) return res.status(404).json({ error: "Không tìm thấy chủ đề" });
    res.json(topic);
  } catch (e) {
    next(e);
  }
});

async function readDocument(file, pastedText) {
  if (file) {
    const name = file.originalname;
    const ext = path.extname(name).toLowerCase();
    if (ext === ".pdf" || file.mimetype === "application/pdf") {
      return { kind: "pdf", data: file.buffer.toString("base64"), name };
    }
    if (ext === ".docx") {
      const { value } = await mammoth.extractRawText({ buffer: file.buffer });
      return { kind: "text", data: value, name };
    }
    if ([".txt", ".md", ".csv", ".html", ".htm"].includes(ext)) {
      return { kind: "text", data: file.buffer.toString("utf8"), name };
    }
    throw Object.assign(new Error("Chỉ hỗ trợ PDF, DOCX, TXT, MD"), { status: 400 });
  }
  if (pastedText && pastedText.trim()) return { kind: "text", data: pastedText, name: "Văn bản dán vào" };
  throw Object.assign(new Error("Hãy tải lên một tài liệu hoặc dán nội dung"), { status: 400 });
}

app.post("/api/topics", upload.single("file"), async (req, res, next) => {
  try {
    if (!aiEnabled()) {
      return res.status(503).json({ error: "Máy chủ chưa cấu hình ANTHROPIC_API_KEY nên chưa thể soạn khoá học mới." });
    }
    const title = String(req.body.title || "").trim().slice(0, 120);
    if (!title) return res.status(400).json({ error: "Hãy nhập tên chủ đề" });
    const level = LEVELS.includes(req.body.level) ? req.body.level : "B1";
    const units = [4, 6, 8, 10, 12].includes(Number(req.body.units)) ? Number(req.body.units) : undefined;
    const document = await readDocument(req.file, req.body.text);
    if (document.kind === "text") {
      if (document.data.trim().length < 200) {
        return res.status(400).json({ error: "Tài liệu quá ngắn (cần ít nhất ~200 ký tự)." });
      }
      if (document.data.length > MAX_TEXT_CHARS) {
        return res.status(400).json({ error: "Tài liệu quá dài, hãy tách thành nhiều chủ đề nhỏ hơn." });
      }
    }

    const topic = {
      id: store.slugify(title),
      title,
      level,
      description: "Đang soạn chương trình học…",
      icon: "⏳",
      status: "generating",
      sourceName: document.name,
      createdBy: String(req.body.createdBy || "").trim().slice(0, 60) || "Ẩn danh",
      createdAt: new Date().toISOString(),
      units: [],
    };
    await store.saveTopic(topic);
    res.status(202).json({ id: topic.id });

    // Soạn khoá học ở chế độ nền, trình duyệt sẽ hỏi lại trạng thái.
    generateCourse({ title, level, units, notes: String(req.body.notes || "").slice(0, 1000), document })
      .then((course) =>
        store.saveTopic({
          ...topic,
          title: course.title || title,
          description: course.description,
          icon: course.icon || "📘",
          units: course.units,
          status: "ready",
        }),
      )
      .catch((err) => {
        console.error("generate failed", err);
        return store.saveTopic({ ...topic, status: "error", icon: "⚠️", error: String(err.message || err) });
      });
  } catch (e) {
    next(e);
  }
});

app.delete("/api/topics/:id", async (req, res, next) => {
  try {
    if (!process.env.ADMIN_TOKEN || req.get("x-admin-token") !== process.env.ADMIN_TOKEN) {
      return res.status(403).json({ error: "Cần mã quản trị (ADMIN_TOKEN) để xoá chủ đề" });
    }
    await store.deleteTopic(req.params.id);
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

app.get("/api/tts", async (req, res, next) => {
  try {
    const text = String(req.query.text || "").trim().slice(0, 400);
    if (!text) return res.status(400).end();
    if (!ttsEnabled()) return res.status(204).end();
    const audio = await synthesize(text, { slow: req.query.slow === "1" });
    res.set({ "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=31536000, immutable" });
    res.send(audio);
  } catch (e) {
    next(e);
  }
});

app.post("/api/tutor", async (req, res) => {
  if (!aiEnabled()) return res.status(503).json({ error: "Máy chủ chưa cấu hình ANTHROPIC_API_KEY." });
  const topic = await store.getTopic(String(req.body.topicId || "")).catch(() => null);
  if (!topic || topic.status !== "ready") return res.status(404).json({ error: "Không tìm thấy chủ đề" });

  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  try {
    await streamTutorReply(
      { topic, lessonRef: req.body.lessonRef, history: Array.isArray(req.body.history) ? req.body.history : [] },
      (text) => send({ text }),
    );
    send({ done: true });
  } catch (e) {
    console.error("tutor failed", e);
    send({ error: "Gia sư đang bận, thử lại sau nhé." });
  }
  res.end();
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : "Lỗi máy chủ" });
});

const port = Number(process.env.PORT || 3000);
await store.init();
app.listen(port, () => {
  console.log(`EngLingo đang chạy tại http://localhost:${port}`);
  if (!aiEnabled()) console.log("⚠  Chưa có ANTHROPIC_API_KEY: chỉ dùng được các học phần có sẵn.");
  if (!ttsEnabled()) console.log("ℹ  Chưa có OPENAI_API_KEY: phát âm dùng giọng AI có sẵn của trình duyệt.");
});
