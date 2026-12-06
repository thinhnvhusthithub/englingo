import { buildLesson, buildReview, checkAnswer, speechScore, normalize, mulberry32 } from "./exercises.js";
import { buildPrompt, parseCourseText, validateCourse, slugify, LEVELS } from "./course-format.js";

// Repo GitHub chứa khoá học (tự nhận khi chạy trên <owner>.github.io/<repo>/).
const DEFAULT_REPO = "thinhnvhusthithub/englingo";
const REPO = location.hostname.endsWith(".github.io")
  ? `${location.hostname.split(".")[0]}/${location.pathname.split("/").filter(Boolean)[0] || ""}`
  : DEFAULT_REPO;

const $app = document.getElementById("app");
const UNIT_COLORS = ["#58cc02", "#ce82ff", "#00cd9c", "#1cb0f6", "#ff9600", "#ff4b4b", "#2b70c9", "#cc348d"];
const NODE_ICONS = ["⭐", "📖", "🎧", "🗣️", "🏆"];
const MAX_HEARTS = 5;
const DRAFT = "__xem-truoc";

// ---------------- tiện ích ----------------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const h = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const enc = encodeURIComponent;

// ---------------- dữ liệu khoá học (file tĩnh trong thư mục courses/) ----------------
let indexCache = null;
const courseCache = new Map();
let draft = null; // khoá học giảng viên đang xem trước

async function loadIndex() {
  if (indexCache) return indexCache;
  try {
    const r = await fetch(`courses/index.json?t=${Date.now()}`, { cache: "no-store" });
    if (r.ok) {
      const list = await r.json();
      if (list.length) return (indexCache = list);
    }
  } catch {}
  // Dự phòng: đọc danh sách file trực tiếp từ GitHub (khi chưa có index.json)
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/contents/courses`);
    if (!r.ok) return (indexCache = []);
    const files = (await r.json()).filter((f) => f.name.endsWith(".json") && f.name !== "index.json");
    const list = [];
    for (const f of files) {
      try {
        const c = validateCourse(await (await fetch(f.download_url)).json());
        if (!c.errors.length) list.push({ file: f.name, title: c.course.title, level: c.course.level, description: c.course.description, ...c.stats });
      } catch {}
    }
    return (indexCache = list);
  } catch {
    return (indexCache = []);
  }
}

async function loadCourse(id) {
  if (id === DRAFT) {
    if (!draft) throw new Error("Chưa có khoá học nháp để xem trước.");
    return draft;
  }
  if (courseCache.has(id)) return courseCache.get(id);
  let r = await fetch(`courses/${enc(id)}.json`);
  if (!r.ok) r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/courses/${enc(id)}.json`);
  if (!r.ok) throw new Error("Không tìm thấy khoá học này.");
  const { course, errors } = validateCourse(await r.json());
  if (errors.length) throw new Error("File khoá học bị lỗi: " + errors.join("; "));
  course.id = id;
  courseCache.set(id, course);
  return course;
}

// ---------------- tiến độ học viên (lưu trên trình duyệt) ----------------
const STORE_KEY = "englingo-progress-v1";
let progress = { name: "", xp: 0, streak: 0, lastDay: "", done: {} };
try { Object.assign(progress, JSON.parse(localStorage.getItem(STORE_KEY) || "{}")); } catch {}
const saveProgress = () => {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(progress)); } catch {}
  renderStats();
};
const today = () => new Date().toLocaleDateString("sv");
const yesterday = () => new Date(Date.now() - 864e5).toLocaleDateString("sv");
function bumpStreak() {
  if (progress.lastDay === today()) return;
  progress.streak = progress.lastDay === yesterday() ? progress.streak + 1 : 1;
  progress.lastDay = today();
}
const lessonKey = (u, l) => `${u}-${l}`;
const doneOf = (id) => (progress.done[id] ||= {});
function renderStats() {
  const alive = progress.lastDay === today() || progress.lastDay === yesterday();
  document.getElementById("stat-streak").textContent = alive ? progress.streak : 0;
  document.getElementById("stat-xp").textContent = progress.xp;
}

