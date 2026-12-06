import { buildLesson, buildReview, checkAnswer, speechScore, normalize, mulberry32 } from "./exercises.js";

const $app = document.getElementById("app");
const UNIT_COLORS = ["#58cc02", "#ce82ff", "#00cd9c", "#1cb0f6", "#ff9600", "#ff4b4b", "#2b70c9", "#cc348d"];
const NODE_ICONS = ["⭐", "📖", "🎧", "🗣️", "🏆"];
const MAX_HEARTS = 5;

let config = { ai: false, tts: false };
const topicCache = new Map();

// ---------------- tiện ích ----------------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const h = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = `Lỗi ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}
async function loadTopic(id, fresh = false) {
  if (!fresh && topicCache.has(id)) return topicCache.get(id);
  const t = await api(`/api/topics/${encodeURIComponent(id)}`);
  if (t.status === "ready") topicCache.set(id, t);
  return t;
}

// ---------------- tiến độ học viên (lưu trên trình duyệt) ----------------
const STORE_KEY = "englingo-progress-v1";
const progress = Object.assign(
  { name: "", xp: 0, streak: 0, lastDay: "", done: {} },
  JSON.parse(localStorage.getItem(STORE_KEY) || "{}"),
);
const saveProgress = () => {
  localStorage.setItem(STORE_KEY, JSON.stringify(progress));
  renderStats();
};
const today = () => new Date().toLocaleDateString("sv");
function bumpStreak() {
  const d = today();
  if (progress.lastDay === d) return;
  const y = new Date(Date.now() - 86400000).toLocaleDateString("sv");
  progress.streak = progress.lastDay === y ? progress.streak + 1 : 1;
  progress.lastDay = d;
}
const lessonKey = (u, l) => `${u}-${l}`;
const doneOf = (topicId) => (progress.done[topicId] ||= {});
function renderStats() {
  const alive = progress.lastDay === today() || progress.lastDay === new Date(Date.now() - 86400000).toLocaleDateString("sv");
  document.getElementById("stat-streak").textContent = alive ? progress.streak : 0;
  document.getElementById("stat-xp").textContent = progress.xp;
  document.getElementById("stat-name").textContent = progress.name || "Bạn";
}
document.getElementById("btn-profile").onclick = () => {
  const n = prompt("Tên của bạn (hiển thị khi bạn tạo chủ đề mới):", progress.name || "");
  if (n !== null) { progress.name = n.trim().slice(0, 40); saveProgress(); }
};

// ---------------- phát âm (giọng AI) ----------------
let voices = [];
const loadVoices = () => (voices = speechSynthesis?.getVoices?.() || []);
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function bestVoice() {
  const en = voices.filter((v) => /^en[-_]US/i.test(v.lang));
  const pref = [/natural/i, /neural/i, /google us english/i, /aria|jenny|guy|samantha|ava|allison/i];
  for (const p of pref) { const v = en.find((x) => p.test(x.name)); if (v) return v; }
  return en[0] || voices.find((v) => /^en/i.test(v.lang));
}
let currentAudio;
export async function say(text, slow = false) {
  if (!text) return;
  currentAudio?.pause();
  speechSynthesis?.cancel?.();
  if (config.tts) {
    try {
      currentAudio = new Audio(`/api/tts?text=${encodeURIComponent(text)}${slow ? "&slow=1" : ""}`);
      await currentAudio.play();
      return;
    } catch { /* rơi xuống giọng trình duyệt */ }
  }
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  const v = bestVoice();
  if (v) u.voice = v;
  u.lang = "en-US";
  u.rate = slow ? 0.6 : 0.95;
  speechSynthesis.speak(u);
}

// ---------------- âm thanh phản hồi ----------------
let actx;
function beep(ok) {
  try {
    actx ||= new AudioContext();
    const notes = ok ? [660, 880] : [220, 180];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0.12, actx.currentTime + i * 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + i * 0.1 + 0.18);
      o.connect(g).connect(actx.destination);
      o.start(actx.currentTime + i * 0.1); o.stop(actx.currentTime + i * 0.1 + 0.2);
    });
  } catch {}
}

