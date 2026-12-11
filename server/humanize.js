/* ------------------------------------ settings */

// Defaults when style.md has no "## ตั้งค่าการพิมพ์" section
const DEFAULTS = {
    maiToMai: true,       // ไหม → มั้ย
    dropPolite: true,     // ค่ะ/คะ/ครับ at the end of a bubble
    dropPeriod: true,
    calmBang: true,       // at most one "!" and often none
    dropQuestion: 0.3,    // chance to drop a trailing "?"
    typo: 0.04,           // chance of a typo in a reply (most are left as they are, like people do)
    rethink: true,        // a message arriving before her first bubble shows: drop the reply and think again (one more brain call)
    typoUnsend: 0.5,      // of the typos she does fix: share fixed by unsending and sending again, instead of "*fix"
    hesitate: 0.08,       // chance she starts typing, stops, and starts again before her first bubble
};

// Most small typos in real chats are never fixed; a "*fix" after every one looks staged
const LEAVE_TYPO = 0.55;

const LABELS = {
    maiToMai: "แปลงไหมเป็นมั้ย",
    dropPolite: "ตัดค่ะครับ",
    dropPeriod: "ตัดจุดท้ายประโยค",
    calmBang: "ลดเครื่องหมายตกใจ",
    dropQuestion: "ตัดเครื่องหมายคำถามท้าย",
    typo: "พิมพ์ผิดแล้วแก้",
    rethink: "คิดใหม่เมื่อถูกพิมพ์แทรก",
    typoUnsend: "พิมพ์ผิดแล้วยกเลิกส่ง",
    hesitate: "พิมพ์แล้วลบ",
};

/**
 * Reads the "ตั้งค่าการพิมพ์" lines from style.md. "ใช่/ไม่" become booleans, numbers stay numbers.
 * @param {string} style
 */
export function styleSettings(style) {
    const out = { ...DEFAULTS };
    for (const [ key, label ] of Object.entries(LABELS)) {
        const raw = String(style ?? "").match(new RegExp(`-\\s*${label}\\s*[:：]\\s*(\\S+)`))?.[1];
        if (raw == null) continue;
        if (/^(ใช่|yes|true|เปิด)$/i.test(raw)) out[key] = typeof DEFAULTS[key] === "number" ? 1 : true;
        else if (/^(ไม่|no|false|ปิด)$/i.test(raw)) out[key] = typeof DEFAULTS[key] === "number" ? 0 : false;
        else if (Number.isFinite(Number(raw))) out[key] = Math.min(1, Math.max(0, Number(raw)));
    }
    return out;
}

/* ------------------------------------ rewrites */

// A moment that needs care: no typos, no games, no wandering off, no "busy" excuses.
// Shared by pacing.js and brain.js so they agree on what counts.
export const SERIOUS = new RegExp([
    "เศร้า", "ร้องไห้", "ไม่ไหว", "อยากตาย", "ไม่อยากอยู่", "ไม่อยากมีชีวิต", "ฆ่าตัวตาย", "ทำร้ายตัวเอง", "กรีด",
    "เครียดมาก", "ซึมเศร้า", "แพนิค", "panic", "ป่วย", "โรงพยาบาล", "เสียชีวิต", "ตายไป", "จากไปแล้ว", "งานศพ",
    "อุบัติเหตุ", "เลิกกัน", "โดนทิ้ง", "ถูกทิ้ง", "นอกใจ", "ไม่มีแรง", "หมดแรงจะ", "เหนื่อยกับชีวิต", "สิ้นหวัง", "ท้อมาก",
    "ไม่มีใครรัก", "ไม่มีใครสนใจ", "ตัวคนเดียว", "ช่วยด้วย", "ด่วน",
].join("|"), "i");

// The Thai keyboard (Kedmanee), unshifted rows: a slip lands on the key next door
const KEY_ROWS = [ "ๅ/-ภถุึคตจขช", "ๆไำพะัีรนยบลฃ", "ฟหกดเ้่าสวง", "ผปแอิืทมใฝ" ];
const NEIGHBOURS = new Map();
for (const row of KEY_ROWS) {
    const keys = Array.from(row);
    keys.forEach((k, i) => NEIGHBOURS.set(k, [ keys[i - 1], keys[i + 1] ].filter((n) => n && /[ก-ฮ]/.test(n))));
}
// Words people misspell on purpose in chat ("บ้าาา", "คับ", "เดะ") are left alone
const ON_PURPOSE = /([ก-๙])\1|5{2,}|คับ|งับ|เดะ|มะ|ป่ะ|ม่าย|ค่า+|จ้า+|อ่ะ|เค้า|ตะเอง/;
const CONSONANT = /[ก-ฮ]/;

