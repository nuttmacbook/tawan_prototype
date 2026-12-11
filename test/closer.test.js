// Closer to a real friend: the shape of a turn, special days, odd days and goals, the coach,
// and noticing late nights. No brain and no network.
import "./quiet.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.PERSONA_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "persona-closer-"));

const profiles = await import("../server/profiles.js");
await profiles.initProfiles();
const store = await import("../server/store.js");
const { rhythmFor, capBubbles, isQuestion } = await import("../server/humanize.js");
const { cleanDate, upcomingDays, noteDate } = await import("../server/life.js");
const world = await import("../server/world.js");
const coach = await import("../server/coach.js");
const { careNote, recordUse, loadUsage } = await import("../server/usage.js");

/* ------------------------------------ the shape of a turn (from the real chat of 2026-10-18) */

const u = (text) => ({ role: "user", text });
const a = (...bubbles) => ({ role: "assistant", text: bubbles.join("\n\n") });

test("isQuestion: Thai particles, not 'ไม่เป็นไร'", () => {
    assert.deepEqual([ "กินไรยัง", "งานหนักขนาดนั้นเลยหรอ", "ไปไหนมา", "ไม่เป็นไร", "ไปนอนก่อนเหอะ" ].map(isQuestion), [ true, true, true, false, false ]);
    // A particle or a name after the question word is still a question (missed before, so she asked them again)
    assert.deepEqual([ "แกร็บมายังอ่ะ", "พี่ ตื่นยังอ่ะ", "นอนยาวเลยป่ะเนี่ย", "จะนั่งถึงตีห้าเลยหรอพี่", "เป็นไงบ้าง", "ไปกินข้าวกันมะ" ].map(isQuestion), [ true, true, true, true, true, true ]);
    assert.deepEqual([ "ยังอ่ะ", "ยังไม่กินเลยอ่ะ", "ก็บอกแล้วไง", "มะลิ" ].map(isQuestion), [ false, false, false, false ]);
});

test("rhythm: a question she already asked is listed so she doesn't ask it again", () => {
    const r = rhythmFor([ u("ใช่เลยวันธรรมดาแทบไม่ได้นอน"), a("อ้าว", "วันธรรมดาแทบไม่ได้นอนเลยหรอ"), u("ทำไมยังไม่ได้นอน วันนี้ทำอะไรมาบ้างเล่าหน่อย") ]);
    assert.match(r.note, /วันธรรมดาแทบไม่ได้นอนเลยหรอ/);
});

test("rhythm: a one-word message gets one bubble; a long one a few, with words to match", () => {
    const r = rhythmFor([ a("เล่าให้ฟังนะ"), u("โอเค") ]);
    assert.equal(r.maxBubbles, 1);
    assert.match(r.note, /สั้นมาก/);
    const long = rhythmFor([ u("วันนี้ไปทำงานมา เหนื่อยมากเลย หัวหน้าให้งานเพิ่มอีกสามอย่าง ไม่รู้จะทำทันไหม") ]);
    assert.equal(long.maxBubbles, 3);
    assert.ok(long.maxChars > 100 && long.maxChars <= 160);
    assert.equal(rhythmFor([ u("กินไรยัง") ]).maxBubbles, 2, "a short question gets a little more");
    assert.equal(rhythmFor([ u("เล่าให้ฟังหน่อย วันนี้ไปไหนมา") ]).maxBubbles, 4, "asked for a story");
    assert.equal(rhythmFor([ u("วันนี้เศร้ามากเลย ร้องไห้ทั้งวัน ไม่รู้จะทำยังไงดี เล่าให้ฟังได้มั้ย") ]).maxBubbles, 2, "hurting: fewer, calmer words");
});

test("rhythm: after a reply ending in a question, this one shouldn't", () => {
    const r = rhythmFor([ u("หวัดดี"), a("หวัดดี", "ทำไรอยู่"), u("ดูหนัง"), a("เรื่องไรอ่ะ"), u("หนังผี") ]);
    assert.match(r.note, /ไม่ต้องถาม/);
});

