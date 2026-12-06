import test from "node:test";
import assert from "node:assert/strict";
import { buildLesson, buildReview, checkAnswer, speechScore, blankOut, mulberry32 } from "../exercises.js";
import { validateCourse, parseCourseText, buildPrompt, slugify } from "../course-format.js";
import { topic } from "./fixture.js";

test("lesson has intro for every word and valid choices", () => {
  for (let seed = 1; seed < 30; seed++) {
    const steps = buildLesson(topic, 0, 0, mulberry32(seed));
    assert.equal(steps.filter((s) => s.type === "intro").length, 5);
    for (const s of steps) {
      if (s.options) {
        assert.ok(s.options.includes(s.answer), `answer in options (${s.type})`);
        assert.equal(new Set(s.options).size, s.options.length, "no duplicate options");
      }
      if (s.type === "arrange") {
        const tiles = [...s.tiles];
        for (const w of s.answer.split(" ")) {
          const i = tiles.indexOf(w); assert.ok(i >= 0, `tile ${w}`); tiles.splice(i, 1);
        }
        assert.ok(checkAnswer(s, s.answer));
      }
      if (s.type === "fill") assert.ok(s.prompt.includes("_____"));
    }
    assert.equal(steps.at(-1).type, "match");
  }
});

test("answers are checked leniently", () => {
  assert.ok(checkAnswer({ type: "arrange", answer: "Replace the broken spring" }, "replace the broken spring."));
  assert.ok(!checkAnswer({ type: "arrange", answer: "Replace the broken spring" }, "the replace broken spring"));
  assert.ok(checkAnswer({ type: "speak", answer: "The motor turns the shaft." }, "the motor turns a shaft"));
  assert.ok(!checkAnswer({ type: "speak", answer: "The motor turns the shaft." }, "hello"));
  assert.equal(speechScore("a b c", "a b c"), 1);
});

test("blankOut matches whole words only", () => {
  assert.equal(blankOut("The bolt and the bolts.", "bolt"), "The _____ and the bolts.");
  assert.equal(blankOut("No match here.", "gear"), null);
});

test("review mixes completed lessons", () => {
  assert.ok(buildReview(topic, [[0, 0], [0, 1]], mulberry32(3)).length >= 5);
});

test("course format: parse fenced JSON from AI and validate", () => {
  const text = "Đây là khoá học:\n```json\n" + JSON.stringify({ title: "T", level: "B2", description: "d", units: topic.units }) + "\n```";
  const { course, errors, stats } = validateCourse(parseCourseText(text));
  assert.deepEqual(errors, []);
  assert.equal(course.level, "B2");
  assert.equal(stats.lessons, 1); // lesson 2 has only 2 words -> dropped
  assert.equal(stats.words, 5);
});

test("course format: rejects empty / broken input", () => {
  assert.throws(() => parseCourseText("no json here"));
  assert.throws(() => parseCourseText('{"title": "x", "units": ['));
  assert.ok(validateCourse({ title: "x", units: [] }).errors.length);
});

test("prompt and slug", () => {
  assert.match(buildPrompt({ title: "Kỹ thuật", level: "B1", units: 6, part: "Chương 1" }), /Chương 1/);
  assert.equal(slugify("Tiếng Anh chuyên ngành Kỹ thuật"), "tieng-anh-chuyen-nganh-ky-thuat");
});