// ---------------- router ----------------
async function route() {
  document.body.classList.remove("lesson-mode");
  window.scrollTo(0, 0);
  const [, view, ...args] = location.hash.replace(/^#/, "").split("/");
  try {
    if (view === "create") return renderCreate();
    if (view === "topic") return await renderTopic(decodeURIComponent(args[0]));
    if (view === "words") return await renderWords(decodeURIComponent(args[0]));
    if (view === "lesson") return await renderLesson(decodeURIComponent(args[0]), +args[1], +args[2]);
    if (view === "review") return await renderLesson(decodeURIComponent(args[0]), -1, -1);
    return await renderHome();
  } catch (e) {
    $app.innerHTML = `<div class="notice err">${esc(e.message)}</div><p><a href="#/">← Về trang chủ</a></p>`;
  }
}
window.addEventListener("hashchange", route);

// ---------------- trang chủ / thư viện chủ đề ----------------
let pollTimer;
async function renderHome() {
  clearTimeout(pollTimer);
  hideFab();
  $app.innerHTML = `
    <section class="hero">
      <div>
        <h1>Học tiếng Anh theo chủ đề của riêng bạn</h1>
        <p>Tải lên sách, giáo trình hoặc tài liệu tiếng Anh — AI sẽ soạn thành lộ trình học kiểu Duolingo với từ vựng, nghe, nói, xếp câu và gia sư chatbot.</p>
        <a class="btn btn-green" href="#/create">＋ Tạo chủ đề mới</a>
      </div>
      <div class="mascot">🦉</div>
    </section>
    <div class="section-head">
      <h2>Thư viện chủ đề</h2>
      <input class="search" id="search" placeholder="🔍 Tìm chủ đề…" />
    </div>
    <div class="grid" id="grid"><div class="spinner"></div></div>`;
  const topics = await api("/api/topics");
  const grid = document.getElementById("grid");
  const draw = (q = "") => {
    const list = topics.filter((t) => normalize(`${t.title} ${t.description}`).includes(normalize(q)));
    if (!list.length) {
      grid.innerHTML = topics.length
        ? `<p class="muted">Không tìm thấy chủ đề phù hợp.</p>`
        : `<div class="card" onclick="location.hash='#/create'"><div class="icon">📤</div><h3>Chưa có chủ đề nào</h3><p>Hãy tải tài liệu đầu tiên lên để AI soạn khoá học. Chủ đề sẽ được lưu lại cho mọi người cùng học.</p></div>`;
      return;
    }
    grid.innerHTML = "";
    for (const t of list) {
      const done = Object.keys(progress.done[t.id] || {}).length;
      const pct = t.lessons ? Math.round((done / t.lessons) * 100) : 0;
      const badge =
        t.status === "generating" ? `<span class="badge gen">⏳ AI đang soạn…</span>`
        : t.status === "error" ? `<span class="badge err">Lỗi</span>`
        : `<span class="badge">${t.units} unit · ${t.lessons} bài · ${t.words} từ</span>`;
      const card = h(`
        <div class="card">
          <div class="icon">${esc(t.icon)}</div>
          <h3>${esc(t.title)}</h3>
          <div class="badges"><span class="badge level">${esc(t.level)}</span>${badge}</div>
          <p>${esc(t.status === "error" ? t.error : t.description)}</p>
          ${t.status === "ready" ? `<div class="bar"><i style="width:${pct}%"></i></div><div class="small muted">Tiến độ của bạn: ${pct}%</div>` : ""}
          <div class="small muted">Tạo bởi ${esc(t.createdBy || "Ẩn danh")} · ${esc(t.sourceName || "")}</div>
        </div>`);
      card.onclick = () => (location.hash = `#/topic/${encodeURIComponent(t.id)}`);
      grid.append(card);
    }
  };
  draw();
  document.getElementById("search").oninput = (e) => draw(e.target.value);
  if (topics.some((t) => t.status === "generating")) pollTimer = setTimeout(() => location.hash === "" || location.hash === "#/" ? renderHome() : null, 5000);
}

// ---------------- tạo chủ đề mới ----------------
function renderCreate() {
  hideFab();
  $app.innerHTML = `
    <h1 class="center">Tạo chủ đề mới</h1>
    <p class="center muted">Tài liệu sẽ được AI phân tích để soạn lộ trình học. Chủ đề được lưu vào thư viện chung để nhiều người cùng học.</p>
    ${config.ai ? "" : `<div class="notice err" style="max-width:640px;margin:0 auto 16px">Máy chủ chưa cấu hình ANTHROPIC_API_KEY nên chưa thể soạn khoá học. Xem README để cài đặt.</div>`}
    <form class="form" id="form">
      <label>Tên chủ đề
        <input name="title" required maxlength="120" placeholder="VD: Tiếng Anh chuyên ngành Kỹ thuật – Cơ khí" />
      </label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <label>Trình độ
          <select name="level">
            <option value="A2">A2 – Sơ cấp</option>
            <option value="B1" selected>B1 – Trung cấp</option>
            <option value="B2">B2 – Trung cao cấp</option>
            <option value="C1">C1 – Cao cấp</option>
          </select>
        </label>
        <label>Số unit mong muốn
          <select name="units">
            <option value="auto" selected>Tự động (4–8)</option>
            <option>4</option><option>6</option><option>8</option><option>10</option><option>12</option>
          </select>
        </label>
      </div>
      <div class="drop" id="drop">
        <div style="font-size:42px">📄</div>
        <div><b>Chọn tệp</b> hoặc kéo thả vào đây</div>
        <div class="small muted">PDF, DOCX, TXT, MD · tối đa 20 MB</div>
        <div id="file-name" class="small" style="margin-top:8px;font-weight:800"></div>
        <input type="file" id="file" name="file" accept=".pdf,.docx,.txt,.md" hidden />
      </div>
      <label>…hoặc dán nội dung tài liệu
        <textarea name="text" placeholder="Dán nội dung chương sách / bài đọc tiếng Anh vào đây"></textarea>
      </label>
      <label>Ghi chú cho AI (tuỳ chọn)
        <input name="notes" maxlength="1000" placeholder="VD: tập trung vào thuật ngữ, học viên là sinh viên năm 2 ngành cơ khí" />
      </label>
      <div id="form-msg"></div>
      <button class="btn btn-green btn-block" id="submit" ${config.ai ? "" : "disabled"}>✨ Soạn khoá học bằng AI</button>
    </form>`;
  const drop = document.getElementById("drop"), file = document.getElementById("file");
  const showName = () => (document.getElementById("file-name").textContent = file.files[0] ? `✔ ${file.files[0].name}` : "");
  drop.onclick = () => file.click();
  file.onchange = showName;
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); file.files = e.dataTransfer.files; showName(); };
  document.getElementById("form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (!file.files[0]) fd.delete("file");
    if (file.files[0]?.size > 20 * 1024 * 1024) return showMsg("Tệp lớn hơn 20 MB, hãy tách nhỏ tài liệu.");
    fd.append("createdBy", progress.name || "");
    const btn = document.getElementById("submit");
    btn.disabled = true; btn.textContent = "Đang tải lên…";
    try {
      const { id } = await api("/api/topics", { method: "POST", body: fd });
      location.hash = `#/topic/${encodeURIComponent(id)}`;
    } catch (err) {
      showMsg(err.message); btn.disabled = false; btn.textContent = "✨ Soạn khoá học bằng AI";
    }
  };
  const showMsg = (m) => (document.getElementById("form-msg").innerHTML = `<div class="notice err">${esc(m)}</div>`);
}

