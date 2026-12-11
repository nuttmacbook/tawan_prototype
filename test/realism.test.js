// Closer to a real person: when she's around, when she sleeps, how she texts first, and what she's told
// about a late reply. No brain and no network: the parts that decide timing are plain code.
import "./quiet.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.PERSONA_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "persona-realism-"));

const profiles = await import("../server/profiles.js");
await profiles.initProfiles();
const pacing = await import("../server/pacing.js");
const mood = await import("../server/mood.js");
const { replyNoteFor, planFollowUp, heldEffects, tidyProblem, isCrisis } = await import("../server/brain.js");
const life = await import("../server/life.js");
const store = await import("../server/store.js");
const { selectMemory } = await import("../server/recall.js");
const { pingDue } = await import("../server/away.js");
const { fitToday } = await import("../server/world.js");
const humanize = await import("../server/humanize.js");

const H = 3600000;
const at = (s) => new Date(s).getTime();

/** Her habits: up around 10, asleep around 3; one activity that always happens, so tests can see it */
async function setPersona({ chance = 0 } = {}) {
    await writeFile(path.join(profiles.botDir(), "persona.md"), [
        "# ตัวละคร",
        "- ชื่อ: ทดสอบ",
        "- เวลาตื่น: 10",
        "- เวลานอน: 3",
        "- ความเร็วพิมพ์: 6",
        "",
        "## กิจกรรมระหว่างวัน",
        `- อาบน้ำอยู่ | 0-24 | ${chance}% | 20-20 | ไม่เห็นมือถือ`,
        "",
    ].join("\n"));
}

/* ------------------------------------ sleep */

test("sleep: bedtime and wake-up move a little from day to day, the same all day", () => {
    const habits = { wakeHour: 10, sleepHour: 3 };
    const days = [ "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05" ].map((d) => pacing.sleepTimes(at(`${d}T12:00:00`), habits, "x"));
    for (const { bed, wake } of days) {
        assert.ok(bed >= 2.25 && bed <= 4, `bed ${bed}`);
        assert.ok(wake >= 9.75 && wake <= 11.5, `wake ${wake}`);
    }
    assert.ok(new Set(days.map((d) => d.wake.toFixed(2))).size > 1, "not the same time every day");
    assert.deepEqual(pacing.sleepTimes(at("2026-12-01T01:00:00"), habits, "x"), pacing.sleepTimes(at("2026-12-01T23:00:00"), habits, "x"));
});

test("sleep: a message at 5am waits for the morning, even with the page open", async () => {
    await setPersona();
    const plan = await pacing.planReply({ texts: [ "ตื่นยัง" ], now: at("2026-12-02T05:00:00") });
    assert.equal(plan.isAsleep, true);
    assert.ok(plan.readMs > 4 * H, `read in ${plan.readMs / H} h`);
});

test("sleep: a conversation keeps her up a little past bedtime, not all night", async () => {
    await setPersona();
    const habits = { wakeHour: 10, sleepHour: 3 };
    const { bed } = pacing.sleepTimes(at("2026-12-02T12:00:00"), habits, profiles.currentId());
    const justPast = at("2026-12-02T00:00:00") + (bed + 0.5) * H;
    const talking = { lastAgentAt: justPast - 60000 };
    assert.equal((await pacing.planReply({ texts: [ "ยังไม่นอนอีกหรอ" ], now: justPast, ...talking })).isAsleep, false);
    assert.equal((await pacing.planReply({ texts: [ "ยังไม่นอนอีกหรอ" ], now: justPast })).isAsleep, true, "nobody talking: asleep");
    const late = justPast + 1.5 * H;
    assert.equal((await pacing.planReply({ texts: [ "ยังอยู่มั้ย" ], now: late, lastAgentAt: late - 60000 })).isAsleep, true, "fell asleep in the end");
});

