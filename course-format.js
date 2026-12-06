// Định dạng file khoá học + lời nhắc (prompt) để claude.ai soạn khoá học từ giáo trình.
// Dùng chung cho trình duyệt và script Node.

export const LEVELS = ["A1", "A2", "B1", "B2", "C1"];

export function buildPrompt({ title, level, units, part }) {
  return `Bạn là chuyên gia thiết kế chương trình học tiếng Anh cho sinh viên Việt Nam theo phong cách Duolingo: bài học ngắn, tăng dần độ khó, lặp lại có chủ đích.

Hãy đọc giáo trình đính kèm và soạn khoá học "${title}" (trình độ ${level}) BÁM SÁT nội dung, thuật ngữ và ngữ cảnh của giáo trình.
${part ? `Chỉ soạn cho phần: ${part}.\n` : ""}
Yêu cầu:
- ${units} unit, mỗi unit 2–4 lesson, sắp xếp từ dễ đến khó; mỗi unit bám theo một chương/mảng nội dung.
- Mỗi lesson có 6–8 từ/cụm từ quan trọng lấy từ giáo trình và 4–5 câu mẫu ngắn (5–14 từ) dùng các từ đó.
- "ipa": phiên âm IPA giọng Mỹ trong dấu / /. "partOfSpeech": n., v., adj., adv., phr.
- "meaningVi": nghĩa tiếng Việt ngắn gọn, đúng ngữ cảnh chuyên ngành.
- "example": câu tiếng Anh tự nhiên CHỨA NGUYÊN VĂN "word"; "exampleVi": bản dịch.
- "sentences": câu tiếng Anh đơn giản, đúng ngữ pháp, không có dấu ngoặc kép; "vi": bản dịch tự nhiên.
- "tipVi": 1–2 câu mẹo ngữ pháp / cách dùng / phát âm bằng tiếng Việt.
- "goal": mục tiêu bài học bằng tiếng Việt. Tiêu đề unit/lesson bằng tiếng Anh; "description" bằng tiếng Việt.
- Không lặp một từ vựng ở nhiều lesson.

Chỉ trả lời bằng MỘT khối mã JSON (không giải thích thêm), đúng cấu trúc sau:
{
  "title": "${title.replace(/"/g, "'")}",
  "level": "${level}",
  "description": "1 câu tiếng Việt giới thiệu khoá học",
  "units": [
    {
      "title": "...",
      "description": "...",
      "lessons": [
        {
          "title": "...",
          "goal": "...",
          "tipVi": "...",
          "vocabulary": [
            { "word": "...", "ipa": "/.../", "partOfSpeech": "n.", "meaningVi": "...", "example": "...", "exampleVi": "..." }
          ],
          "sentences": [ { "en": "...", "vi": "..." } ]
        }
      ]
    }
  ]
}`;
}

/** Lấy JSON từ câu trả lời của AI (có thể nằm trong ```json ... ```). */
export function parseCourseText(text) {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("Không tìm thấy JSON trong nội dung dán vào.");
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch (e) {
    throw new Error("JSON bị lỗi hoặc bị cắt ngang (có thể câu trả lời quá dài). Hãy yêu cầu AI soạn ít unit hơn rồi dán từng phần. Chi tiết: " + e.message);
  }
}

const s = (x, max = 400) => String(x ?? "").trim().slice(0, max);

/** Làm sạch + kiểm tra khoá học. Trả về { course, errors, warnings, stats }. */
export function validateCourse(raw) {
  const errors = [], warnings = [];
  if (!raw || typeof raw !== "object") return { course: null, errors: ["Không phải đối tượng JSON"], warnings, stats: {} };
  const course = {
    title: s(raw.title, 120),
    level: LEVELS.includes(raw.level) ? raw.level : "B1",
    description: s(raw.description, 300),
    units: [],
  };
  if (!course.title) errors.push("Thiếu tên khoá học (title)");
  const units = Array.isArray(raw.units) ? raw.units : [];
  units.forEach((u, ui) => {
    const lessons = (Array.isArray(u?.lessons) ? u.lessons : []).map((l, li) => {
      const vocabulary = (Array.isArray(l?.vocabulary) ? l.vocabulary : [])
        .map((v) => ({ word: s(v?.word, 80), ipa: s(v?.ipa, 80), partOfSpeech: s(v?.partOfSpeech, 20), meaningVi: s(v?.meaningVi, 150), example: s(v?.example), exampleVi: s(v?.exampleVi) }))
        .filter((v) => v.word && v.meaningVi);
      const sentences = (Array.isArray(l?.sentences) ? l.sentences : [])
        .map((x) => ({ en: s(x?.en), vi: s(x?.vi) }))
        .filter((x) => x.en && x.vi);
      if (vocabulary.length < 3) warnings.push(`Unit ${ui + 1} / Lesson ${li + 1}: ít hơn 3 từ vựng nên bị bỏ qua`);
      vocabulary.forEach((v) => {
        if (v.example && !v.example.toLowerCase().includes(v.word.toLowerCase()))
          warnings.push(`"${v.word}": câu ví dụ không chứa từ này (bỏ qua bài điền từ)`);
      });
      return { title: s(l?.title, 120) || `Lesson ${li + 1}`, goal: s(l?.goal), tipVi: s(l?.tipVi, 600), vocabulary, sentences };
    }).filter((l) => l.vocabulary.length >= 3);
    if (lessons.length) course.units.push({ title: s(u?.title, 120) || `Unit ${ui + 1}`, description: s(u?.description, 300), lessons });
  });
  if (!course.units.length) errors.push("Không có unit/lesson hợp lệ nào");
  const lessons = course.units.reduce((n, u) => n + u.lessons.length, 0);
  const words = course.units.reduce((n, u) => n + u.lessons.reduce((m, l) => m + l.vocabulary.length, 0), 0);
  return { course, errors, warnings, stats: { units: course.units.length, lessons, words } };
}

export function slugify(text) {
  return (
    String(text)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "khoa-hoc"
  );
}
