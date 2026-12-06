# 🦉 EngLingo – Học tiếng Anh theo chủ đề với AI

Web app học tiếng Anh kiểu Duolingo. Người dùng **tải lên sách / giáo trình / tài liệu tiếng Anh theo chủ đề**,
AI (Claude) sẽ đọc và **tự soạn thành lộ trình học** gồm các Unit → Lesson. Mỗi chủ đề được **lưu vào thư viện chung**
để nhiều học viên khác cùng học lại.

## Tính năng

| | |
|---|---|
| 📤 **Tạo chủ đề từ tài liệu** | Tải PDF, DOCX, TXT, MD (≤ 20 MB) hoặc dán văn bản. Chọn trình độ (A2–C1) và số unit. AI soạn trong 1–4 phút. |
| 🗺️ **Lộ trình kiểu Duolingo** | Unit nhiều màu, bài học mở khoá lần lượt, sao theo độ chính xác, XP, chuỗi ngày học 🔥, 5 tim ❤️ mỗi bài, câu sai được hỏi lại cuối bài. |
| 🧩 **8 dạng bài tập** | Thẻ từ mới · chọn nghĩa · chọn từ theo nghĩa · nghe và chọn · điền chỗ trống · xếp chữ thành câu (dịch Việt→Anh) · luyện nói · nối cặp. |
| 🔊 **Phát âm giọng AI chuẩn** | Mỗi từ / câu đều có nút nghe thường và nghe chậm 🐢. Dùng OpenAI TTS (nếu có khoá) và cache lại cho mọi người; nếu không, dùng giọng neural en‑US có sẵn trong trình duyệt. |
| 🎤 **Chấm phát âm** | Nhận diện giọng nói (Chrome/Edge), tô màu từ đọc đúng/sai, đạt khi khớp ≥ 70%. |
| 💬 **Gia sư chatbot** | Hỏi đáp, sửa câu, luyện hội thoại nhập vai theo đúng từ vựng của chủ đề và bài đang học. |
| 📒 **Sổ từ vựng** | IPA, từ loại, nghĩa tiếng Việt, câu ví dụ, mẹo ngữ pháp từng bài. |
| 🔁 **Ôn tập** | Trộn từ của các bài đã học. |

## Chạy trên máy

Cần Node.js ≥ 20.6.

```bash
git clone <repo-url> englingo && cd englingo
```

```bash
npm install
```

```bash
cp .env.example .env
```

Mở `.env`, điền `ANTHROPIC_API_KEY` (tạo tại https://console.anthropic.com). Có thể thêm `OPENAI_API_KEY` để có giọng đọc AI cao cấp.

```bash
npm start
```

Mở http://localhost:3000.

## Tạo học phần "Tiếng Anh chuyên ngành Kỹ thuật"

1. Vào **＋ Tạo chủ đề mới**.
2. Tên chủ đề: `Tiếng Anh chuyên ngành Kỹ thuật` (hoặc tách nhỏ: *Cơ khí*, *Điện – Điện tử*, *Xây dựng*…).
3. Trình độ: thường **B1** cho sinh viên năm 2–3; chọn **8–12 unit** nếu tải cả cuốn giáo trình.
4. Tải file giáo trình (PDF/DOCX). Ghi chú cho AI, ví dụ: *"Tập trung thuật ngữ cơ khí, học viên là sinh viên kỹ thuật"*.
5. Bấm **✨ Soạn khoá học bằng AI** – khi xong, chủ đề xuất hiện trong thư viện cho mọi người.

> Mẹo: sách dày nên tách mỗi phần/chương thành một chủ đề riêng — AI bám nội dung sát hơn và bài học không bị quá tải.

## Triển khai lên Internet

- **Render.com**: kết nối repo GitHub, Render tự đọc `render.yaml` (có ổ đĩa lưu chủ đề). Điền `ANTHROPIC_API_KEY` (và `OPENAI_API_KEY` nếu dùng).
- **Docker**:

```bash
docker build -t englingo .
```

```bash
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=... -v englingo-data:/data englingo
```

Chủ đề được lưu thành các file JSON trong `DATA_DIR` (mặc định `./data/topics`). Hãy sao lưu thư mục này.

## Cấu trúc mã

```
server/
  index.js      API: thư viện chủ đề, tải tài liệu, TTS, gia sư (SSE)
  generator.js  Claude đọc tài liệu → khung khoá học (JSON có schema)
  tutor.js      Gia sư chatbot theo chủ đề
  tts.js        Phát âm AI + cache mp3
  store.js      Lưu chủ đề dạng JSON
public/
  index.html, styles.css, app.js   Giao diện (không cần build)
  exercises.js  Sinh 8 dạng bài tập từ từ vựng + câu mẫu
test/           node --test
```

AI chỉ cần soạn **từ vựng + câu mẫu + mẹo** cho mỗi bài; các dạng bài tập được sinh tự động ở trình duyệt,
nên mỗi lần học lại là một thứ tự câu hỏi mới và chi phí AI chỉ phát sinh một lần cho mỗi chủ đề.

Tiến độ học (XP, chuỗi ngày, bài đã xong) lưu trên trình duyệt của từng học viên.

## Lệnh

```bash
npm test
```

## Giấy phép

MIT