test("rhythm: after goodnight, one short bubble and no second goodbye", () => {
    const r = rhythmFor([ u("ไปนอนละ"), a("จ้า", "ฝันดีน้า"), u("คับผท") ]);
    assert.equal(r.maxBubbles, 1);
    assert.match(r.note, /ห้ามบอกลาซ้ำ/);
});

test("rhythm: 'ไม่สบาย' isn't goodbye, and last night's goodnight doesn't cut the morning", () => {
    assert.doesNotMatch(rhythmFor([ u("วันนี้เป็นไงบ้าง"), a("วันนี้ไม่ค่อยสบายเลย"), u("หายไวๆนะ") ]).note, /บอกลากันไปแล้ว/);
    assert.doesNotMatch(rhythmFor([ u("ไปนอนละ"), a("ฝันดีน้า"), u("ตื่นแล้ว"), a("อรุณสวัสดิ์", "กินข้าวยัง"), u("ยังเลย") ]).note, /บอกลากันไปแล้ว/);
    assert.deepEqual([ "ยัง", "ไม่ไปไหน", "ไม่มีใคร" ].map(isQuestion), [ false, false, false ]);
});

test("rhythm: a turn the app started (greeting) isn't treated as a short message", () => {
    const r = rhythmFor([ u("[ระบบ: ไม่ได้คุยกันมาประมาณ 5 ชั่วโมง]") ]);
    assert.equal(r.maxBubbles, 2);
    assert.equal(r.note, "");
});

test("capBubbles: extras are dropped, never glued into one run-on bubble", () => {
    assert.deepEqual(capBubbles([ "a", "b", "c", "d" ], 2), [ "a", "b" ]);
    assert.deepEqual(capBubbles([ "a" ], 2), [ "a" ]);
});

/* ------------------------------------ special days */

test("cleanDate: yearly and one-off dates, nothing else", () => {
    assert.equal(cleanDate("3-14"), "03-14");
    assert.equal(cleanDate("2026-11-2"), "2026-11-02");
    assert.equal(cleanDate("14 มีนา"), "");
    assert.equal(cleanDate("13-40"), "");
});

test("upcomingDays: birthdays, one-off days and how long you've talked", () => {
    const text = "# วันสำคัญ\n- 10-20 | วันเกิดผู้ใช้\n- 2025-10-19 | ปีที่แล้ว\n- 2026-10-19 | สัมภาษณ์งาน";
    const now = new Date("2026-10-19T10:00:00");
    assert.deepEqual(upcomingDays(text, { now, firstChat: "2026-07-11" }), [ "พรุ่งนี้: วันเกิดผู้ใช้", "วันนี้: สัมภาษณ์งาน", "วันนี้: คุยกันมาครบ 100 วัน (เริ่มคุยวันที่ 2026-07-11)" ]);
    assert.deepEqual(upcomingDays(text, { now: new Date("2027-07-11T09:00:00"), firstChat: "2026-07-11" }), [ "วันนี้: คุยกันมาครบ 1 ปี" ]);
});

test("noteDate: the same thing told again keeps one line with the new date", async () => {
    await noteDate({ what: "วันเกิดผู้ใช้", date: "03-14" });
    await noteDate({ what: "วันเกิดผู้ใช้", date: "3-15" });
    const text = await store.readEditable("dates");
    assert.equal(text.match(/^- .*วันเกิดผู้ใช้$/gm)?.length, 1);
    assert.match(text, /- 03-15 \| วันเกิดผู้ใช้/);
    // With the birth year (Buddhist era too), still every year
    await noteDate({ what: "วันเกิดแม่ผู้ใช้", date: "2510-07-01" });
    assert.match(await store.readEditable("dates"), /- 07-01 \| วันเกิดแม่ผู้ใช้/);
});

/* ------------------------------------ odd days and goals */

test("pickDayType: rare, and never two odd days in a row", () => {
    assert.equal(world.pickDayType({}, () => 0.5), "normal");
    assert.equal(world.pickDayType({}, () => 0.01), "busy");
    assert.equal(world.pickDayType({ days: [ { date: "2026-10-18", dayType: "away" } ] }, () => 0.01, "2026-10-18"), "normal");
    // A week-old odd day doesn't count as yesterday
    assert.equal(world.pickDayType({ days: [ { date: "2026-10-11", dayType: "away" } ] }, () => 0.01, "2026-10-18"), "busy");
});

