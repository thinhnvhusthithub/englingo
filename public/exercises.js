// Tạo bài tập kiểu Duolingo từ dữ liệu bài học (từ vựng + câu mẫu).
// Dùng chung cho trình duyệt và test Node (ES module, không phụ thuộc DOM).

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pick = (arr, n, rng) => shuffle(arr, rng).slice(0, n);

export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(sentence) {
  return String(sentence)
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""))
    .filter(Boolean);
}

/** Tỉ lệ từ khớp (LCS) giữa câu đích và câu học viên nói, 0..1 */
export function speechScore(target, heard) {
  const a = normalize(target).split(" ").filter(Boolean);
  const b = normalize(heard).split(" ").filter(Boolean);
  if (!a.length) return 0;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length] / a.length;
}

function allVocab(topic) {
  return topic.units.flatMap((u) => u.lessons.flatMap((l) => l.vocabulary));
}
function allSentences(topic) {
  return topic.units.flatMap((u) => u.lessons.flatMap((l) => l.sentences));
}

function distractors(correct, pool, key, n, rng) {
  const seen = new Set([normalize(correct[key])]);
  const out = [];
  for (const v of shuffle(pool, rng)) {
    const k = normalize(v[key]);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v[key]);
    if (out.length === n) break;
  }
  return out;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function blankOut(example, word) {
  const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, "i");
  return re.test(example) ? example.replace(re, "_____") : null;
}

// ---------- các dạng bài tập ----------

function exIntro(v) {
  return { type: "intro", vocab: v };
}

function exMeaning(v, pool, rng) {
  const options = shuffle([v.meaningVi, ...distractors(v, pool, "meaningVi", 3, rng)], rng);
  return { type: "choice", title: "Chọn nghĩa đúng", prompt: v.word, speak: v.word, options, answer: v.meaningVi };
}

function exReverse(v, pool, rng) {
  const options = shuffle([v.word, ...distractors(v, pool, "word", 3, rng)], rng);
  return { type: "choice", title: "Từ tiếng Anh nào có nghĩa là", prompt: v.meaningVi, options, answer: v.word, speakOptions: true };
}

function exListen(v, pool, rng) {
  const options = shuffle([v.word, ...distractors(v, pool, "word", 3, rng)], rng);
  return { type: "listen", title: "Nghe và chọn từ bạn nghe được", speak: v.word, options, answer: v.word };
}

function exFill(v, pool, rng) {
  const sentence = blankOut(v.example, v.word);
  if (!sentence) return null;
  const options = shuffle([v.word, ...distractors(v, pool, "word", 3, rng)], rng);
  return { type: "fill", title: "Điền vào chỗ trống", prompt: sentence, hint: v.exampleVi, options, answer: v.word, full: v.example };
}

function exArrange(s, sentencePool, rng) {
  const tokens = tokenize(s.en);
  if (tokens.length < 3 || tokens.length > 16) return null;
  const lower = new Set(tokens.map((t) => t.toLowerCase()));
  const extra = shuffle(sentencePool.flatMap((x) => tokenize(x.en)), rng)
    .filter((t) => !lower.has(t.toLowerCase()) && t.length > 2)
    .filter((t, i, arr) => arr.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i)
    .slice(0, Math.min(3, Math.max(1, Math.floor(tokens.length / 3))));
  return {
    type: "arrange",
    title: "Dịch câu này sang tiếng Anh",
    prompt: s.vi,
    tiles: shuffle([...tokens, ...extra], rng),
    answer: tokens.join(" "),
    full: s.en,
  };
}

function exSpeak(s) {
  return { type: "speak", title: "Đọc to câu này", prompt: s.en, hint: s.vi, answer: s.en };
}

function exMatch(vocab, rng) {
  const pairs = pick(vocab, Math.min(5, vocab.length), rng).map((v) => ({ en: v.word, vi: v.meaningVi }));
  return { type: "match", title: "Nối các cặp tương ứng", pairs };
}

/**
 * Xây dựng một bài học hoàn chỉnh.
 * @returns {Array} danh sách bước (exercise)
 */
export function buildLesson(topic, unitIndex, lessonIndex, rng = Math.random) {
  const lesson = topic.units[unitIndex].lessons[lessonIndex];
  const vocab = lesson.vocabulary;
  const pool = allVocab(topic);
  const local = [...vocab, ...pool.filter((v) => !vocab.includes(v))];
  const sentPool = allSentences(topic);

  const steps = [];
  // Giới thiệu từ mới theo nhóm 3 từ, kèm 1 câu hỏi nhanh cho từng từ.
  for (let i = 0; i < vocab.length; i += 3) {
    const group = vocab.slice(i, i + 3);
    group.forEach((v) => steps.push(exIntro(v)));
    shuffle(group, rng).forEach((v) => steps.push(rng() < 0.5 ? exMeaning(v, local, rng) : exListen(v, local, rng)));
  }

  const practice = [];
  vocab.forEach((v) => {
    const f = exFill(v, local, rng);
    if (f) practice.push(f);
    practice.push(rng() < 0.5 ? exReverse(v, local, rng) : exListen(v, local, rng));
  });
  lesson.sentences.forEach((s) => {
    const a = exArrange(s, sentPool, rng);
    if (a) practice.push(a);
  });
  pick(lesson.sentences, 2, rng).forEach((s) => practice.push(exSpeak(s)));

  steps.push(...shuffle(practice, rng).slice(0, 12));
  if (vocab.length >= 3) steps.push(exMatch(vocab, rng));
  return steps;
}

/** Bài ôn tập: trộn từ của các bài đã học. */
export function buildReview(topic, lessonRefs, rng = Math.random) {
  const vocab = lessonRefs.flatMap(([u, l]) => topic.units[u]?.lessons[l]?.vocabulary || []);
  const sentences = lessonRefs.flatMap(([u, l]) => topic.units[u]?.lessons[l]?.sentences || []);
  if (vocab.length < 4) return [];
  const pool = allVocab(topic);
  const words = pick(vocab, 8, rng);
  const steps = [];
  words.forEach((v, i) => {
    const kind = i % 4;
    const ex =
      kind === 0 ? exMeaning(v, pool, rng) : kind === 1 ? exListen(v, pool, rng) : kind === 2 ? exFill(v, pool, rng) : exReverse(v, pool, rng);
    if (ex) steps.push(ex);
  });
  pick(sentences, 3, rng).forEach((s) => {
    const a = exArrange(s, allSentences(topic), rng);
    if (a) steps.push(a);
  });
  pick(sentences, 1, rng).forEach((s) => steps.push(exSpeak(s)));
  const shuffled = shuffle(steps, rng);
  shuffled.push(exMatch(words, rng));
  return shuffled;
}

export function checkAnswer(ex, response) {
  switch (ex.type) {
    case "choice":
    case "listen":
    case "fill":
      return normalize(response) === normalize(ex.answer);
    case "arrange":
      return normalize(response) === normalize(ex.answer);
    case "speak":
      return speechScore(ex.answer, response) >= 0.7;
    default:
      return true;
  }
}