// ---------------- lộ trình học của một chủ đề ----------------
async function renderTopic(id) {
  clearTimeout(pollTimer);
  const t = await loadTopic(id, true);
  if (t.status === "generating") {
    hideFab();
    $app.innerHTML = `<div class="center"><div style="font-size:72px">🦉✍️</div><h2>AI đang soạn khoá học “${esc(t.title)}”</h2>
      <p class="muted">Quá trình đọc tài liệu và soạn bài thường mất 1–4 phút. Bạn có thể để trang này mở, nó sẽ tự cập nhật.</p><div class="spinner"></div></div>`;
    pollTimer = setTimeout(() => location.hash.startsWith(`#/topic/${encodeURIComponent(id)}`) && renderTopic(id), 5000);
    return;
  }
  if (t.status === "error") {
    hideFab();
    $app.innerHTML = `<div class="notice err">Không soạn được khoá học: ${esc(t.error)}</div><p><a href="#/create">Thử tạo lại</a> · <a href="#/">Về thư viện</a></p>`;
    return;
  }
  const done = doneOf(t.id);
  const order = t.units.flatMap((u, ui) => u.lessons.map((_, li) => [ui, li]));
  const firstOpen = order.findIndex(([u, l]) => !done[lessonKey(u, l)]);
  const total = order.length, finished = order.filter(([u, l]) => done[lessonKey(u, l)]).length;

  $app.innerHTML = `
    <div class="topic-head">
      <div class="icon">${esc(t.icon)}</div>
      <div><h1>${esc(t.title)}</h1><div class="muted">${esc(t.description)}</div>
        <div class="badges" style="margin-top:6px"><span class="badge level">${esc(t.level)}</span><span class="badge">${finished}/${total} bài đã xong</span></div></div>
      <div class="actions">
        <a class="btn btn-sm" href="#/words/${encodeURIComponent(t.id)}">📒 Sổ từ vựng</a>
        <a class="btn btn-sm btn-blue" href="#/review/${encodeURIComponent(t.id)}" ${finished ? "" : "hidden"}>🔁 Ôn tập</a>
      </div>
    </div>
    <div id="units"></div>`;
  const $units = document.getElementById("units");
  t.units.forEach((u, ui) => {
    const color = UNIT_COLORS[ui % UNIT_COLORS.length];
    const unit = h(`<section class="unit">
      <div class="unit-banner" style="background:${color}">
        <div><div class="small" style="font-weight:800;opacity:.85">UNIT ${ui + 1}</div><h2>${esc(u.title)}</h2><p>${esc(u.description)}</p></div>
      </div>
      <div class="path"></div></section>`);
    const path = unit.querySelector(".path");
    u.lessons.forEach((l, li) => {
      const idx = order.findIndex(([a, b]) => a === ui && b === li);
      const isDone = !!done[lessonKey(ui, li)];
      const unlocked = isDone || idx <= (firstOpen === -1 ? total : firstOpen);
      const offset = Math.round(Math.sin(idx * 1.1) * 70);
      const node = h(`<div class="node-wrap ${idx === firstOpen ? "current" : ""}" style="transform:translateX(${offset}px)">
        <button class="node ${unlocked ? "" : "locked"}" style="background:${color}" title="${esc(l.goal)}">${isDone ? "✔" : unlocked ? NODE_ICONS[li % NODE_ICONS.length] : "🔒"}</button>
        <div class="node-label">${esc(l.title)}</div>
        ${isDone ? `<div class="stars">${"⭐".repeat(done[lessonKey(ui, li)])}</div>` : ""}
      </div>`);
      node.querySelector("button").onclick = () => {
        if (!unlocked) return alert("Hãy hoàn thành bài trước để mở khoá bài này!");
        location.hash = `#/lesson/${encodeURIComponent(t.id)}/${ui}/${li}`;
      };
      path.append(node);
    });
    $units.append(unit);
  });
  showFab(t, firstOpen === -1 ? null : { unit: order[firstOpen][0], lesson: order[firstOpen][1] });
}

