// Closer to a real person: when she's around, when she sleeps, how she texts first, and what she's told
// about a late reply. No brain and no network: the parts that decide timing are plain code.
import "./quiet.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.PERSONA_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "persona-realism-"));

const profiles = await import("../server/profiles.js");
await profiles.initProfiles();
const pacing = await import("../server/pacing.js");
const mood = await import("../server/mood.js");
const { replyNoteFor, planFollowUp } = await import("../server/brain.js");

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