/**
 * One key next to the right one, like a thumb slipping. Returns [ typo, the word as meant ], or null.
 * Only consonants that have a consonant neighbour, so vowels and tone marks stay where they belong.
 */
export function makeTypo(text, rand = Math.random) {
    const words = text.split(" ");
    const candidates = words
        .map((w, i) => ({ w, i }))
        .filter(({ w }) => Array.from(w).length >= 3 && Array.from(w).length <= 12 && /[฀-๿]/.test(w) && !ON_PURPOSE.test(w));
    if (!candidates.length) return null;

    const { w, i } = candidates[Math.floor(rand() * candidates.length)];
    const chars = Array.from(w);
    const spots = chars.map((c, k) => k).filter((k) => k > 0 && CONSONANT.test(chars[k]) && NEIGHBOURS.get(chars[k])?.length);
    if (!spots.length) return null;

    const k = spots[Math.floor(rand() * spots.length)];
    const options = NEIGHBOURS.get(chars[k]);
    const broken = [ ...chars.slice(0, k), options[Math.floor(rand() * options.length)], ...chars.slice(k + 1) ].join("");
    const typoWords = [ ...words ];
    typoWords[i] = broken;
    return [ typoWords.join(" "), w ];
}

/**
 * Light clean-up after the model answers: removes the written-Thai habits that make chat feel stiff.
 * Keeps it subtle on purpose; heavy rewriting would look staged.
 * @param {string[]} bubbles
 * @param {string} style contents of style.md
 * @param {{ allowTypo?: boolean }} [options] turn typos off for serious moments
 * @returns {string[]}
 */
export function humanize(bubbles, style, options = {}) {
    return humanizeReply(bubbles, style, options).bubbles;
}

/**
 * humanize() plus the little things a person does while sending:
 * unsend: indexes of bubbles she sends and then takes back (a typo she resends correctly)
 * hesitate: she starts typing, stops, and starts again before the first bubble
 * @param {string[]} bubbles
 * @param {string} style contents of style.md
 * @param {{ allowTypo?: boolean }} [options] off for serious moments: no typos, no hesitation games
 * @returns {{ bubbles: string[], unsend: number[], hesitate: boolean }}
 */
export function humanizeReply(bubbles, style, { allowTypo = true } = {}) {
    const s = styleSettings(style);
    const unsend = [];
    let out = (Array.isArray(bubbles) ? bubbles : []).map((b) => {
        let t = String(b ?? "").trim();
        // Not the silk kind: ผ้าไหม, เส้นไหม, หนอนไหม are words, not the question particle.
        // Never inside [ตอบกลับ "..."] or a link: a quote or an address must stay exact
        if (s.maiToMai) {
            t = t.split(/(\[[^\]]*\]|https?:\/\/\S+)/)
                .map((part, i) => (i % 2 ? part : part.replace(/(?<!ผ้า|เส้น|หนอน|ใย)ไหม(?=$|[\s?!.,)])/g, "มั้ย")))
                .join("");
        }
        if (s.dropPolite) t = t.replace(/\s*(นะ)?(ค่ะ|คะ|ครับ)(?=[\s?!.]*$)/, (_, na) => (na ? "นะ" : ""));
        if (s.dropPeriod) t = t.replace(/(?<!\.)\.$/, "");
        if (s.calmBang) {
            t = t.replace(/!{2,}/g, "!");
            if (Math.random() < 0.5) t = t.replace(/!$/, "");
        }
        if (s.dropQuestion && Math.random() < s.dropQuestion) t = t.replace(/\?$/, "");
        return t.trim();
    }).filter(Boolean);

    // Never in messages with numbers (times, phone numbers), links (a broken link) or app tokens
    // like [ส่งรูป:...] / [ตอบกลับ "..."]
    if (allowTypo && s.typo > 0 && Math.random() < s.typo && out.length) {
        const i = Math.floor(Math.random() * out.length);
        const typo = /\d|\[|https?:/.test(out[i]) ? null : makeTypo(out[i]);
        const fix = Math.random();
        if (typo && fix < LEAVE_TYPO) {
            // Sent as it is; nobody fixes every slip
            out = [ ...out.slice(0, i), typo[0], ...out.slice(i + 1) ];
        } else if (typo && Math.random() < s.typoUnsend) {
            // Sent with the typo, taken back, then sent again correctly
            out = [ ...out.slice(0, i), typo[0], out[i], ...out.slice(i + 1) ];
            unsend.push(i);
        } else if (typo) {
            out = [ ...out.slice(0, i), typo[0], `*${typo[1]}`, ...out.slice(i + 1) ];
        }
    }
    const hesitate = allowTypo && out.length > 0 && Math.random() < s.hesitate;
    return { bubbles: out, unsend, hesitate };
}