// ---------------- sổ từ vựng ----------------
async function renderWords(id) {
  const t = await loadTopic(id);
  $app.innerHTML = `<p><a href="#/topic/${encodeURIComponent(id)}">← ${esc(t.title)}</a></p><h1>📒 Sổ từ vựng</h1><div id="w"></div>`;
  const w = document.getElementById("w");
  t.units.forEach((u, ui) => u.lessons.forEach((l) => {
    w.append(h(`<h3 style="margin-top:22px">Unit ${ui + 1} · ${esc(l.title)}</h3>`));
    if (l.tipVi) w.append(h(`<div class="tip">💡 ${esc(l.tipVi)}</div>`));
    const box = h(`<div class="vocab-table"></div>`);
    l.vocabulary.forEach((v) => {
      const row = h(`<div class="vocab-row"><button class="speaker">🔊</button><div>
        <span class="w">${esc(v.word)}</span> <span class="meta">${esc(v.ipa)} · ${esc(v.partOfSpeech)}</span>
        <div><b>${esc(v.meaningVi)}</b></div>
        <div class="small">${esc(v.example)} <button class="icon-btn small ex-say" title="Nghe câu">🔈</button></div>
        <div class="small muted">${esc(v.exampleVi)}</div></div></div>`);
      row.querySelector(".speaker").onclick = () => say(v.word);
      row.querySelector(".ex-say").onclick = () => say(v.example);
      box.append(row);
    });
    w.append(box);
  }));
  showFab(t, null);
}

