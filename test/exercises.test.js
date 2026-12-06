import test from "node:test";
import assert from "node:assert/strict";
import { buildLesson, buildReview, checkAnswer, speechScore, blankOut, mulberry32 } from "../public/exercises.js";
import { normalizeCourse } from "../server/generator.js";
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
  const steps = buildReview(topic, [[0, 0], [0, 1]], mulberry32(3));
  assert.ok(steps.length >= 5);
});

test("normalizeCourse drops empty lessons", () => {
  const c = normalizeCourse({ units: [{ title: " A ", description: "", lessons: [{ title: "x", goal: "", tipVi: "", vocabulary: [{ word: "", meaningVi: "" }], sentences: [] }] }] });
  assert.equal(c.units.length, 0);
});
