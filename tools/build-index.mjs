// Đọc mọi file khoá học trong courses/*.json, kiểm tra cấu trúc và ghi courses/index.json.
// GitHub Actions chạy script này mỗi khi có thay đổi, nên giảng viên chỉ cần tải file lên.
import fs from "node:fs";
import path from "node:path";
import { validateCourse } from "../course-format.js";

const dir = path.resolve("courses");
const out = [];
let bad = 0;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json").sort()) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    const { course, errors, stats } = validateCourse(raw);
    if (errors.length) throw new Error(errors.join("; "));
    out.push({
      file,
      title: course.title,
      level: course.level,
      description: course.description,
      updated: fs.statSync(path.join(dir, file)).mtime.toISOString(),
      ...stats,
    });
  } catch (e) {
    bad++;
    console.error(`✗ ${file}: ${e.message}`);
  }
}
fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`courses/index.json: ${out.length} khoá học${bad ? `, ${bad} file lỗi bị bỏ qua` : ""}`);