test("sleep: after her goodnight she glances for a few minutes, then sleeps until morning", async () => {
    await setPersona();
    const sleptAt = at("2026-12-02T01:30:00");
    const glance = await pacing.planReply({ texts: [ "ฝันดี" ], now: sleptAt + 60000, lastAgentAt: sleptAt, sleptAt });
    assert.equal(glance.isAsleep, false);
    const later = await pacing.planReply({ texts: [ "หลับยัง" ], now: sleptAt + 10 * 60000, lastAgentAt: sleptAt, sleptAt });
    assert.equal(later.isAsleep, true);
    assert.ok(later.readMs > 7 * H);
});

/* ------------------------------------ busy mid-conversation */

test("busy: mid-conversation she answers first and says she's going, then she's away without excuses", async () => {
    await setPersona({ chance: 100 });
    pacing.clearActivity();
    const now = at("2026-12-02T20:00:00");
    // busyInChatScale makes 100% a 10% chance mid-conversation; try until it happens
    let plan;
    for (let i = 0; i < 200 && !plan?.reasons.some((r) => r.includes("บอกว่าจะไป")); i++) {
        pacing.clearActivity();
        plan = await pacing.planReply({ texts: [ `ข้อความ ${i}` ], now, lastAgentAt: now - 60000 });
    }
    assert.ok(plan.reasons.some((r) => r.includes("บอกว่าจะไป")), "she's going after this reply");
    assert.equal(plan.activity, "");
    assert.ok(plan.readMs < 60000, "this message is answered now");
    assert.equal(pacing.takeLeaving(now), "อาบน้ำอยู่");
    assert.equal(pacing.takeLeaving(now), "", "said once");

    const next = await pacing.planReply({ texts: [ "โอเค" ], now: now + 5 * 60000, lastAgentAt: now });
    assert.equal(next.activity, "", "she told you already: nothing to explain");
    assert.ok(next.readMs > 10 * 60000, "she reads it when she's back");
});

test("busy: out of the blue it can hold a reply; then not again within the hour", async () => {
    await setPersona({ chance: 100 });
    pacing.clearActivity();
    const now = at("2026-12-02T15:00:00");
    const plan = await pacing.planReply({ texts: [ "หวัดดี" ], now });
    assert.equal(plan.activity, "อาบน้ำอยู่");
    const after = now + 25 * 60000;
    assert.equal((await pacing.planReply({ texts: [ "ว่างยัง" ], now: after })).activity, "", "nothing new so soon");
});

/* ------------------------------------ what she's told about a late reply */

test("replyNoteFor: nothing for a short wait, no minutes and no apology for a long one", () => {
    assert.equal(replyNoteFor({ activity: "กินข้าวอยู่", waitedMs: 10 * 60000 }), "");
    const late = replyNoteFor({ activity: "กินข้าวอยู่", waitedMs: 40 * 60000 });
    assert.match(late, /กินข้าวอยู่/);
    assert.doesNotMatch(late, /\d/);
    assert.match(late, /ไม่ต้องขอโทษ/);
    assert.equal(replyNoteFor({ waitedMs: 3 * H }), "", "no reason given, none invented");
    assert.match(replyNoteFor({ sleptThrough: true, waitedMs: 8 * H }), /หลับ/);
    assert.match(replyNoteFor({ leaving: "อาบน้ำอยู่" }), /บอกผู้ใช้สั้น ๆ ก่อนไป/);
});

/* ------------------------------------ texting first */

test("planFollowUp: an afterthought soon, a check much later, nothing after goodbye", () => {
    const now = at("2026-12-02T20:00:00");
    assert.equal(planFollowUp({ isGoodbye: true, now, rand: () => 0 }), null);
    const soon = planFollowUp({ now, rand: () => 0 });
    assert.equal(soon.kind, "afterthought");
    assert.ok(soon.at - now >= 4 * 60000 && soon.at - now <= 20 * 60000);
    // Not an afterthought (0.5 > chance), then a nudge (0.1 < chance)
    const rolls = [ 0.5, 0.1, 0.5 ];
    const later = planFollowUp({ now, idleMinutes: 15, rand: () => rolls.shift() ?? 0.5 });
    assert.equal(later.kind, "nudge");
    assert.ok(later.at - now >= 30 * 60000 && later.at - now <= 90 * 60000);
    assert.equal(planFollowUp({ now, idleMinutes: 0, rand: () => 0.5 }), null);
});