test("cleanFound + renderToday: goals and an odd day show in today.md", () => {
    const found = world.cleanFound({ goals: [ { title: "ช่องยูทูปถึงพันซับ", progress: 140, note: "ขึ้นมา 20" }, { progress: 3 } ], dayReason: "ลูกค้าเร่งงาน" });
    assert.deepEqual(found.goals, [ { title: "ช่องยูทูปถึงพันซับ", progress: 100, note: "ขึ้นมา 20", status: "done" } ]);
    const md = world.renderToday({ date: "2026-10-19", dayType: "busy", ...found }, "ตะวัน");
    assert.match(md, /ยุ่งทั้งวัน.*: ลูกค้าเร่งงาน/);
    assert.match(md, /ช่องยูทูปถึงพันซับ — สำเร็จแล้ว!/);
});

/* ------------------------------------ the coach */

test("coach: suggestions are checked, and accepting one makes a lesson", async () => {
    const list = coach.cleanSuggestions({ suggestions: [ { problem: "ถามซ้ำ", quote: "วันธรรมดาไม่ได้นอนหรอ", trigger: "ผู้ใช้ตอบคำถามแล้ว", response: "ต่อจากคำตอบ ไม่ถามซ้ำ" }, { problem: "ไม่มีบทเรียน" } ] }, "2026-10-18");
    assert.equal(list.length, 1);

    const dir = path.join(profiles.activeDir(), "history");
    await mkdir(dir, { recursive: true });
    const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("sv-SE");
    await writeFile(path.join(dir, `${yesterday}.md`), Array.from({ length: 8 }, (_, i) => `[10:0${i}] **ผู้ใช้**: ข้อความ ${i}`).join("\n\n"));
    const fakeBrain = async () => JSON.stringify({ suggestions: [ { problem: "ตอบยาวเกิน", trigger: "ผู้ใช้ตอบสั้น", response: "ตอบสั้นตาม", example: "555 จริง" } ] });
    const result = await coach.reviewNow(fakeBrain);
    assert.deepEqual(result, { date: yesterday, added: 1 });
    const [ s ] = (await coach.loadCoach()).suggestions;
    assert.match(await coach.decide(s.id, true), /ผู้ใช้ตอบสั้น/);
    assert.equal((await coach.loadCoach()).suggestions.length, 0);
    assert.ok((await store.listTeachings()).some((t) => t.trigger === "ผู้ใช้ตอบสั้น"));
});

/* ------------------------------------ late nights */

test("usage: a third late night in five gets a caring note, a heavy day another", async () => {
    const at = (s) => new Date(s).getTime();
    for (const night of [ "2026-10-15", "2026-10-16", "2026-10-17" ]) {
        const next = new Date(at(`${night}T12:00:00`) + 86400000).toLocaleDateString("sv-SE");
        await recordUse(4, at(`${next}T02:30:00`));
    }
    const usage = await loadUsage();
    assert.equal(usage["2026-10-16"].late, 4);
    assert.match(careNote(usage, new Date("2026-10-19T02:00:00")), /3 คืนจาก 5/);
    assert.equal(careNote(usage, new Date("2026-10-19T15:00:00")), "");
    assert.match(careNote({ "2026-10-19": { messages: 250, late: 0 } }, new Date("2026-10-19T15:00:00")), /250 ข้อความ/);
});

/* ------------------------------------ her own mind, and knowing you */

const { noteOpinion, opinionsFor } = await import("../server/life.js");
const { routineNote } = await import("../server/usage.js");
const { pickCallback } = await import("../server/recall.js");