// ---------------- màn hình làm bài ----------------
async function renderLesson(id, ui, li) {
  const t = await loadTopic(id);
  hideFab();
  const review = ui < 0;
  const rng = mulberry32(Date.now());
  const done = doneOf(t.id);
  const steps = review
    ? buildReview(t, Object.keys(done).map((k) => k.split("-").map(Number)), rng)
    : buildLesson(t, ui, li, rng);
  if (!steps.length) { location.hash = `#/topic/${encodeURIComponent(id)}`; return; }

  document.body.classList.add("lesson-mode");
  const state = { i: 0, hearts: MAX_HEARTS, mistakes: 0, graded: 0, queue: steps.slice(), start: Date.now() };
  const total = steps.length;
  $app.innerHTML = `<div class="lesson">
      <div class="lesson-top">
        <button class="icon-btn" id="quit" title="Thoát">✕</button>
        <div class="bar"><i id="pbar" style="width:0%"></i></div>
        <div class="hearts">❤️ <span id="hearts">${MAX_HEARTS}</span></div>
      </div>
      <div id="stage"></div>
    </div>
    <div class="lesson-foot" id="foot"><div class="inner"><div class="feedback" id="fb"></div><button class="btn btn-green" id="next" disabled>Kiểm tra</button></div></div>`;
  document.getElementById("quit").onclick = () => {
    if (confirm("Thoát bài học? Tiến độ bài này sẽ không được lưu.")) location.hash = `#/topic/${encodeURIComponent(id)}`;
  };
  const $stage = document.getElementById("stage"), $foot = document.getElementById("foot"),
    $fb = document.getElementById("fb"), $next = document.getElementById("next");

  let current = null; // { ex, getResponse, onReveal }
  let phase = "answer";

  const finish = () => {
    const accuracy = state.graded ? Math.round(((state.graded - state.mistakes) / state.graded) * 100) : 100;
    const stars = accuracy >= 90 ? 3 : accuracy >= 70 ? 2 : 1;
    const xp = (review ? 5 : 10) + (state.mistakes === 0 ? 5 : 0);
    progress.xp += xp;
    bumpStreak();
    if (!review) done[lessonKey(ui, li)] = Math.max(done[lessonKey(ui, li)] || 0, stars);
    saveProgress();
    beep(true);
    const secs = Math.round((Date.now() - state.start) / 1000);
    $foot.className = "lesson-foot";
    $fb.innerHTML = "";
    $stage.innerHTML = `<div class="result"><div class="big">🎉</div><h1>${review ? "Ôn tập xong!" : "Hoàn thành bài học!"}</h1>
      <div class="result-stats">
        <div class="result-stat"><div class="h">TỔNG XP</div><div class="v">⚡ ${xp}</div></div>
        <div class="result-stat g"><div class="h">CHÍNH XÁC</div><div class="v">🎯 ${accuracy}%</div></div>
        <div class="result-stat b"><div class="h">THỜI GIAN</div><div class="v">⏱ ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}</div></div>
      </div><div style="font-size:30px">${"⭐".repeat(stars)}</div></div>`;
    $next.disabled = false; $next.textContent = "Tiếp tục";
    $next.onclick = () => (location.hash = `#/topic/${encodeURIComponent(id)}`);
  };

  const fail = () => {
    $foot.className = "lesson-foot";
    $fb.innerHTML = "";
    $stage.innerHTML = `<div class="result"><div class="big">💔</div><h1>Hết tim rồi!</h1><p class="muted">Đừng lo, hãy thử lại bài này nhé. Xem lại Sổ từ vựng trước sẽ giúp ích.</p></div>`;
    $next.disabled = false; $next.textContent = "Làm lại";
    $next.onclick = () => renderLesson(id, ui, li);
  };

  const show = () => {
    if (state.i >= state.queue.length) return finish();
    phase = "answer";
    const ex = state.queue[state.i];
    document.getElementById("pbar").style.width = `${Math.min(100, (state.i / Math.max(total, state.queue.length)) * 100)}%`;
    $foot.className = "lesson-foot";
    $fb.innerHTML = "";
    $next.textContent = ex.type === "intro" ? "Tiếp tục" : "Kiểm tra";
    $next.disabled = ex.type !== "intro";
    $stage.innerHTML = "";
    current = renderExercise(ex, $stage, (ready) => ($next.disabled = !ready), () => phase === "answer" && $next.click());
    $next.onclick = onNext;
  };

  const onNext = () => {
    const ex = state.queue[state.i];
    if (phase === "answer" && ex.type !== "intro" && ex.type !== "match") {
      const response = current.getResponse();
      const ok = current.skipped || checkAnswer(ex, response);
      state.graded++;
      phase = "feedback";
      current.reveal?.(ok);
      beep(ok);
      if (ok) {
        $foot.className = "lesson-foot right";
        $fb.innerHTML = `<h3>${["Tuyệt vời!", "Chính xác!", "Giỏi lắm!", "Xuất sắc!"][state.i % 4]}</h3>${ex.full ? `<p>${esc(ex.full)}</p>` : ""}`;
      } else {
        state.mistakes++;
        state.hearts--;
        document.getElementById("hearts").textContent = state.hearts;
        state.queue.push(ex); // làm lại câu sai ở cuối bài, như Duolingo
        $foot.className = "lesson-foot wrong";
        $fb.innerHTML = `<h3>Đáp án đúng:</h3><p>${esc(ex.full || ex.answer)}</p>`;
      }
      if (ex.full || ex.type === "fill") say(ex.full || ex.answer);
      $next.disabled = false;
      $next.textContent = "Tiếp tục";
      $next.className = ok ? "btn btn-green" : "btn btn-red";
      return;
    }
    $next.className = "btn btn-green";
    if (state.hearts <= 0) return fail();
    state.i++;
    show();
  };

  document.onkeydown = (e) => {
    if (!document.body.classList.contains("lesson-mode")) return (document.onkeydown = null);
    if (e.key === "Enter" && !$next.disabled && document.activeElement?.tagName !== "BUTTON") { e.preventDefault(); $next.click(); }
    else if (/^[1-9]$/.test(e.key)) current?.pickIndex?.(+e.key - 1);
  };
  show();
}