test("texting first: counted until you answer", async () => {
    assert.equal(await mood.noteInitiation(), 1);
    assert.equal(await mood.noteInitiation(), 2);
    assert.equal((await mood.loadState()).unanswered, 2);
    await mood.markUserMessage();
    assert.equal((await mood.loadState()).unanswered, 0);
});

/* ------------------------------------ how she types */

test("tameLaughs: one laugh a turn, and none tacked on when she's been laughing all along", () => {
    assert.deepEqual(humanize.tameLaughs([ "จริงดิ 555", "5555", "โอเค 555" ]), [ "จริงดิ 555", "โอเค" ]);
    const lately = [ "a 555", "b 555", "c", "d 555", "e 5555" ];
    assert.deepEqual(humanize.tameLaughs([ "จริงดิ 555", "ราคา 1555 บาท" ], { recent: lately }), [ "จริงดิ", "ราคา 1555 บาท" ]);
    // A laugh on its own, at something funny, stays
    assert.deepEqual(humanize.tameLaughs([ "55555555" ], { recent: lately }), [ "55555555" ]);
    // You hardly laugh: she laughs less too
    assert.deepEqual(humanize.tameLaughs([ "ได้ดิ 555" ], { recent: [ "x 555", "y", "z", "w" ], userLaughs: false }), [ "ได้ดิ 555" ]);
    assert.deepEqual(humanize.tameLaughs([ "ได้ดิ 555" ], { recent: [ "x 555", "y 555", "z", "w" ], userLaughs: false }), [ "ได้ดิ" ]);
});

test("oneQuestion and fitLength: one question a reply, and about as long as the moment asks", () => {
    assert.deepEqual(humanize.oneQuestion([ "กินไรยัง", "ไปไหนมา", "โอเค" ]), [ "กินไรยัง", "โอเค" ]);
    assert.deepEqual(humanize.fitLength([ "หนึ่งสองสามสี่ห้า", "อีกอันนึงยาวหน่อยนะ", "สาม" ], 25), [ "หนึ่งสองสามสี่ห้า" ]);
    assert.deepEqual(humanize.fitLength([ "ข้อความแรกที่ยาวมากกกกกกกกกกกกกกกกกกกกกกก" ], 10).length, 1, "the first bubble always stays");
});

test("repetitionNote: habits counted over the day, her lines never quoted back", () => {
    const today = [ "ไม่ไปไหนหรอก", "รออยู่นะ", "555 ได้ดิ", "5555", "โห ดีจัง 555", "โหหห", "โห", "ดื่มน้ำด้วยนะ", "กินข้าวยัง", "555" ];
    const note = humanize.repetitionNote(today);
    assert.match(note, /ไม่ไปไหน.*\(2 ครั้ง\)/);
    assert.match(note, /หัวเราะ.*\(4 ครั้ง\)/);
    assert.match(note, /"โห" \(3 ครั้ง\)/);
    assert.doesNotMatch(note, /ดีจัง|รออยู่นะ/);
});

test("typos: a neighbouring key on the Thai keyboard, never in chat-speak on purpose", () => {
    const [ typo, meant ] = humanize.makeTypo("ไปตลาดมา", () => 0);
    assert.equal(meant, "ไปตลาดมา");
    assert.notEqual(typo, meant);
    assert.equal(Array.from(typo).length, Array.from(meant).length);
    assert.equal(humanize.makeTypo("บ้าาาา", () => 0), null);
    assert.equal(humanize.makeTypo("555", () => 0), null);
});

test("SERIOUS: grief, breakups and crisis words count; a joke about dying doesn't", () => {
    for (const t of [ "แม่เสียชีวิตเมื่อคืน", "เลิกกันแล้ว", "ไม่มีแรงจะใช้ชีวิต", "อยากตาย", "ไม่อยากมีชีวิตอยู่แล้ว" ]) assert.ok(humanize.SERIOUS.test(t), t);
    for (const t of [ "ขำจะตาย", "กินข้าวยัง", "ตายแล้ว ลืมของ" ]) assert.ok(!humanize.SERIOUS.test(t), t);
});