/* ------------------------------------ habits she overdoes */

// Not inside a number: "1555 บาท" is a price
const LAUGH = /\s*(?:(?<!\d)5{3,}(?!\d)\+*|ถถถ+|ฮ่า+(?:ๆ)?)\s*/g;
const isOnlyLaugh = (t) => !String(t ?? "").replace(LAUGH, "").trim();

/**
 * "555" on most messages is a model habit, not a person's. At most one laugh a turn, and when she's
 * been laughing in most recent turns (or you hardly laugh), the 555 tacked onto sentences goes;
 * a bubble that is only a laugh, as a reaction to something funny, stays.
 * @param {string[]} bubbles this reply
 * @param {{ recent?: string[], userLaughs?: boolean }} [context] her recent replies; whether you laugh a lot
 * @returns {string[]}
 */
export function tameLaughs(bubbles, { recent = [], userLaughs = true } = {}) {
    const list = Array.isArray(bubbles) ? bubbles.map((b) => String(b ?? "")) : [];
    const hasLaugh = (t) => new RegExp(LAUGH.source).test(t);
    const lately = (recent ?? []).slice(-8);
    const rate = lately.length ? lately.filter(hasLaugh).length / lately.length : 0;
    const isOverdone = rate > (userLaughs ? 0.5 : 0.25);
    let kept = 0;
    return list
        .map((b) => {
            if (!hasLaugh(b)) return b;
            if (isOnlyLaugh(b)) return kept++ ? "" : b;
            if (isOverdone || kept) return b.replace(LAUGH, " ").replace(/\s{2,}/g, " ").trim();
            kept++;
            return b;
        })
        .filter((b) => b.trim());
}

/**
 * At most one question a turn: a second question in a row reads like an interview.
 * Later bubbles that are only questions are dropped (the first question stays).
 */
export function oneQuestion(bubbles) {
    let asked = false;
    return (Array.isArray(bubbles) ? bubbles : []).filter((b) => {
        if (!isQuestion(b)) return true;
        if (asked) return false;
        asked = true;
        return true;
    });
}

/**
 * Keeps a reply within the turn's length: trailing bubbles go once the total passes `maxChars`.
 * Never cuts inside a bubble (half a sentence looks broken), and the first bubble always stays.
 */
export function fitLength(bubbles, maxChars) {
    const list = Array.isArray(bubbles) ? bubbles : [];
    if (!(maxChars > 0)) return list;
    const out = [];
    let total = 0;
    for (const b of list) {
        const n = Array.from(String(b ?? "")).length;
        if (out.length && total + n > maxChars) break;
        out.push(b);
        total += n;
    }
    return out;
}

/* ------------------------------------ mirroring and repetition */

const PARTICLES = [ "นะ", "น้า", "อ่ะ", "อะ", "อ่า", "จ้า", "จ้ะ", "ครับ", "ค่ะ", "แหละ", "ดิ", "เลย", "ป่ะ", "ปะ", "มะ", "เนอะ", "งับ", "ฮะ", "เด้อ", "เนี่ย" ];
const LAUGHS = /(?<!\d)5{3,}(?!\d)|ฮ่า|ขำ|ถถถ/;

/**
 * How the user types, so she can match their rhythm the way friends drift toward each other.
 * @param {string[]} texts the user's recent messages
 * @returns {string} prompt lines, or "" when there's too little to go on
 */