test("opinions: the same view is kept once, a new one is a change of mind", async () => {
    assert.match(await noteOpinion({ about: "ทุเรียน", opinion: "ไม่ชอบเลย กลิ่นแรง" }), /จดความเห็น/);
    assert.match(await noteOpinion({ about: "ทุเรียน", opinion: "ไม่ชอบเลย กลิ่นแรง" }), /ความเห็นเดิม/);
    assert.match(await noteOpinion({ about: "ทุเรียน", opinion: "ลองหมอนทองแล้ว ก็โอเคนะ" }), /เปลี่ยนความเห็น/);
    const text = await opinionsFor("กินทุเรียนป่ะ");
    assert.match(text, /^## ทุเรียน/);
    assert.match(text.split("\n").at(-1), /หมอนทอง/);
});

test("routine: a week of evenings becomes 'usually around 20:00', and an early day is noticed", () => {
    const usage = {};
    // Weekdays 2026-10-05..09 and 12..16, always around 20:00–22:00
    for (const d of [ "05", "06", "07", "08", "09", "12", "13", "14", "15", "16" ]) {
        const hours = Array(24).fill(0);
        hours[20] = 10;
        hours[21] = 8;
        usage[`2026-10-${d}`] = { messages: 18, late: 0, hours, first: 20 * 60 + 5 };
    }
    const hours = Array(24).fill(0);
    hours[7] = 2;
    usage["2026-10-19"] = { messages: 2, late: 0, hours, first: 7 * 60 + 10 };
    const note = routineNote(usage, new Date("2026-10-19T07:15:00"));
    assert.match(note, /วันธรรมดา: มักทักครั้งแรกราว 20:00 น\. คุยกันเยอะช่วง 20–23 น\./);
    assert.match(note, /วันนี้ทักครั้งแรก 07:15 น\. เร็วกว่าปกติ/);
    assert.equal(routineNote({ "2026-10-18": usage["2026-10-16"] }, new Date("2026-10-19T07:15:00")), "");
});

test("pickCallback: an older dated memory, never a nickname or something from today", () => {
    const memory = "## ชื่อเรียก\n- [2026-09-01] เรียกผู้ใช้ว่าพี่\n\n## งาน\n- [2026-09-20] หัวหน้าให้ทำ OT ทุกวัน\n- [2026-10-18] วันนี้เหนื่อย";
    const pick = pickCallback(memory, { now: new Date("2026-10-19T12:00:00").getTime(), rand: () => 0 });
    assert.equal(pick, "งาน: หัวหน้าให้ทำ OT ทุกวัน (2026-09-20)");
    assert.equal(pickCallback("## ชื่อเรียก\n- [2026-09-01] พี่", { now: new Date("2026-10-19").getTime() }), "");
});

test("routine: 20:55 reads as 21:00, and chatting past midnight isn't a 00:30 'first message'", async () => {
    const usage = {};
    for (const d of [ "05", "06", "07", "08", "09" ]) {
        const hours = Array(24).fill(0);
        hours[20] = 5;
        usage[`2026-10-${d}`] = { messages: 5, late: 0, hours, first: 20 * 60 + 55 };
    }
    assert.match(routineNote(usage, new Date("2026-10-12T21:00:00")), /ราว 21:00 น\./);

    await recordUse(1, new Date("2026-11-03T00:30:00").getTime());
    await recordUse(1, new Date("2026-11-03T19:10:00").getTime());
    assert.equal((await loadUsage())["2026-11-03"].first, 19 * 60 + 10);
});

/* ------------------------------------ her life travels with her */

test("export/import and snapshots carry life.json, coach.json and usage.json", async () => {
    const { exportProfile, importProfile } = await import("../server/portable.js");
    const { writeFile: write } = await import("node:fs/promises");
    const dir = profiles.activeDir();
    await write(path.join(dir, "life.json"), JSON.stringify({ city: "ชลบุรี", goals: [ { title: "พันซับ" } ] }));

    const pack = await exportProfile(profiles.getActiveId());
    assert.match(pack.data.life, /ชลบุรี/);
    assert.ok(pack.data.usage);
    // Something that isn't an object is ignored on import
    const { id } = await importProfile({ ...pack, data: { ...pack.data, coach: "[1,2]" } });
    const moved = path.join(path.dirname(dir), id);
    assert.match(await readFile(path.join(moved, "life.json"), "utf8"), /พันซับ/);
    await assert.rejects(readFile(path.join(moved, "coach.json"), "utf8"));

    const snap = await profiles.snapshot("ทดสอบ");
    await write(path.join(dir, "life.json"), JSON.stringify({ city: "เชียงใหม่" }));
    await profiles.restoreSnapshot(snap);
    assert.match(await readFile(path.join(dir, "life.json"), "utf8"), /ชลบุรี/);
});
