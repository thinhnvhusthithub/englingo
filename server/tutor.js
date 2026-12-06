// Gia sư AI dạng chatbot: trò chuyện, giải thích, nhập vai theo đúng chủ đề.
import { getClient, MODEL } from "./generator.js";

function topicContext(topic, lessonRef) {
  const lines = [];
  for (const [ui, u] of topic.units.entries()) {
    for (const [li, l] of u.lessons.entries()) {
      const focus = lessonRef && lessonRef.unit === ui && lessonRef.lesson === li;
      lines.push(`${focus ? ">> (bài đang học) " : ""}Unit ${ui + 1} - ${u.title} / Lesson ${li + 1} - ${l.title}: ` +
        l.vocabulary.map((v) => `${v.word} (${v.meaningVi})`).join("; "));
    }
  }
  return lines.join("\n");
}

export function tutorSystem(topic, lessonRef) {
  return `Bạn là "Lingo", gia sư tiếng Anh thân thiện cho người Việt, theo phong cách Duolingo: vui vẻ, ngắn gọn, khích lệ.

Chủ đề khoá học: ${topic.title} (trình độ ${topic.level}).
Từ vựng của khoá học:
${topicContext(topic, lessonRef)}

Cách làm việc:
- Trả lời ngắn (tối đa ~120 từ), dùng tiếng Việt để giải thích và tiếng Anh cho ví dụ.
- Khi học viên viết tiếng Anh: sửa lỗi nhẹ nhàng (chỉ ra lỗi, đưa câu đúng, giải thích ngắn).
- Ưu tiên dùng từ vựng của khoá học, nhất là bài đang học.
- Nếu học viên muốn luyện hội thoại, hãy nhập vai một tình huống thực tế của chủ đề và hỏi từng câu một.
- Có thể ra câu đố nhanh (1 câu/lần) rồi chờ học viên trả lời.
- Không dùng bảng; dùng gạch đầu dòng khi cần.`;
}

export async function streamTutorReply({ topic, lessonRef, history }, onText) {
  const messages = history
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!messages.length || messages[0].role !== "user") throw new Error("empty conversation");

  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: [{ type: "text", text: tutorSystem(topic, lessonRef), cache_control: { type: "ephemeral" } }],
    messages,
  });
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      onText(event.delta.text);
    }
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") onText("\n\n(Xin lỗi, mình không thể trả lời câu này.)");
}