/* ------------------------------------ her feelings, her life, the two of you */

const today = () => new Date().toLocaleDateString("sv-SE");
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString("sv-SE");

test("threads: the same thing in other words is one thread; old ones stop coming up; a worry comes first", async () => {
    await writeFile(profiles.fileOf("threads"), [
        "# เรื่องค้าง", "",
        `- [ ] ${daysAgo(5)} | ถามได้: ${daysAgo(5)} | คืนนี้พี่ไปผับ เช็กว่าถึงห้องยัง`,
        `- [ ] ${daysAgo(20)} | ถามได้: ${daysAgo(19)} | พี่จะไปสัมภาษณ์งาน`,
        `- [ ] ${daysAgo(1)} | ถามได้: ${today()} | พี่จะไปหาหมอฟัน`,
        "",
    ].join("\n"));
    const live = await life.loadThreads();
    assert.deepEqual(live.map((t) => t.about), [ "พี่จะไปหาหมอฟัน" ]);
    assert.match(await life.addThread("พี่จะไปหาหมอฟันพรุ่งนี้", today()), /มีเรื่องค้างนี้อยู่แล้ว/);
    assert.match(await life.addThread(`${life.WORRY} ผู้ใช้พูดว่า "ไม่อยากอยู่แล้ว"`, today()), /จดเรื่องค้าง/);
    const worry = (await life.loadThreads()).find((t) => t.isWorry);
    assert.ok(worry);
});

test("pingDue: worried, she checks after about 2, 12, 24 and 48 hours, then waits", () => {
    const now = at("2026-12-10T12:00:00");
    const worried = { awayHours: 2, maxPerDay: 4, followUps: [ 10, 12, 24 ], now };
    assert.ok(pingDue({ ...worried, lastSeen: now - 2.5 * H }));
    const log = (n, ago) => ({ date: "2026-12-10", count: 0, lastAt: now - ago * H, unanswered: n });
    assert.equal(pingDue({ ...worried, lastSeen: now - 50 * H, log: log(1, 9) }), null);
    assert.ok(pingDue({ ...worried, lastSeen: now - 50 * H, log: log(1, 11) }));
    assert.equal(pingDue({ ...worried, lastSeen: now - 99 * H, log: log(4, 30) }), null);
});

test("diary: her own life, a few lines a day, and the newest few days in the prompt", async () => {
    await writeFile(profiles.fileOf("diary"), "# ไดอารี่\n");
    assert.match(await life.writeDiary("พี่บอกว่าเหนื่อยมาก ใจบีบเลย"), /ชีวิตของคุณเอง/);
    assert.match(await life.writeDiary("ตัดคลิปเสร็จไปสองตัว เหนื่อยแต่ภูมิใจ"), /จดไดอารี่/);
    assert.match(await life.writeDiary("ตัดคลิปเสร็จไปสองตัว เหนื่อยแต่ภูมิใจมาก"), /มีเรื่องนี้แล้ว/);
    await life.writeDiary("ไปกินหมูกระทะกับพ่อ");
    await life.writeDiary("ย่าทำแกงส้มให้กิน");
    assert.match(await life.writeDiary("เดินเล่นริมหาดตอนเย็น"), /พอแล้ว/);
    await writeFile(profiles.fileOf("diary"), [
        "# ไดอารี่", "",
        `## ${daysAgo(9)}`, "- เรื่องเก่ามาก", "",
        `## ${daysAgo(1)}`, "- พี่ถามว่าคิดถึงไหม", "- ไปตลาดนัดซื้อผ้า", "",
        `## ${today()}`, `- ${"ก".repeat(1400)}`, "- ตื่นมาฝนตก",
    ].join("\n"));
    const { recent, hasToday } = await life.loadDiary();
    assert.equal(hasToday, true);
    assert.doesNotMatch(recent, /เรื่องเก่ามาก|พี่ถามว่า/);
    assert.match(recent, /ตื่นมาฝนตก/);
    assert.ok(recent.length <= 1600);
});

