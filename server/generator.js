// Dùng Claude để đọc tài liệu học viên tải lên và soạn khung chương trình học
// kiểu Duolingo: Unit -> Lesson -> từ vựng + câu mẫu. Các dạng bài tập
// (chọn nghĩa, nghe, điền từ, xếp câu, nói, nối cặp) được tạo tự động từ dữ liệu này
// ở phía trình duyệt, nên đầu ra của AI gọn và ổn định.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

let client;
export function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

const str = { type: "string" };
const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const COURSE_SCHEMA = obj({
  title: str,
  description: str,
  icon: { type: "string", description: "Một emoji đại diện cho chủ đề" },
  units: {
    type: "array",
    items: obj({
      title: str,
      description: str,
      lessons: {
        type: "array",
        items: obj({
          title: str,
          goal: str,
          tipVi: str,
          vocabulary: {
            type: "array",
            items: obj({
              word: str,
              ipa: str,
              partOfSpeech: str,
              meaningVi: str,
              example: str,
              exampleVi: str,
            }),
          },
          sentences: {
            type: "array",
            items: obj({ en: str, vi: str }),
          },
        }),
      },
    }),
  },
});

const SYSTEM = `Bạn là chuyên gia thiết kế chương trình học tiếng Anh cho người Việt, theo phong cách Duolingo: bài học ngắn, tăng dần độ khó, lặp lại có chủ đích.

Nhiệm vụ: đọc tài liệu học viên cung cấp và soạn một khoá học BÁM SÁT nội dung, thuật ngữ và ngữ cảnh của tài liệu đó.

Yêu cầu về cấu trúc:
- Số unit theo yêu cầu (mặc định 4–8), mỗi unit 2–4 lesson, sắp xếp từ dễ đến khó. Nếu tài liệu có nhiều chương, mỗi unit nên bám theo một chương/mảng nội dung.
- Mỗi lesson có 6–8 từ/cụm từ vựng lấy từ tài liệu (ưu tiên thuật ngữ quan trọng, cụm từ cố định), và 4–6 câu mẫu ngắn (5–14 từ) dùng các từ đó.
- "ipa": phiên âm IPA giọng Mỹ, đặt trong dấu / /.
- "partOfSpeech": n., v., adj., adv., phr. ...
- "meaningVi": nghĩa tiếng Việt ngắn gọn, đúng ngữ cảnh chuyên ngành.
- "example": câu ví dụ tiếng Anh tự nhiên CHỨA NGUYÊN VĂN từ "word"; "exampleVi": bản dịch.
- "sentences": câu tiếng Anh đơn giản, đúng ngữ pháp, không chứa dấu ngoặc kép; "vi" là bản dịch tự nhiên.
- "tipVi": 1–3 câu mẹo ngữ pháp/cách dùng/phát âm bằng tiếng Việt liên quan đến lesson.
- "goal": mục tiêu bài học, viết bằng tiếng Việt, 1 câu.
- Tiêu đề unit/lesson viết bằng tiếng Anh ngắn gọn; "description" bằng tiếng Việt.
- Không lặp lại cùng một từ vựng ở nhiều lesson.
- Điều chỉnh độ khó theo trình độ CEFR được yêu cầu.`;

/**
 * @param {{ title: string, level: string, units?: number, notes?: string, document: { kind: "pdf"|"text", data: string, name: string } }} input
 */
export async function generateCourse(input) {
  const docBlock =
    input.document.kind === "pdf"
      ? {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: input.document.data },
          title: input.document.name,
        }
      : {
          type: "document",
          source: { type: "text", media_type: "text/plain", data: input.document.data },
          title: input.document.name,
        };

  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: {
      effort: "medium",
      format: { type: "json_schema", schema: COURSE_SCHEMA },
    },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          docBlock,
          {
            type: "text",
            text: `Chủ đề: ${input.title}\nTrình độ mục tiêu: ${input.level}\nSố unit: ${
              input.units ? `đúng ${input.units} unit` : "tự chọn 4–8 unit"
            }\n${
              input.notes ? `Ghi chú của người soạn: ${input.notes}\n` : ""
            }Hãy soạn khoá học theo đúng schema.`,
          },
        ],
      },
    ],
  });

  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") {
    throw new Error("AI từ chối xử lý tài liệu này.");
  }
  if (message.stop_reason === "max_tokens") {
    throw new Error("Tài liệu quá dài, khoá học bị cắt ngang. Hãy chia nhỏ tài liệu.");
  }
  const text = message.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  return normalizeCourse(JSON.parse(text));
}

export function normalizeCourse(course) {
  const clean = (s) => String(s ?? "").trim();
  return {
    ...course,
    units: (course.units || []).map((u) => ({
      title: clean(u.title),
      description: clean(u.description),
      lessons: (u.lessons || [])
        .map((l) => ({
          title: clean(l.title),
          goal: clean(l.goal),
          tipVi: clean(l.tipVi),
          vocabulary: (l.vocabulary || []).filter((v) => clean(v.word) && clean(v.meaningVi)),
          sentences: (l.sentences || []).filter((s) => clean(s.en) && clean(s.vi)),
        }))
        .filter((l) => l.vocabulary.length >= 2),
    })).filter((u) => u.lessons.length > 0),
  };
}