function speakerButtons(text, big = false) {
  const wrap = h(`<div style="display:flex;gap:10px;align-items:flex-end"></div>`);
  const b1 = h(`<button class="speaker ${big ? "big" : ""}" title="Nghe">🔊</button>`);
  const b2 = h(`<button class="speaker slow" title="Nghe chậm">🐢</button>`);
  b1.onclick = () => say(text);
  b2.onclick = () => say(text, true);
  wrap.append(b1, b2);
  return wrap;
}

/** Vẽ một bài tập. Trả về { getResponse, reveal, pickIndex, skipped } */
function renderExercise(ex, $stage, setReady, submit) {
  const api = { skipped: false };
  if (ex.type === "intro") {
    const v = ex.vocab;
    $stage.append(h(`<div><h2 class="ex-title"><span class="new-tag">TỪ MỚI</span></h2></div>`));
    const card = h(`<div class="intro-card">
      <div class="word">${esc(v.word)}</div><div class="ipa">${esc(v.ipa)} · <i>${esc(v.partOfSpeech)}</i></div>
      <div class="vi">${esc(v.meaningVi)}</div>
      <div class="ex">“${esc(v.example)}” <button class="icon-btn" title="Nghe câu ví dụ">🔈</button></div>
      <div class="muted">${esc(v.exampleVi)}</div></div>`);
    const sp = speakerButtons(v.word, true);
    sp.style.justifyContent = "center";
    sp.style.margin = "6px 0 10px";
    card.insertBefore(sp, card.querySelector(".vi"));
    card.querySelector(".icon-btn").onclick = () => say(v.example);
    $stage.append(card);
    setTimeout(() => say(v.word), 250);
    return api;
  }

  $stage.append(h(`<h2 class="ex-title">${esc(ex.title)}</h2>`));

  if (ex.type === "choice" || ex.type === "listen" || ex.type === "fill") {
    if (ex.type === "listen") {
      const s = speakerButtons(ex.speak, true);
      s.style.justifyContent = "center"; s.style.marginBottom = "26px";
      $stage.append(s);
      setTimeout(() => say(ex.speak), 250);
    } else if (ex.type === "fill") {
      $stage.append(h(`<div class="fill-sentence">${esc(ex.prompt).replace("_____", `<span class="blank" id="blank">&nbsp;</span>`)}</div>`));
      $stage.append(h(`<p class="muted" style="margin-top:0">${esc(ex.hint)}</p>`));
    } else {
      const row = h(`<div class="prompt-row"></div>`);
      if (ex.speak) { const b = h(`<button class="speaker">🔊</button>`); b.onclick = () => say(ex.speak); row.append(b); setTimeout(() => say(ex.speak), 250); }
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
    const row = h(`<div class="prompt-row"><div class="bubble">${esc(ex.prompt)}</div></div>`);
    $stage.append(row);
    const line = h(`<div class="answer-line"></div>`);
    const bank = h(`<div class="tiles"></div>`);
    $stage.append(line, bank);
    const picked = [];
    const tiles = ex.tiles.map((w) => {
      const b = h(`<button class="tile">${esc(w)}</button>`);
      b.onclick = () => {
        if (b.classList.contains("used")) return;
        b.classList.add("used");
        say(w);
        const chip = h(`<button class="tile">${esc(w)}</button>`);
        const entry = { w, chip, src: b };
        chip.onclick = () => { b.classList.remove("used"); chip.remove(); picked.splice(picked.indexOf(entry), 1); setReady(picked.length > 0); };
        picked.push(entry);
        line.append(chip);
        setReady(true);
      };
      bank.append(b);
      return b;
    });
    api.getResponse = () => picked.map((p) => p.w).join(" ");
    api.reveal = () => { [...tiles, ...picked.map((p) => p.chip)].forEach((b) => (b.disabled = true)); };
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
      $stage.append(h(`<div class="notice">Trình duyệt này chưa hỗ trợ nhận diện giọng nói (hãy dùng Chrome hoặc Edge). Hãy đọc to câu trên rồi bấm “Kiểm tra”.</div>`));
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
          transcript = [...e.results].map((r) => r[0].transcript).join(" ");
          // chọn phương án gần nhất với câu đích
          const last = e.results[e.results.length - 1];
          if (last.isFinal) {
            const best = [...last].map((a) => a.transcript).sort((a, b) => speechScore(ex.answer, b) - speechScore(ex.answer, a))[0];
            transcript = [...e.results].slice(0, -1).map((r) => r[0].transcript).concat(best).join(" ");
          }
          heard.innerHTML = renderHeard(ex.answer, transcript);
          setReady(!!transcript.trim());
        };
        rec.onerror = (e) => { heard.innerHTML = `<span class="muted">Không nghe rõ (${esc(e.error)}). Hãy thử lại.</span>`; };
        rec.onend = () => { rec = null; mic.classList.remove("rec"); mic.textContent = "🎤 Nói lại"; };
        rec.start();
      };
      skip.onclick = () => { api.skipped = true; transcript = ex.answer; setReady(true); submit(); };
    }
    api.getResponse = () => transcript;
    api.reveal = (ok) => {
      if (!api.skipped) heard.innerHTML += `<div class="small muted">Độ khớp phát âm: ${Math.round(speechScore(ex.answer, transcript) * 100)}% ${ok ? "" : "(cần ≥ 70%)"}</div>`;
    };
    return api;
  }

  if (ex.type === "match") {
    const wrap = h(`<div class="match"><div class="col" id="cl"></div><div class="col" id="cr"></div></div>`);
    $stage.append(wrap);
    const left = shuffle2(ex.pairs.map((p) => p.en)), right = shuffle2(ex.pairs.map((p) => p.vi));
    let sel = null, matched = 0;
    const make = (text, side, col) => {
      const b = h(`<button class="option">${esc(text)}</button>`);
      b.dataset.side = side; b.dataset.text = text;
      b.onclick = () => {
        if (b.classList.contains("done")) return;
        if (side === "en") say(text);
        if (!sel || sel.dataset.side === side) { sel?.classList.remove("sel"); sel = b; b.classList.add("sel"); return; }
        const en = side === "en" ? b.dataset.text : sel.dataset.text;
        const vi = side === "vi" ? b.dataset.text : sel.dataset.text;
        const ok = ex.pairs.some((p) => p.en === en && p.vi === vi);
        const pair = [sel, b];
        sel = null;
        pair.forEach((x) => { x.classList.remove("sel"); x.classList.add(ok ? "right" : "wrong"); });
        setTimeout(() => pair.forEach((x) => { x.classList.remove("right", "wrong"); if (ok) x.classList.add("done"); }), 450);
        if (ok && ++matched === ex.pairs.length) { setReady(true); setTimeout(submit, 600); }
      };
      wrap.querySelector(col).append(b);
    };
    left.forEach((x) => make(x, "en", "#cl"));
    right.forEach((x) => make(x, "vi", "#cr"));
    return api;
  }
  return api;
}
const shuffle2 = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