test("relationship status: one line, replaced, never two 'truths' at once", async () => {
    await writeFile(profiles.fileOf("relation"), "## ความสัมพันธ์กับผู้ใช้คนนี้\n- รู้จักกันมานาน\n");
    await life.setRelationStatus("ยังไม่ได้คบกัน");
    await life.setRelationStatus("พี่มีแฟนอยู่ แต่ยังคุยกันทุกวัน");
    const text = await readFile(profiles.fileOf("relation"), "utf8");
    assert.equal(text.match(/สถานะตอนนี้/g)?.length, 1);
    assert.match(text, /สถานะตอนนี้: พี่มีแฟนอยู่/);
    assert.match(text, /รู้จักกันมานาน/);
});

test("held back: what she'd say about herself waits for her reply, and a cut reply drops it", async () => {
    await writeFile(profiles.fileOf("relation"), "## ความสัมพันธ์กับผู้ใช้คนนี้\n");
    await heldEffects.run("update_relationship", { status: "คบกันแล้ว" });
    await heldEffects.hold();
    assert.doesNotMatch(await readFile(profiles.fileOf("relation"), "utf8"), /คบกันแล้ว/);
    heldEffects.drop(0);
    await heldEffects.commit();
    assert.doesNotMatch(await readFile(profiles.fileOf("relation"), "utf8"), /คบกันแล้ว/, "never said, never written");

    await heldEffects.run("update_relationship", { status: "คบกันแล้ว" });
    await heldEffects.hold();
    await heldEffects.commit();
    assert.match(await readFile(profiles.fileOf("relation"), "utf8"), /คบกันแล้ว/);
});

test("dates: the same day told again in other words keeps one line", async () => {
    await writeFile(profiles.fileOf("dates"), "# วันสำคัญ\n");
    await life.noteDate({ what: "วันครบรอบคบกับพี่ (ใช้วันเดิมจากรอบแรก)", date: "02-23" });
    await life.noteDate({ what: "วันครบรอบคบกับพี่ (นับต่อจากรอบแรก)", date: "02-23" });
    await life.noteDate({ what: "วันเกิดพี่", date: "06-01" });
    const lines = (await readFile(profiles.fileOf("dates"), "utf8")).split("\n").filter((l) => l.startsWith("- "));
    assert.deepEqual(lines, [ "- 02-23 | วันครบรอบคบกับพี่ (นับต่อจากรอบแรก)", "- 06-01 | วันเกิดพี่" ]);
});

test("memory: facts about you under any heading come first, newest first; no doubled dates", async () => {
    await writeFile(profiles.fileOf("memory"), "# ความจำ\n");
    assert.match(await store.remember("ข้อมูลพี่", "[2026-10-20] พี่ชอบกินซูชิ"), /จำแล้ว/);
    assert.doesNotMatch(await readFile(profiles.fileOf("memory"), "utf8"), /\] \[2026/);

    const filler = Array.from({ length: 60 }, (_, i) => `- [2026-0${1 + (i % 9)}-1${i % 9}] เรื่องทั่วไปเรื่องที่ ${i} ${"ฯ".repeat(40)}`).join("\n");
    const memory = `## ข้อมูลพี่\n- [2026-01-01] พี่ชื่อนัท\n- [2026-12-01] พี่ย้ายไปอยู่พัทยา\n\n## ทั่วไป\n${filler}`;
    const picked = selectMemory(memory, "วันนี้ฝนตก", 1500);
    assert.match(picked.text, /พี่ชื่อนัท/);
    assert.match(picked.text, /ย้ายไปอยู่พัทยา/);
});

