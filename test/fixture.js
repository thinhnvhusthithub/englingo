// Chủ đề nhỏ chỉ dùng cho kiểm thử.
const V = (word, meaningVi, example) => ({ word, ipa: "/x/", partOfSpeech: "n.", meaningVi, example, exampleVi: "vi" });
export const topic = {
  id: "test-topic", title: "Test", level: "B1", status: "ready",
  units: [
    { title: "U1", description: "", lessons: [
      { title: "L1", goal: "", tipVi: "", vocabulary: [
        V("gear", "bánh răng", "The small gear drives the large gear."),
        V("shaft", "trục", "The motor turns the shaft."),
        V("bearing", "ổ bi", "The bearing reduces friction."),
        V("spring", "lò xo", "The spring pushes the valve back."),
        V("bolt", "bu lông", "Insert the bolt through the hole."),
      ], sentences: [
        { en: "The gearbox consists of four gears.", vi: "Hộp số gồm bốn bánh răng." },
        { en: "Replace the broken spring.", vi: "Thay lò xo bị gãy." },
        { en: "The pump is connected to the tank.", vi: "Máy bơm được nối với bồn chứa." },
      ] },
      { title: "L2", goal: "", tipVi: "", vocabulary: [
        V("valve", "van", "Open the valve slowly."),
        V("nut", "đai ốc", "Screw the nut onto the bolt."),
      ], sentences: [{ en: "Open the valve slowly.", vi: "Mở van từ từ." }] },
    ] },
  ],
};