function renderHeard(target, heard) {
  const want = new Set(normalize(target).split(" "));
  return `Bạn nói: ` + heard.split(/\s+/).map((w) => {
    const ok = want.has(normalize(w));
    return `<span class="${ok ? "ok" : "miss"}">${esc(w)}</span>`;
  }).join(" ");
}

// ---------------- gia sư chatbot ----------------
const $chat = document.getElementById("chat"), $chatBody = document.getElementById("chat-body");
let chatCtx = null; // { topic, lessonRef, history }
let fab;
function showFab(topic, lessonRef) {
  if (!config.ai) return hideFab();
  if (!fab) { fab = h(`<button class="btn btn-green fab">💬 Hỏi gia sư AI</button>`); document.body.append(fab); }
  fab.hidden = !$chat.hidden;
  fab.onclick = () => openChat(topic, lessonRef);
}
function hideFab() { if (fab) fab.hidden = true; $chat.hidden = true; }
function openChat(topic, lessonRef) {
  if (!chatCtx || chatCtx.topic.id !== topic.id) {
    chatCtx = { topic, lessonRef, history: [] };
    $chatBody.innerHTML = "";
    addMsg("assistant", `Chào ${progress.name || "bạn"}! Mình là Lingo 🦉. Mình có thể giải thích từ vựng, sửa câu tiếng Anh của bạn, hoặc cùng bạn luyện hội thoại về chủ đề “${topic.title}”.`);
  }
  chatCtx.lessonRef = lessonRef;
  document.getElementById("chat-topic").textContent = topic.title;
  const sug = document.getElementById("chat-suggest");
  sug.innerHTML = "";
  ["Luyện hội thoại tình huống thực tế", "Đố mình 1 câu", "Giải thích từ khó nhất bài này", "Sửa câu: I has check the machine yesterday"].forEach((s) => {
    const c = h(`<button class="chip">${esc(s)}</button>`);
    c.onclick = () => sendChat(s);
    sug.append(c);
  });
  $chat.hidden = false;
  if (fab) fab.hidden = true;
  document.getElementById("chat-input").focus();
}
document.getElementById("chat-close").onclick = () => { $chat.hidden = true; if (fab) fab.hidden = false; };
document.getElementById("chat-form").onsubmit = (e) => {
  e.preventDefault();
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (text) { input.value = ""; sendChat(text); }
};
function addMsg(role, text) {
  const m = h(`<div class="msg ${role}"></div>`);
  m.textContent = text;
  $chatBody.append(m);
  $chatBody.scrollTop = $chatBody.scrollHeight;
  return m;
}
function addSayButton(el, text) {
  const english = text.match(/[A-Za-z][A-Za-z0-9 ,.'’?!-]{8,}[.?!]/g);
  if (!english) return;
  const b = h(`<button class="say" title="Nghe phần tiếng Anh">🔊</button>`);
  b.onclick = () => say(english.join(" "));
  el.append(b);
}
let chatBusy = false;
async function sendChat(text) {
  if (chatBusy || !chatCtx) return;
  chatBusy = true;
  document.getElementById("chat-suggest").innerHTML = "";
  addMsg("user", text);
  chatCtx.history.push({ role: "user", content: text });
  const el = addMsg("assistant", "…");
  let reply = "";
  try {
    const res = await fetch("/api/tutor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topicId: chatCtx.topic.id,
        lessonRef: chatCtx.lessonRef,
        history: chatCtx.history.filter((m, i) => i > 0 || m.role === "user"),
      }),
    });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || "Lỗi kết nối");
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split("\n\n");
      buf = parts.pop();
      for (const p of parts) {
        if (!p.startsWith("data: ")) continue;
        const data = JSON.parse(p.slice(6));
        if (data.text) { reply += data.text; el.textContent = reply; $chatBody.scrollTop = $chatBody.scrollHeight; }
        if (data.error) throw new Error(data.error);
      }
    }
    chatCtx.history.push({ role: "assistant", content: reply });
    addSayButton(el, reply);
  } catch (e) {
    el.textContent = `⚠️ ${e.message}`;
    chatCtx.history.pop();
  } finally {
    chatBusy = false;
  }
}

// ---------------- khởi động ----------------
renderStats();
config = await api("/api/config").catch(() => config);
route();
