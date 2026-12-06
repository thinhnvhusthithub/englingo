# 🦉 EngLingo – Học tiếng Anh theo giáo trình, kiểu Duolingo

Web app **miễn phí, không cần máy chủ**, chạy trên GitHub Pages.

- **Giảng viên** đăng giáo trình (PDF, Word…). AI trên claude.ai (bản miễn phí) soạn thành lộ trình bài học, trang web kiểm tra và cho học thử, rồi giảng viên tải file khoá học lên GitHub.
- **Sinh viên** mở link và học: lộ trình Unit → Lesson, 5 tim mỗi bài, XP, chuỗi ngày học, 8 dạng bài tập (thẻ từ mới, chọn nghĩa, nghe chọn từ, điền chỗ trống, xếp chữ thành câu, luyện nói, nối cặp…), sổ từ vựng có phát âm.

Phát âm dùng giọng đọc AI có sẵn trong trình duyệt (tốt nhất trên **Edge** và **Chrome**). Chấm phát âm cần Chrome hoặc Edge. Tiến độ học lưu trên trình duyệt của từng sinh viên.

## Bật web lần đầu (chủ repo, làm 1 lần)

1. Vào repo trên GitHub → **Settings** → **Pages**.
2. Ở mục **Build and deployment → Source**, chọn **GitHub Actions**.
3. Vào tab **Actions** → **Đăng web lên GitHub Pages** → **Run workflow**.
4. Sau khoảng 1 phút, web có ở địa chỉ `https://<tên-tài-khoản>.github.io/englingo/`. Gửi link này cho sinh viên.

## Giảng viên đăng giáo trình (ví dụ: Tiếng Anh chuyên ngành Kỹ thuật)

Mở web → **Dành cho giảng viên** và làm theo 3 bước trên trang:

1. Nhập tên khoá, trình độ, số unit → **Sao chép lời nhắc** → mở **claude.ai**, đính kèm file giáo trình, dán lời nhắc rồi gửi.
2. Copy khối JSON mà AI trả về và dán vào trang → **Kiểm tra & thêm vào khoá** → **Học thử ngay** để xem trước.
   Với sách dày, soạn nhiều lần, mỗi lần một phần (ví dụ "Chương 1 đến 4"), rồi dán nối từng phần.
3. **Tải file khoá học** → **Mở trang tải lên GitHub** → kéo file vào → **Commit changes**.
   Sau 1–2 phút, khoá học hiện trên trang chủ cho mọi sinh viên.

Muốn có thêm giảng viên đăng bài: chủ repo vào **Settings → Collaborators** và thêm tài khoản GitHub của họ.
Muốn sửa hoặc xoá khoá học: vào thư mục `courses/` trên GitHub.

## Cấu trúc

```
index.html, styles.css, app.js   Giao diện (không cần build)
exercises.js                     Sinh bài tập từ từ vựng + câu mẫu
course-format.js                 Lời nhắc cho AI + kiểm tra file khoá học
courses/*.json                   Các khoá học (mỗi file một khoá)
tools/build-index.mjs            Tạo courses/index.json
.github/workflows/pages.yml      Tự kiểm thử và đăng web mỗi lần có thay đổi
```

Chạy thử trên máy (cần Node.js và Python 3):

```bash
npm test
```

```bash
npm start
```

Rồi mở http://localhost:8000.

Bản có máy chủ Node.js (tự gọi Claude API, cần khoá API trả phí) vẫn còn trong lịch sử git, ở commit đầu tiên.