// ---------------- phát âm (giọng AI của trình duyệt) ----------------
let voices = [];
const loadVoices = () => (voices = window.speechSynthesis?.getVoices?.() || []);
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function bestVoice() {
  const en = voices.filter((v) => /^en[-_]US/i.test(v.lang));
  for (const p of [/natural/i, /neural/i, /google us english/i, /aria|jenny|guy|samantha|ava|allison/i]) {
    const v = en.find((x) => p.test(x.name));
    if (v) return v;
  }
  return en[0] || voices.find((v) => /^en/i.test(v.lang));
}
function say(text, slow = false) {
  if (!text || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = bestVoice();
  if (v) u.voice = v;
  u.lang = "en-US";
  u.rate = slow ? 0.6 : 0.95;
  speechSynthesis.speak(u);
}

let actx;
function beep(ok) {
  try {
    actx ||= new AudioContext();
    (ok ? [660, 880] : [220, 180]).forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.1;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      o.connect(g).connect(actx.destination);
      o.start(t); o.stop(t + 0.2);
    });
  } catch {}
}

// ---------------- router ----------------
async function route() {
  document.body.classList.remove("lesson-mode");
  window.scrollTo(0, 0);
  const [, view, ...args] = location.hash.replace(/^#/, "").split("/");
  const id = args[0] ? decodeURIComponent(args[0]) : "";
  try {
    if (view === "giang-vien") return renderTeacher();
    if (view === "course") return await renderCourse(id);
    if (view === "words") return await renderWords(id);
    if (view === "lesson") return await renderLesson(id, +args[1], +args[2]);
    if (view === "review") return await renderLesson(id, -1, -1);
    return await renderHome();
  } catch (e) {
    $app.innerHTML = `<div class="notice err">${esc(e.message)}</div><p><a href="#/">← Về trang chủ</a></p>`;
  }
}
window.addEventListener("hashchange", route);

// ---------------- trang chủ ----------------
async function renderHome() {
  $app.innerHTML = `
    <section class="hero">
      <div>
        <h1>Học tiếng Anh theo giáo trình của lớp</h1>
        <p>Mỗi bài 5 phút: học từ mới, nghe phát âm, điền từ, xếp câu, luyện nói và nối cặp — theo lộ trình giảng viên đã soạn.</p>
        <a class="btn btn-ghost" href="#/giang-vien">Dành cho giảng viên →</a>
      </div>
      <div class="mascot">🦉</div>
    </section>
    <div class="section-head"><h2>Khoá học</h2><input class="search" id="search" placeholder="🔍 Tìm khoá học…" /></div>
    <div class="grid" id="grid"><div class="spinner"></div></div>`;
  const list = await loadIndex();
  const grid = document.getElementById("grid");
  const draw = (q = "") => {
    const items = list.filter((c) => normalize(`${c.title} ${c.description}`).includes(normalize(q)));
    if (!items.length) {
      grid.innerHTML = list.length
        ? `<p class="muted">Không tìm thấy khoá học phù hợp.</p>`
        : `<a class="card" href="#/giang-vien"><div class="icon">📤</div><h3>Chưa có khoá học nào</h3><p>Giảng viên hãy đăng giáo trình đầu tiên — xem hướng dẫn tại trang dành cho giảng viên.</p></a>`;
      return;
    }
    grid.innerHTML = "";
    for (const c of items) {
      const id = c.file.replace(/\.json$/, "");
      const done = Object.keys(progress.done[id] || {}).length;
      const pct = c.lessons ? Math.round((done / c.lessons) * 100) : 0;
      grid.append(h(`<a class="card" href="#/course/${enc(id)}">
        <h3>${esc(c.title)}</h3>
        <div class="badges"><span class="badge level">${esc(c.level)}</span><span class="badge">${c.units} unit · ${c.lessons} bài · ${c.words} từ</span></div>
        <p>${esc(c.description)}</p>
        <div class="bar"><i style="width:${pct}%"></i></div><div class="small muted">Tiến độ của bạn: ${pct}%</div></a>`));
    }
  };
  draw();
  document.getElementById("search").oninput = (e) => draw(e.target.value);
}

// ---------------- trang giảng viên ----------------
function renderTeacher() {
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem("englingo-teacher") || "{}"); } catch { return {}; } })();
  $app.innerHTML = `
    <p><a href="#/">← Trang chủ</a></p>
    <h1>Đăng giáo trình mới</h1>
    <p class="muted">Ba bước, không cần cài đặt, không mất phí. AI (claude.ai bản miễn phí) đọc giáo trình và soạn bài; trang này kiểm tra, cho bạn học thử, rồi bạn tải file lên GitHub.</p>

    <section class="step">
      <h2><span class="num">1</span> Tạo lời nhắc cho AI</h2>
      <div class="form">
        <label>Tên khoá học <input id="t-title" maxlength="120" placeholder="VD: Tiếng Anh chuyên ngành Kỹ thuật" value="${esc(saved.title || "")}"></label>
        <div class="row2">
          <label>Trình độ <select id="t-level">${LEVELS.map((l) => `<option ${l === (saved.level || "B1") ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <label>Số unit <select id="t-units">${["4", "6", "8", "10"].map((n) => `<option ${n === (saved.units || "6") ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        </div>
        <label>Chỉ soạn một phần? (tuỳ chọn) <input id="t-part" placeholder="VD: Chương 1 đến 4" value="${esc(saved.part || "")}"></label>
        <textarea id="t-prompt" readonly rows="6"></textarea>
        <div class="row-btns">
          <button class="btn btn-blue" id="t-copy">📋 Sao chép lời nhắc</button>
          <a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Mở claude.ai ↗</a>
        </div>
        <ol class="how">
          <li>Mở <b>claude.ai</b> (đăng nhập tài khoản miễn phí), bấm 📎 để <b>đính kèm file giáo trình</b> (PDF, Word…).</li>
          <li>Dán lời nhắc vừa sao chép rồi gửi. Chờ AI trả về một khối JSON.</li>
          <li>Bấm nút <b>Copy</b> của khối JSON đó, rồi sang bước 2.</li>
        </ol>
        <p class="small muted">Sách dày: soạn nhiều lần, mỗi lần một phần (điền ô “Chỉ soạn một phần”), rồi dán nối từng phần ở bước 2.</p>
      </div>
    </section>

    <section class="step">
      <h2><span class="num">2</span> Dán kết quả và học thử</h2>
      <div class="form">
        <textarea id="t-json" rows="7" placeholder='Dán khối JSON AI trả về vào đây (bắt đầu bằng {"title": …)'></textarea>
        <div class="row-btns">
          <button class="btn btn-green" id="t-add">Kiểm tra & thêm vào khoá</button>
          <button class="btn" id="t-reset">Làm lại từ đầu</button>
        </div>
        <div id="t-status"></div>
      </div>
    </section>

    <section class="step" id="t-step3" hidden>
      <h2><span class="num">3</span> Đăng lên GitHub</h2>
      <div class="form">
        <label>Tên file <input id="t-file" maxlength="60"></label>
        <div class="row-btns">
          <button class="btn btn-green" id="t-download">⬇ Tải file khoá học</button>
          <a class="btn btn-blue" id="t-upload" target="_blank" rel="noopener" href="https://github.com/${REPO}/upload/main/courses">Mở trang tải lên GitHub ↗</a>
        </div>
        <ol class="how">
          <li>Bấm <b>Tải file khoá học</b> để lưu file <code>.json</code> về máy.</li>
          <li>Bấm <b>Mở trang tải lên GitHub</b>, kéo file vừa tải vào, rồi bấm <b>Commit changes</b>.</li>
          <li>Khoảng 1–2 phút sau khoá học xuất hiện trên trang chủ cho mọi sinh viên.</li>
        </ol>
        <p class="small muted">Cần quyền ghi vào repo <code>${esc(REPO)}</code>. Chủ repo thêm giảng viên khác tại Settings → Collaborators. Muốn sửa hoặc xoá khoá học: mở thư mục <a href="https://github.com/${REPO}/tree/main/courses" target="_blank" rel="noopener">courses</a> trên GitHub.</p>
      </div>
    </section>`;

  const $ = (id) => document.getElementById(id);
  const remember = () => sessionStorage.setItem("englingo-teacher", JSON.stringify({ title: $("t-title").value, level: $("t-level").value, units: $("t-units").value, part: $("t-part").value }));
  const updatePrompt = () => {
    $("t-prompt").value = buildPrompt({ title: $("t-title").value.trim() || "Tiếng Anh chuyên ngành", level: $("t-level").value, units: $("t-units").value, part: $("t-part").value.trim() });
    remember();
  };
  ["t-title", "t-level", "t-units", "t-part"].forEach((id) => ($(id).oninput = updatePrompt));
  updatePrompt();
  $("t-copy").onclick = async () => {
    try { await navigator.clipboard.writeText($("t-prompt").value); $("t-copy").textContent = "✔ Đã sao chép"; }
    catch { $("t-prompt").select(); $("t-copy").textContent = "Nhấn Ctrl+C để sao chép"; }
    setTimeout(() => ($("t-copy").textContent = "📋 Sao chép lời nhắc"), 2500);
  };

  const showDraft = (warnings = []) => {
    if (!draft) { $("t-status").innerHTML = ""; $("t-step3").hidden = true; return; }
    const lessons = draft.units.reduce((n, u) => n + u.lessons.length, 0);
    const words = draft.units.reduce((n, u) => n + u.lessons.reduce((m, l) => m + l.vocabulary.length, 0), 0);
    $("t-status").innerHTML = `<div class="notice ok">✔ <b>${esc(draft.title)}</b> (${esc(draft.level)}): ${draft.units.length} unit · ${lessons} bài · ${words} từ.
      <a href="#/course/${DRAFT}">Học thử ngay →</a></div>
      ${warnings.length ? `<details class="small"><summary>${warnings.length} lưu ý</summary><ul>${warnings.slice(0, 30).map((w) => `<li>${esc(w)}</li>`).join("")}</ul></details>` : ""}`;
    $("t-step3").hidden = false;
    if (!$("t-file").value) $("t-file").value = slugify(draft.title);
  };
  $("t-add").onclick = () => {
    try {
      const { course, errors, warnings } = validateCourse(parseCourseText($("t-json").value));
      if (errors.length) throw new Error(errors.join("; "));
      if (draft) {
        draft.units.push(...course.units);
        if (!draft.description) draft.description = course.description;
      } else {
        draft = { ...course, id: DRAFT };
        if ($("t-title").value.trim()) draft.title = $("t-title").value.trim();
      }
      $("t-json").value = "";
      showDraft(warnings);
    } catch (e) {
      $("t-status").innerHTML = `<div class="notice err">${esc(e.message)}</div>`;
    }
  };
  $("t-reset").onclick = () => { draft = null; $("t-file").value = ""; showDraft(); };
  $("t-download").onclick = () => {
    const name = slugify($("t-file").value || draft.title);
    $("t-file").value = name;
    const { id, ...data } = draft;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  showDraft();
}

// ---------------- lộ trình khoá học ----------------
async function renderCourse(id) {
  const t = await loadCourse(id);
  const isDraft = id === DRAFT;
  const done = isDraft ? {} : doneOf(id);
  const order = t.units.flatMap((u, ui) => u.lessons.map((_, li) => [ui, li]));
  const firstOpen = isDraft ? -1 : order.findIndex(([u, l]) => !done[lessonKey(u, l)]);
  const finished = order.filter(([u, l]) => done[lessonKey(u, l)]).length;

  $app.innerHTML = `
    ${isDraft ? `<div class="notice">Bản xem trước của giảng viên — tiến độ không được lưu. <a href="#/giang-vien">← Quay lại trang giảng viên</a></div>` : `<p><a href="#/">← Khoá học</a></p>`}
    <div class="topic-head">
      <div><h1>${esc(t.title)}</h1><div class="muted">${esc(t.description)}</div>
        <div class="badges" style="margin-top:6px"><span class="badge level">${esc(t.level)}</span><span class="badge">${finished}/${order.length} bài đã xong</span></div></div>
      <div class="actions">
        <a class="btn btn-sm" href="#/words/${enc(id)}">📒 Sổ từ vựng</a>
        ${finished ? `<a class="btn btn-sm btn-blue" href="#/review/${enc(id)}">🔁 Ôn tập</a>` : ""}
      </div>
    </div>
    <div id="units"></div>`;
  const $units = document.getElementById("units");
  t.units.forEach((u, ui) => {
    const color = UNIT_COLORS[ui % UNIT_COLORS.length];
    const unit = h(`<section class="unit">
      <div class="unit-banner" style="background:${color}"><div><div class="small" style="font-weight:800;opacity:.85">UNIT ${ui + 1}</div><h2>${esc(u.title)}</h2><p>${esc(u.description)}</p></div></div>
      <div class="path"></div></section>`);
    const path = unit.querySelector(".path");
    u.lessons.forEach((l, li) => {
      const idx = order.findIndex(([a, b]) => a === ui && b === li);
      const isDone = !!done[lessonKey(ui, li)];
      const unlocked = isDone || firstOpen === -1 || idx <= firstOpen;
      const node = h(`<div class="node-wrap ${idx === firstOpen ? "current" : ""}" style="transform:translateX(${Math.round(Math.sin(idx * 1.1) * 70)}px)">
        <button class="node ${unlocked ? "" : "locked"}" style="background:${color}" title="${esc(l.goal)}">${isDone ? "✔" : unlocked ? NODE_ICONS[li % NODE_ICONS.length] : "🔒"}</button>
        <div class="node-label">${esc(l.title)}</div>
        ${isDone ? `<div class="stars">${"⭐".repeat(done[lessonKey(ui, li)])}</div>` : ""}</div>`);
      node.querySelector("button").onclick = () => {
        if (unlocked) location.hash = `#/lesson/${enc(id)}/${ui}/${li}`;
        else node.querySelector(".node-label").textContent = "🔒 Hoàn thành bài trước để mở khoá";
      };
      path.append(node);
    });
    $units.append(unit);
  });
}

// ---------------- sổ từ vựng ----------------
async function renderWords(id) {
  const t = await loadCourse(id);
  $app.innerHTML = `<p><a href="#/course/${enc(id)}">← ${esc(t.title)}</a></p><h1>📒 Sổ từ vựng</h1><div id="w"></div>`;
  const w = document.getElementById("w");
  t.units.forEach((u, ui) => u.lessons.forEach((l) => {
    w.append(h(`<h3 style="margin-top:22px">Unit ${ui + 1} · ${esc(l.title)}</h3>`));
    if (l.tipVi) w.append(h(`<div class="tip">💡 ${esc(l.tipVi)}</div>`));
    const box = h(`<div class="vocab-table"></div>`);
    l.vocabulary.forEach((v) => {
      const row = h(`<div class="vocab-row"><button class="speaker" aria-label="Nghe">🔊</button><div>
        <span class="w">${esc(v.word)}</span> <span class="meta">${esc(v.ipa)} · ${esc(v.partOfSpeech)}</span>
        <div><b>${esc(v.meaningVi)}</b></div>
        <div class="small">${esc(v.example)} <button class="icon-btn small ex-say" aria-label="Nghe câu">🔈</button></div>
        <div class="small muted">${esc(v.exampleVi)}</div></div></div>`);
      row.querySelector(".speaker").onclick = () => say(v.word);
      row.querySelector(".ex-say").onclick = () => say(v.example);
      box.append(row);
    });
    w.append(box);
  }));
}

// ---------------- màn hình làm bài ----------------
async function renderLesson(id, ui, li) {
  const t = await loadCourse(id);
  const review = ui < 0;
  const rng = mulberry32(Date.now());
  const done = id === DRAFT ? {} : doneOf(id);
  const steps = review
    ? buildReview(t, Object.keys(done).map((k) => k.split("-").map(Number)), rng)
    : buildLesson(t, ui, li, rng);
  const back = `#/course/${enc(id)}`;
  if (!steps.length) { location.hash = back; return; }

  document.body.classList.add("lesson-mode");
  const state = { i: 0, hearts: MAX_HEARTS, mistakes: 0, graded: 0, queue: steps.slice(), start: Date.now() };
  const total = steps.length;
  $app.innerHTML = `<div class="lesson">
      <div class="lesson-top">
        <a class="icon-btn" href="${back}" title="Thoát" aria-label="Thoát">✕</a>
        <div class="bar"><i id="pbar" style="width:0%"></i></div>
        <div class="hearts">❤️ <span id="hearts">${MAX_HEARTS}</span></div>
      </div>
      <div id="stage"></div>
    </div>
    <div class="lesson-foot" id="foot"><div class="inner"><div class="feedback" id="fb"></div><button class="btn btn-green" id="next" disabled>Kiểm tra</button></div></div>`;
  const $stage = document.getElementById("stage"), $foot = document.getElementById("foot"),
    $fb = document.getElementById("fb"), $next = document.getElementById("next");
  let current = null, phase = "answer";

  const finish = () => {
    const accuracy = state.graded ? Math.round(((state.graded - state.mistakes) / state.graded) * 100) : 100;
    const stars = accuracy >= 90 ? 3 : accuracy >= 70 ? 2 : 1;
    const xp = (review ? 5 : 10) + (state.mistakes === 0 ? 5 : 0);
    if (id !== DRAFT) {
      progress.xp += xp;
      bumpStreak();
      if (!review) done[lessonKey(ui, li)] = Math.max(done[lessonKey(ui, li)] || 0, stars);
      saveProgress();
    }
    beep(true);
    const secs = Math.round((Date.now() - state.start) / 1000);
    document.getElementById("pbar").style.width = "100%";
    $foot.className = "lesson-foot"; $fb.innerHTML = "";
    $stage.innerHTML = `<div class="result"><div class="big">🎉</div><h1>${review ? "Ôn tập xong!" : "Hoàn thành bài học!"}</h1>
      <div class="result-stats">
        <div class="result-stat"><div class="h">TỔNG XP</div><div class="v">⚡ ${xp}</div></div>
        <div class="result-stat g"><div class="h">CHÍNH XÁC</div><div class="v">🎯 ${accuracy}%</div></div>
        <div class="result-stat b"><div class="h">THỜI GIAN</div><div class="v">⏱ ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}</div></div>
      </div><div style="font-size:30px">${"⭐".repeat(stars)}</div></div>`;
    $next.disabled = false; $next.textContent = "Tiếp tục"; $next.className = "btn btn-green";
    $next.onclick = () => (location.hash = back);
  };
  const fail = () => {
    $foot.className = "lesson-foot"; $fb.innerHTML = "";
    $stage.innerHTML = `<div class="result"><div class="big">💔</div><h1>Hết tim rồi!</h1><p class="muted">Xem lại Sổ từ vựng rồi thử lại bài này nhé.</p></div>`;
    $next.disabled = false; $next.textContent = "Làm lại"; $next.className = "btn btn-green";
    $next.onclick = () => renderLesson(id, ui, li);
  };
  const show = () => {
    if (state.i >= state.queue.length) return finish();
    phase = "answer";
    const ex = state.queue[state.i];
    document.getElementById("pbar").style.width = `${Math.min(100, (state.i / Math.max(total, state.queue.length)) * 100)}%`;
    $foot.className = "lesson-foot"; $fb.innerHTML = "";
    $next.className = "btn btn-green";
    $next.textContent = ex.type === "intro" ? "Tiếp tục" : "Kiểm tra";
    $next.disabled = ex.type !== "intro";
    $stage.innerHTML = "";
    current = renderExercise(ex, $stage, (ready) => ($next.disabled = !ready), () => phase === "answer" && $next.click());
    $next.onclick = onNext;
  };
  const onNext = () => {
    const ex = state.queue[state.i];
    if (phase === "answer" && ex.type !== "intro" && ex.type !== "match") {
      const ok = current.skipped || checkAnswer(ex, current.getResponse());
      state.graded++;
      phase = "feedback";
      current.reveal?.(ok);
      beep(ok);
      if (ok) {
        $foot.className = "lesson-foot right";
        $fb.innerHTML = `<h3>${["Tuyệt vời!", "Chính xác!", "Giỏi lắm!", "Xuất sắc!"][state.i % 4]}</h3>${ex.full ? `<p>${esc(ex.full)}</p>` : ""}`;
      } else {
        state.mistakes++; state.hearts--;
        document.getElementById("hearts").textContent = state.hearts;
        state.queue.push(ex);
        $foot.className = "lesson-foot wrong";
        $fb.innerHTML = `<h3>Đáp án đúng:</h3><p>${esc(ex.full || ex.answer)}</p>`;
      }
      if (ex.full) say(ex.full);
      $next.disabled = false; $next.textContent = "Tiếp tục";
      $next.className = ok ? "btn btn-green" : "btn btn-red";
      return;
    }
    if (state.hearts <= 0) return fail();
    state.i++;
    show();
  };
  document.onkeydown = (e) => {
    if (!document.body.classList.contains("lesson-mode")) return;
    if (e.key === "Enter" && !$next.disabled && document.activeElement?.tagName !== "BUTTON") { e.preventDefault(); $next.click(); }
    else if (/^[1-9]$/.test(e.key) && phase === "answer") current?.pickIndex?.(+e.key - 1);
  };
  show();
}

function speakerButtons(text, big = false) {
  const wrap = h(`<div class="speak-row"></div>`);
  const b1 = h(`<button class="speaker ${big ? "big" : ""}" aria-label="Nghe">🔊</button>`);
  const b2 = h(`<button class="speaker slow" aria-label="Nghe chậm">🐢</button>`);
  b1.onclick = () => say(text);
  b2.onclick = () => say(text, true);
  wrap.append(b1, b2);
  return wrap;
}
const shuffle2 = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

function renderExercise(ex, $stage, setReady, submit) {
  const api = { skipped: false };
  if (ex.type === "intro") {
    const v = ex.vocab;
    const card = h(`<div class="intro-card"><span class="new-tag">TỪ MỚI</span>
      <div class="word">${esc(v.word)}</div><div class="ipa">${esc(v.ipa)} · <i>${esc(v.partOfSpeech)}</i></div>
      <div class="sp"></div><div class="vi">${esc(v.meaningVi)}</div>
      <div class="ex">“${esc(v.example)}” <button class="icon-btn" aria-label="Nghe câu ví dụ">🔈</button></div>
      <div class="muted">${esc(v.exampleVi)}</div></div>`);
    card.querySelector(".sp").append(speakerButtons(v.word, true));
    card.querySelector(".icon-btn").onclick = () => say(v.example);
    $stage.append(card);
    setTimeout(() => say(v.word), 250);
    return api;
  }
  $stage.append(h(`<h2 class="ex-title">${esc(ex.title)}</h2>`));

  if (ex.type === "choice" || ex.type === "listen" || ex.type === "fill") {
    if (ex.type === "listen") {
      const s = speakerButtons(ex.speak, true);
      s.style.marginBottom = "26px";
      $stage.append(s);
      setTimeout(() => say(ex.speak), 250);
    } else if (ex.type === "fill") {
      $stage.append(h(`<div class="fill-sentence">${esc(ex.prompt).replace("_____", `<span class="blank" id="blank">&nbsp;</span>`)}</div>`));
      $stage.append(h(`<p class="muted" style="margin-top:0">${esc(ex.hint)}</p>`));
    } else {
      const row = h(`<div class="prompt-row"></div>`);
      if (ex.speak) { const b = h(`<button class="speaker" aria-label="Nghe">🔊</button>`); b.onclick = () => say(ex.speak); row.append(b); setTimeout(() => say(ex.speak), 250); }
      row.append(h(`<div class="bubble">${esc(ex.prompt)}</div>`));
      $stage.append(row);
    }
    const box = h(`<div class="options ${ex.options.every((o) => o.length < 28) ? "two" : ""}"></div>`);
    let chosen = null;
    const buttons = ex.options.map((o, i) => {
      const b = h(`<button class="option"><span class="key">${i + 1}</span><span>${esc(o)}</span></button>`);
      b.onclick = () => {
        buttons.forEach((x) => x.classList.remove("sel"));
        b.classList.add("sel");
        chosen = o;
        if (ex.speakOptions || ex.type === "listen") say(o);
        const blank = document.getElementById("blank");
        if (blank) blank.textContent = o;
        setReady(true);
      };
      box.append(b);
      return b;
    });
    $stage.append(box);
    api.pickIndex = (i) => buttons[i]?.click();
    api.getResponse = () => chosen;
    api.reveal = () => buttons.forEach((b, i) => {
      b.disabled = true;
      if (normalize(ex.options[i]) === normalize(ex.answer)) b.classList.add("right");
      else if (ex.options[i] === chosen) b.classList.add("wrong");
    });
    return api;
  }

  if (ex.type === "arrange") {
    $stage.append(h(`<div class="prompt-row"><div class="bubble">${esc(ex.prompt)}</div></div>`));
    const line = h(`<div class="answer-line"></div>`), bank = h(`<div class="tiles"></div>`);
    $stage.append(line, bank);
    const picked = [];
    const tiles = ex.tiles.map((w) => {
      const b = h(`<button class="tile">${esc(w)}</button>`);
      b.onclick = () => {
        if (b.classList.contains("used")) return;
        b.classList.add("used");
        say(w);
        const chip = h(`<button class="tile">${esc(w)}</button>`);
        const entry = { w, chip };
        chip.onclick = () => { b.classList.remove("used"); chip.remove(); picked.splice(picked.indexOf(entry), 1); setReady(picked.length > 0); };
        picked.push(entry);
        line.append(chip);
        setReady(true);
      };
      bank.append(b);
      return b;
    });
    api.getResponse = () => picked.map((p) => p.w).join(" ");
    api.reveal = () => [...tiles, ...picked.map((p) => p.chip)].forEach((b) => (b.disabled = true));
    return api;
  }

  if (ex.type === "speak") {
    const row = h(`<div class="prompt-row"></div>`);
    row.append(speakerButtons(ex.prompt));
    row.append(h(`<div><div class="bubble">${esc(ex.prompt)}</div><div class="muted small" style="margin-top:6px">${esc(ex.hint)}</div></div>`));
    $stage.append(row);
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const heard = h(`<div class="heard"></div>`);
    let transcript = "";
    if (!Rec) {
      $stage.append(h(`<div class="notice">Trình duyệt này chưa hỗ trợ chấm phát âm (hãy dùng Chrome hoặc Edge). Hãy đọc to câu trên rồi bấm “Kiểm tra”.</div>`));
      api.skipped = true;
      setReady(true);
    } else {
      const mic = h(`<button class="mic">🎤 Nhấn để nói</button>`);
      const skip = h(`<button class="btn btn-ghost btn-sm" style="margin-top:10px">Không nói được lúc này</button>`);
      $stage.append(mic, heard, skip);
      let rec;
      mic.onclick = () => {
        if (rec) return rec.stop();
        rec = new Rec();
        rec.lang = "en-US"; rec.interimResults = true; rec.maxAlternatives = 3;
        mic.classList.add("rec"); mic.textContent = "● Đang nghe… (nhấn để dừng)";
        rec.onresult = (e) => {
          const last = e.results[e.results.length - 1];
          const head = [...e.results].slice(0, -1).map((r) => r[0].transcript);
          const best = last.isFinal ? [...last].map((a) => a.transcript).sort((a, b) => speechScore(ex.answer, b) - speechScore(ex.answer, a))[0] : last[0].transcript;
          transcript = [...head, best].join(" ");
          const want = new Set(normalize(ex.answer).split(" "));
          heard.innerHTML = "Bạn nói: " + transcript.split(/\s+/).map((w) => `<span class="${want.has(normalize(w)) ? "ok" : "miss"}">${esc(w)}</span>`).join(" ");
          setReady(!!transcript.trim());
        };
        rec.onerror = (e) => { heard.textContent = `Không nghe rõ (${e.error}). Hãy thử lại.`; };
        rec.onend = () => { rec = null; mic.classList.remove("rec"); mic.textContent = "🎤 Nói lại"; };
        rec.start();
      };
      skip.onclick = () => { api.skipped = true; transcript = ex.answer; setReady(true); submit(); };
    }
    api.getResponse = () => transcript;
    api.reveal = (ok) => {
      if (!api.skipped) heard.insertAdjacentHTML("beforeend", `<div class="small muted">Độ khớp phát âm: ${Math.round(speechScore(ex.answer, transcript) * 100)}% ${ok ? "" : "(cần ≥ 70%)"}</div>`);
    };
    return api;
  }

  if (ex.type === "match") {
    const wrap = h(`<div class="match"><div class="col"></div><div class="col"></div></div>`);
    $stage.append(wrap);
    let sel = null, matched = 0;
    const make = (text, side, col) => {
      const b = h(`<button class="option">${esc(text)}</button>`);
      b.dataset.side = side; b.dataset.text = text;
      b.onclick = () => {
        if (b.classList.contains("done")) return;
        if (side === "en") say(text);
        if (!sel || sel.dataset.side === side) { sel?.classList.remove("sel"); sel = b; b.classList.add("sel"); return; }
        const en = side === "en" ? text : sel.dataset.text, vi = side === "vi" ? text : sel.dataset.text;
        const ok = ex.pairs.some((p) => p.en === en && p.vi === vi);
        const pair = [sel, b];
        sel = null;
        pair.forEach((x) => { x.classList.remove("sel"); x.classList.add(ok ? "right" : "wrong"); });
        setTimeout(() => pair.forEach((x) => { x.classList.remove("right", "wrong"); if (ok) x.classList.add("done"); }), 450);
        if (ok && ++matched === ex.pairs.length) { setReady(true); setTimeout(submit, 600); }
      };
      wrap.children[col].append(b);
    };
    shuffle2(ex.pairs.map((p) => p.en)).forEach((x) => make(x, "en", 0));
    shuffle2(ex.pairs.map((p) => p.vi)).forEach((x) => make(x, "vi", 1));
    return api;
  }
  return api;
}

renderStats();
route();