export function userStyleNote(texts) {
    const list = (texts ?? []).map((t) => String(t ?? "").trim()).filter((t) => t && !t.startsWith("[ระบบ"));
    if (list.length < 3) return "";

    const avg = Math.round(list.reduce((n, t) => n + Array.from(t).length, 0) / list.length);
    const laughs = list.filter((t) => LAUGHS.test(t)).length / list.length;
    const emoji = list.filter((t) => /\p{Extended_Pictographic}/u.test(t)).length / list.length;
    const stretched = list.filter((t) => /([฀-๿a-z])\1{2,}/i.test(t)).length / list.length;
    const particles = PARTICLES
        .map((p) => [ p, list.filter((t) => t.endsWith(p)).length ])
        .filter(([ , n ]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([ p ]) => p);

    const lines = [
        `- ผู้ใช้พิมพ์เฉลี่ย ${avg} ตัวอักษรต่อข้อความ${avg < 15 ? " (สั้นมาก ตอบสั้นตาม)" : avg > 60 ? " (ยาว ตอบยาวขึ้นได้)" : ""}`,
        laughs > 0.25 ? "- ผู้ใช้หัวเราะ 555 บ่อย เล่นมุกได้" : laughs < 0.1 ? "- ผู้ใช้แทบไม่พิมพ์ 555 ไม่ต้องหัวเราะท้ายประโยค ขำเฉพาะตอนที่ตลกจริง" : "",
        emoji > 0.3 ? "- ผู้ใช้ใช้อีโมจิบ่อย" : emoji === 0 ? "- ผู้ใช้แทบไม่ใช้อีโมจิ ใช้ให้น้อยลง" : "",
        stretched > 0.2 ? "- ผู้ใช้ชอบลากเสียง (เช่น ง่วงงง)" : "",
        particles.length ? `- ผู้ใช้ลงท้ายบ่อยด้วย: ${particles.join(", ")}` : "",
    ].filter(Boolean);

    return lines.join("\n");
}

/** "บ้าาาา" and "บ้าา" are the same word to a reader; "5555555" is "555" */
const fold = (t) => String(t ?? "").replace(/(?<!\d)5{3,}(?!\d)/g, "555").replace(/([ก-๙a-z])\1{1,}/gi, "$1");

/** First word of a bubble, which is where repetition shows first ("โห...", "อ้าว...") */
const openerOf = (t) => Array.from(fold(t).trim().split(/[\s!?.]/)[0] ?? "").slice(0, 5).join("");

// Habits a model falls into and a person wouldn't repeat all day: counted, never quoted back
// (quoting her own lines to her made her repeat them more)
const PET_HABITS = [
    { label: "หัวเราะ 555 / ฮ่าๆ", re: /(?<!\d)5{3,}(?!\d)|ฮ่า|ถถ/, max: 3 },
    { label: "บอกว่าจะรอ / ไม่ไปไหน / อยู่ตรงนี้", re: /ไม่ไปไหน|รออยู่|รอนะ|จะรอ|อยู่ตรงนี้|อยู่นี่นะ|ไม่หายไปไหน/, max: 1 },
    { label: "ขอโทษ / โทษที / โทด", re: /ขอโทษ|โทษที|โทด|ซอรี่|sorry/i, max: 1 },
    { label: "บอกเวลาหรือนับนาที", re: /\d+\s*(?:นาที|ชั่วโมง|ชม)|(?:ตี|บ่าย)\s*\d|\d{1,2}[:.]\d{2}/, max: 1 },
    { label: "เขิน / ใจฟู / บ้า", re: /เขิน|ใจฟู|บ้า(?!ง|น)/, max: 2 },
    { label: "ปิดด้วย ...เนี่ย", re: /เนี่ย[\s?!.]*$/, max: 2 },
    { label: "อีโมจิ", re: /\p{Extended_Pictographic}/u, max: 3 },
    { label: "ห่วงให้กินข้าว / ดื่มน้ำ / พักผ่อน", re: /กินข้าว(?:ยัง|ด้วย|เยอะ)|ดื่มน้ำ|กินน้ำ|พักผ่อน|นอนเยอะ|ดูแลตัวเอง/, max: 1 },
];

/**
 * Warns her about phrases and habits she keeps reusing today, as counts.
 * @param {string[]} bubbles her bubbles today (or recently), oldest first
 * @returns {string}
 */
export function repetitionNote(bubbles) {
    const list = (bubbles ?? []).map((b) => String(b ?? "").trim()).filter((b) => b && b !== "[ยกเลิกข้อความ]");
    if (list.length < 3) return "";

    const habits = PET_HABITS
        .map((h) => ({ ...h, n: list.filter((b) => h.re.test(b)).length }))
        .filter((h) => h.n > h.max)
        .map((h) => `${h.label} (${h.n} ครั้ง)`);

    const recent = list.slice(-15);
    const counts = new Map();
    for (const o of recent.map(openerOf).filter((o) => o.length >= 2 && !/^\d+$/.test(o))) counts.set(o, (counts.get(o) ?? 0) + 1);
    const openers = [ ...counts ].filter(([ , n ]) => n >= 3).map(([ o, n ]) => `"${o}" (${n} ครั้ง)`);

    return [
        habits.length ? `- วันนี้คุณทำแบบนี้ไปบ่อยแล้ว รอบนี้เลี่ยง ใช้คำอื่นหรือไม่ต้องพูด: ${habits.join(", ")}` : "",
        openers.length ? `- ขึ้นต้นข้อความด้วยคำเดิมบ่อยแล้ว: ${openers.join(", ")}` : "",
    ].filter(Boolean).join("\n");
}

/* ------------------------------------ the shape of this turn */

// What follows a question in chat: "กินยังอ่ะ", "นอนยาวเลยป่ะเนี่ย", "จริงหรอพี่"
const AFTER_QUESTION = "(?:\\s*(?:อ่ะ|อะ|อ่า|เนี่ย|เนาะ|นะ|น้า|ล่ะ|หละ|พี่|น้อง|แก|เธอ|คะ|ครับ|จ๊ะ|จ้ะ|งะ|ฮะ|อ้ะ|อ่ะพี่)){0,3}";
// Thai questions usually end in a particle, not "?"
const QUESTION_END = new RegExp(
    // A bare "ยัง" is an answer; "กินข้าวยัง" is a question
    "(?:\\?|หรอ|เหรอ|ป่ะ|ปะ|ป้ะ|มั้ย|ไหม|เปล่า|ป่าว|รึยัง|หรือยัง|รึเปล่า|หรือเปล่า|(?<=\\S)ยัง|(?<=\\S)มะ|เป็นไง|ว่าไง|ไงบ้าง)" + AFTER_QUESTION + "\\s*[?!~.]*$" +
    // "ไปไหนมา", "ทำไรอยู่", "เรื่องไรอ่ะ": the question word, then a particle or two
    // "ไม่ไปไหน", "ไม่มีใคร", "ไม่รู้ทำไม" are statements
    "|(?<!ไม่(?:ได้)?ไป|ไม่มี|ไม่รู้|ไม่รู้ว่า)(?:ไหน|(?<!เป็น)ไร|ยังไง|ใคร|เมื่อไหร่|ทำไม|กี่โมง|อะไร)(?:มา|อยู่|อ่ะ|อะ|ล่ะ|นะ|กัน|ดี|บ้าง|เนี่ย|เลย|หรอ|เหรอ|พี่)*\\s*[?!~.]*$",
);
export const isQuestion = (t) => QUESTION_END.test(String(t ?? "").trim());

// Not "สบาย" (ไม่สบาย, สบายดี) and not "ไปนอนได้แล้ว" said out of care
export const GOODBYE = /ฝันดี|ไปนอน(?:ละ|ก่อน|แล้วนะ)|นอนละ|นอนก่อนนะ|(?<!ส)บายย*|ไว้คุยกัน|ไปก่อนนะ|ไปละ|เจอกันพรุ่งนี้|good ?night|\bgn\b/i;
// "เล่าให้ฟังหน่อย", "เล่ามา": a longer answer is wanted
const WANTS_STORY = /เล่า(?:ให้ฟัง|มา|หน่อย|ดิ|เลย)|ยังไงต่อ|แล้วไงต่อ|อธิบาย|รายละเอียด/;
const bubblesOf = (t) => String(t?.text ?? "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
// Lines the app adds ("[ระบบ: ...]") aren't something the user typed
const typedBy = (t) => String(t?.text ?? "").split("\n").filter((l) => l.trim() && !/^\[ระบบ/.test(l.trim()));

/**
 * How this turn should go, from the shape of the chat so far. Each rule fixes something that made her
 * read like a bot in real chats: the same question again, three long bubbles for "โอเค",
 * a question at the end of every reply, and saying goodbye over and over.
 * @param {{ role: string, text: string }[]} turns short-term memory, oldest first, the current user turn last
 * @returns {{ note: string, maxBubbles: number, maxChars: number }}
 */
export function rhythmFor(turns) {
    const list = Array.isArray(turns) ? turns : [];
    const mine = list.filter((t) => t?.role === "assistant").slice(-6);
    const users = list.filter((t) => t?.role === "user");
    const now = typedBy(users.at(-1));
    const text = now.join(" ");
    const chars = now.reduce((n, l) => n + Array.from(l).length, 0);
    const asks = now.some(isQuestion);
    const wantsStory = WANTS_STORY.test(text);
    const isSerious = SERIOUS.test(text);
    const lines = [];

    // Her length follows yours: a one-word message doesn't get a speech.
    // People in chat send one short thought per bubble, and about as much as the other person wrote.
    let maxBubbles = !now.length ? 2 : chars <= 12 ? (asks ? 2 : 1) : chars <= 40 ? 2 : 3;
    let maxChars = !now.length ? 90 : Math.min(160, Math.max(30, Math.round(chars * 2.2)));
    if (wantsStory) {
        maxBubbles = 4;
        maxChars = 240;
    }
    // Hurting: fewer, calmer words
    if (isSerious) maxBubbles = Math.min(maxBubbles, 2);
    if (now.length && chars <= 12 && !asks) lines.push("- ผู้ใช้พิมพ์สั้นมาก ตอบสั้นตาม 1 bubble หรือแค่กดรีแอคก็พอ");
    if (now.length) lines.push(`- รอบนี้ไม่เกิน ${maxBubbles} bubble รวมราว ${maxChars} ตัวอักษร 1 bubble = 1 ความคิดสั้น ๆ หยิบเรื่องเดียวที่อยากตอบที่สุด`);

    const asked = [ ...new Set(mine.flatMap(bubblesOf).filter(isQuestion)) ].slice(-6);
    if (asked.length) lines.push(`- คำถามที่คุณถามไปแล้ว (ห้ามถามซ้ำหรือถามความหมายเดียวกัน ถ้าผู้ใช้ตอบแล้วให้ต่อจากคำตอบนั้น): ${asked.map((q) => `"${q}"`).join(" · ")}`);

    // One question in a reply at most, and not after every reply
    const endsAsking = mine.slice(-2).filter((t) => isQuestion(bubblesOf(t).at(-1))).length;
    if (endsAsking >= 1) lines.push("- รอบที่แล้วคุณถามไปแล้ว รอบนี้ไม่ต้องถามกลับ ตอบ เล่าเรื่องตัวเอง หรือแสดงความเห็นแทน");

    // Once you've both said goodnight, one short line (or nothing) ends it. Only the exchange just
    // before this message counts: last night's goodnight shouldn't cut this morning short.
    const last = list.at(-2);
    const before = list.at(-3);
    const saidBye = last?.role === "assistant" && [ last, before?.role === "user" ? before : null ]
        .some((t) => t && GOODBYE.test(String(t.text ?? "")));
    if (saidBye && now.length && chars <= 15) {
        lines.push("- บอกลากันไปแล้ว ถ้าจะตอบ ตอบสั้นมาก 1 bubble หรือกดรีแอค หรืออ่านแล้วไม่ตอบ ห้ามบอกลาซ้ำหรือเปิดเรื่องใหม่");
        maxBubbles = 1;
    }
    return { note: lines.join("\n"), maxBubbles, maxChars };
}

/**
 * Keeps a reply within the turn's number of bubbles. Extra bubbles are dropped, not glued onto the last
 * one: a run-on bubble reads worse than a reply that stops early, and the prompt already asks for fewer.
 */
export function capBubbles(bubbles, max) {
    const list = Array.isArray(bubbles) ? bubbles : [];
    if (!(max > 0) || list.length <= max) return list;
    return list.slice(0, max);
}