test("moods: hurt fades over days, a sulk in hours; a long-gone feeling makes room for a new one", async () => {
    const t0 = at("2026-12-01T12:00:00");
    await writeFile(profiles.fileOf("state"), [
        "## อารมณ์ (0–10)",
        "- ดีใจ: 6 (ปกติ 6)", "- เหงา: 3 (ปกติ 3)", "- งอน: 6 (ปกติ 0)", "- เหนื่อย: 3 (ปกติ 3)", "- ตื่นเต้น: 5 (ปกติ 5)", "- กังวล: 1 (ปกติ 1)",
        "- เจ็บ: 6 (ปกติ 0)", "- a: 0 (ปกติ 0)", "- b: 0 (ปกติ 0)", "- c: 0 (ปกติ 0)", "- d: 0 (ปกติ 0)", "- e: 0 (ปกติ 0)",
        "## ความสัมพันธ์", "- ความสนิท: 69.9", `- อัปเดตอารมณ์ล่าสุด: ${new Date(t0).toLocaleString("sv-SE").replace(" ", "T")}`,
    ].join("\n"));
    const later = await mood.passTime(t0 + 6 * H);
    const v = (name) => later.moods.find((m) => m.name === name)?.value;
    assert.equal(v("งอน"), 0);
    assert.ok(v("เจ็บ") > 4.5, `เจ็บ ${v("เจ็บ")}`);
    assert.match(await mood.adjustMood({ "หึง": 2 }), /หึง \+2/);
    await mood.markUserMessage(t0 + 7 * H, 3);
    await mood.markUserMessage(t0 + 8 * H, 3);
    assert.equal((await mood.loadState()).closeness, 70, "chatting alone stops at 70");
});

test("tidyProblem: a memory full of repeats may shrink a lot, but not what it knows about you", () => {
    const before = `## ข้อมูลพี่\n${Array.from({ length: 8 }, (_, i) => `- [2026-01-0${i + 1}] พี่ข้อ ${i}`).join("\n")}\n\n## ทั่วไป\n${Array.from({ length: 30 }, (_, i) => `- [2026-02-01] ซ้ำ ${i % 3}`).join("\n")}`;
    const merged = `## ข้อมูลพี่\n${Array.from({ length: 8 }, (_, i) => `- [2026-01-0${i + 1}] พี่ข้อ ${i}`).join("\n")}\n\n## ทั่วไป\n- [2026-02-01] ซ้ำ 0\n- [2026-02-01] ซ้ำ 1\n- [2026-02-01] ซ้ำ 2`;
    assert.equal(tidyProblem(before, merged), "");
    const lost = `## ข้อมูลพี่\n- [2026-01-01] พี่ข้อ 0\n\n## ทั่วไป\n- [2026-02-01] ซ้ำ 0`;
    assert.match(tidyProblem(before, lost), /ความจำสำคัญ/);
});

test("fitToday: her plan and her stories make it in; lines are dropped whole", () => {
    const md = [
        "# วันนี้ของตะวัน (2026-12-12)",
        "## อากาศ", "- ร้อน",
        "## เรื่องรอบตัว", ...Array.from({ length: 30 }, (_, i) => `- ข่าวที่ ${i} ${"ข".repeat(60)}`),
        "## แผนวันนี้", "- 10:00–12:00 ตัดคลิป",
        "## เรื่องยาวในชีวิต", "- ร้านกาแฟ: วันนี้ไปดูทำเล",
    ].join("\n");
    const out = fitToday(md, 600);
    assert.ok(out.length <= 600);
    assert.match(out, /ตัดคลิป/);
    assert.match(out, /ร้านกาแฟ/);
    for (const line of out.split("\n").filter((l) => l.startsWith("- ข่าว"))) assert.match(line, /ข{60}$/);
});

test("isCrisis: words that may mean self-harm, not everyday complaining", () => {
    for (const t of [ "ไม่อยากอยู่แล้ว", "ไม่มีแรงจะใช้ชีวิตแล้ว", "อยากตาย" ]) assert.ok(isCrisis(t), t);
    for (const t of [ "ร้อนจนอยากตาย", "อยากตาย 555 การบ้านเยอะ", "กินข้าวยัง" ]) assert.ok(!isCrisis(t), t);
});
