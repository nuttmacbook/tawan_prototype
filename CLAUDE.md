# Persona Agent — คู่มือสำหรับแก้ระบบ (โหมด editlogic)

ไฟล์นี้ถูกอ่านทุกครั้งที่ผู้ใช้สั่งแก้ระบบจากหน้าเว็บ (Claude Code ในเครื่อง มีแค่เครื่องมือ Read/Edit/Write/Glob/Grep รันคำสั่งไม่ได้)

## กติกา
- แก้เฉพาะโค้ดระบบ: `server/` (รวม `server/templates/` แม่แบบตัวละครใหม่), `src/`, `scripts/`, `index.html`, `vite.config.js`, `CLAUDE.md`
- ห้ามแตะ `data/` (ตัวละครแต่ละตัวอยู่ใน `data/personas/<id>/` ผู้ใช้แก้เองในแถบสอน) และ `node_modules/`
- ห้ามเพิ่ม dependency ใหม่ (รัน npm install ไม่ได้) ใช้ของที่มีหรือ Node built-in เท่านั้น
- สไตล์โค้ด: vanilla JS + ES modules, เยื้อง 4 ช่อง, double quotes, มี semicolon, trailing comma,
  UI เป็น template string ขึ้นต้นด้วย `/*html*/`, handler ประกาศบน `window`, เลือก DOM ด้วย `data-*`,
  Tailwind v4 ธีมมืด slate/sky, คอมเมนต์ภาษาอังกฤษสั้น ๆ อธิบาย "ทำไม", ข้อความใน UI เป็นภาษาไทย
  ยกเว้นหน้าล็อกอิน/สมัคร (`authScreen()`) และข้อความผิดพลาดของ `/api/auth/*` กับ `register()` ที่เป็นภาษาอังกฤษ
- ป้องกันค่า undefined ด้วย optional chaining เสมอ ห้าม throw ตอน render
- เขียนไฟล์ข้อมูลผ่าน `server/fsutil.js` เท่านั้น (`updateText()` หรือ `withFileLock()` + `writeAtomic()`) ห้ามอ่านแล้ว `writeFile` ตรง ๆ เพราะหลายงานแก้ไฟล์เดียวกันพร้อมกันได้ (ข้อความหาย, ไฟล์ครึ่ง ๆ ตอนไฟดับ)
- งานที่ใช้เวลานานทำงานแบบ "ปักตัวละคร + ผู้ใช้" (`pinProfile(fn, bot, user)` ใน `server/profiles.js`) path ไฟล์มาจาก `currentId()` / `currentUser()` ไม่ใช่ตัวที่เปิดอยู่ตอนนั้น · ทุกคำขอ API ถูกปักกับผู้ใช้ที่ล็อกอินอยู่ใน `handleApi()` ของ `server/index.js`
- หลายผู้ใช้: ไฟล์ของตัวละครเอง (`BOT_MD`: persona, style, teachings, today, diary, people, opinions + life.json) อยู่ใน `data/personas/<id>/` ส่วนความสัมพันธ์กับแต่ละคน (memory, state, threads, journal, dates, relation, history/, uploads/, pending.json, usage/coach.json) อยู่ใน `data/personas/<id>/chats/<userId>/` ใช้ `fileOf()` / `dataFileOf()` / `activeDir()` เสมอ ห้ามต่อ path เอง · map ที่เก็บของต่อแชทให้ใช้ `currentKey()` ไม่ใช่ `currentId()`
- สิทธิ์: สอน แก้ไฟล์ จุดสำรอง โค้ช เฉพาะเจ้าของตัวละคร (`OWNER_ONLY`, `isOwnerNow()`) · editlogic รีสตาร์ท ค่าตั้งค่าแอป สมอง สำรองนอก เฉพาะผู้ดูแลระบบ (`ADMIN_ONLY`, `requireAdmin()`) · route ใหม่ที่แก้ตัวละครต้องใส่ใน `OWNER_ONLY` ด้วย
- ค่าที่มาจากข้อมูล (ชื่อตัวละคร, id) ห้ามใส่ใน `onclick="fn('...')"` ให้ใส่ `data-*` แล้วอ่าน `this.dataset` แทน (`esc()` กันใน attribute ไม่ได้ เบราว์เซอร์ถอด `&#39;` กลับก่อนรัน JS)
- ห้ามลบการตรวจ `isKnownHost()` / `isOwnPage()` ใน `server/gate.js` มันกันเว็บอื่นสั่งแก้โค้ดผ่านเบราว์เซอร์ของผู้ใช้
- แก้ให้น้อยที่สุดเท่าที่ทำให้คำขอสำเร็จ แล้วสรุปเป็นภาษาไทยสั้น ๆ ว่าแก้ไฟล์ไหน อย่างไร
- ระบบสำรองไฟล์ให้อัตโนมัติก่อนทุกคำสั่ง และย้อนกลับได้จากหน้าเว็บ

## แผนที่ "เงื่อนไข" ของระบบ — อยากแก้เรื่องไหน ดูที่ไหน

| เรื่อง | ไฟล์ | จุดที่ต้องดู |
|---|---|---|
| ตอบช้า/เร็ว, อ่านแล้ว, ความเร็วพิมพ์ | `server/pacing.js` (test: `test/realism.test.js`) | `PACING` และ `planReply()` · กลางบทสนทนา (`warmWindowMs`) แทบไม่หายไปทำอย่างอื่น และถ้าหายจะบอกก่อน (`takeLeaving()`) · ชั่วโมงละไม่เกินหนึ่งกิจกรรม (`busyEveryMs`) |
| เวลานอน/ตื่นที่ขยับทุกวัน, ง่วงหลังเลยเวลานอน, บอกฝันดีแล้วหลับจนเช้า | `server/pacing.js` + `server/brain.js` | `sleepTimes()` (`bedJitterHours`, `wakeJitterHours`), `hoursPastBed()`, `nextWake()`, `nightOf()`, `stayUpHours` · `nightNote()`, `goesToSleep()`, `me.sleptAt` (ส่งผ่าน `presence()`) |
| กิจกรรมที่ทำให้ยังไม่อ่าน / อ่านแล้วตอบทีหลัง | `data/personas/<id>/persona.md` หัวข้อ "กิจกรรมระหว่างวัน" (ผู้ใช้แก้เอง) · ตัวอ่านอยู่ที่ `server/pacing.js` | `parseActivities()`, ค่าสำรอง `ACTIVITIES` |
| เลือกความจำ/สิ่งที่สอนที่ส่งให้สมอง, งบตัวอักษร | `server/recall.js` | `selectMemory()` (ใหม่สุดตามวันที่ก่อน), `selectTeachings()`, `CORE_TOPICS` (จับหัวข้อแบบกว้าง เช่น "ข้อมูลพี่") |
| ตัววัดขนาด prompt, token ที่ใช้ | `server/brain.js` (`contextFor()`, `promptStats()`) + `src/components/chat.js` (`promptMeter()`) | |
| จัดระเบียบความจำอัตโนมัติ, ยกเลิกส่ง/แก้ไขข้อความ | `server/index.js` | `maybeTidyMemory()`, routes `/api/unsend`, `/api/edit` |
| บัญชีผู้ใช้, สมัคร/ล็อกอิน, รหัสเชิญ, คุกกี้ที่เซ็นแล้ว, เปลี่ยนรหัสผ่าน, เพื่อน | `server/users.js` (test: `test/accounts.test.js`) + `server/index.js` | `register()` (บัญชีแรกเป็น admin), `login()`, `changePassword()` (ต้องใส่รหัสเดิม เครื่องอื่นออกจากระบบด้วย `tokenVersion`), `sessionCookie()` / `userOf()`, `inviteCode()`, `requestFriend()`, `answerFriend()` · `handleAuth()`, `handleApi()` และ route `/api/account/password` (ใส่รหัสเดิมผิดนับรวมกับการล็อกอินผิด `recordFailure()`) ใน index.js · หน้าเว็บ `authScreen()`, `passwordForm()` ใน `src/components/people.js` (หน้า 401 ของเครื่องที่ถูกออกจากระบบกลับไปหน้าล็อกอินใน `call()` ของ `src/api.js`) |
| ตัวละครสาธารณะ/ส่วนตัว, เพิ่มแชทกับตัวละครของคนอื่น, ค้นหาคนและตัวละคร | `server/profiles.js` + `server/index.js` | `botMeta()` / `setBotMeta()` (`owner.json`), `ensureChat()`, `chatUsers()` · routes `/api/explore`, `/api/chats/*`, `/api/profiles/visibility` · หน้าเว็บ `chatListMenu()`, `peopleBody()` |
| ย้ายข้อมูลเดิมเข้าบัญชีแรก | `server/profiles.js` | `adoptLegacy()`, `splitRelation()` (ย้ายหัวข้อ "ความสัมพันธ์กับผู้ใช้" จาก persona.md ไป relation.md ของแชทนั้น) |
| ตัวละครรู้จักคนอื่นที่คุยกับเธอ ("รู้จัก B มั้ย") | `server/circle.js` + `server/brain.js` | `othersNote()`, `factsOf()`, `thisUserNote()` · `<relationship>`, `<other_people_you_chat_with>` ใน `nowPrompt` (ยังไม่มีการตั้งค่าความเป็นส่วนตัว) |
| แชทระหว่างคนกับคน | `server/dm.js` + `server/index.js` + `src/main.js` | `sendDm()`, `readDm()`, routes `/api/dm*`, feed ของผู้ใช้ `/api/stream/user` (`live.publishToUser()`) · หน้าเว็บ `openDm()`, `applyUserEvent()` |
| ส่งออก/นำเข้าตัวละคร, สำรองไปโฟลเดอร์นอก | `server/portable.js` | `exportProfile()` (เฉพาะเจ้าของ และมีแค่แชทของตัวเอง), `exportHistory()` (ทุกคนโหลดประวัติแชทของตัวเองได้), `importProfile()` (ห้ามเขียนชื่อไฟล์ที่ไม่ผ่านการตรวจ), `backupAll()` (ไฟล์ละแชท) · ไฟล์ .json ของตัวละคร (life/coach/usage) อยู่ใน `DATA_FILES` ของ `server/profiles.js` เพิ่มไฟล์ใหม่ที่นั่นเพื่อให้ไปกับจุดสำรองและไฟล์ส่งออกด้วย |
| แจ้งเตือน Web Push | `server/push.js` + `public/sw.js` + `src/main.js` (`renderNotify()`) | ส่งเฉพาะเครื่องของผู้ใช้คนนั้น (`subscribe(sub, label, user)`, `notifyAll({ user })`) เมื่อ `away.isBeingViewed(user)` เป็น false (หน้าซ่อนอยู่ หรือไม่ได้ beat เกิน `VIEW_STALE_MS`) |
| อัปเดตสด: ข้อความที่เธอส่งตอนหน้าเว็บซ่อน/จอล็อก หรือทักมาเอง ขึ้นในหน้าที่เปิดอยู่ทันที | `server/live.js` (test: `test/live.test.js`) + `src/main.js` | `publish()`, `eventsSince()`, `stream()` · routes `/api/stream` (SSE), `/api/events` · หน้าเว็บ `applyLive()`, `catchUp()`, `tracked()` (ข้อความที่ตอบคำขอของหน้าเองไม่โชว์ซ้ำ) · `announce()` ใน `server/index.js` ต้องเรียกทุกที่ที่เธอพูด |
| แชทวันก่อน ๆ | `server/store.js` (`previousDay()`) + `src/main.js` (`loadOlder()`) | |
| หลายตัวละคร, สลับ/สร้าง/ลบ, จุดสำรองความจำ | `server/profiles.js` | `createProfile()`, `snapshot()`, `restoreSnapshot()` |
| ฟอร์มสร้างตัวละครใหม่ (กรอกข้อมูล → สร้างไฟล์ → เปิดแชทใหม่) | `server/builder.js` (test: `test/builder.test.js`) + `src/components/builder.js` + `src/main.js` | `cleanSpec()` (อายุขั้นต่ำ `MIN_AGE`), `renderPersona()` (บรรทัดที่ระบบอ่านต้องคงรูปแบบ), `FILL_SYSTEM`, `cleanExtra()` · routes `/api/profiles/build`, `/api/profiles/preview` · หน้าเว็บ `openBuilder()`, `buildCharacter()`, `BUILDER_EXAMPLE` |
| ตัวละครทักมาเอง (ไม่ขึ้นกับว่าเปิดแอปอยู่ไหม), ทักซ้ำเมื่อผู้ใช้หายไปหลายวัน, ตอบข้อความที่ค้างตอนปิดแชท, แท็บ/เครื่องที่ใช้งานอยู่ | `server/away.js` (test: `test/away.test.js`) + `src/main.js` | ค่าคงที่ด้านบน, `pingDue()` (`FOLLOW_UP_HOURS`, `followUps`), `answerWhileClosed()`, `startAwayScheduler()` · ข้อความที่บอกเธอ `awayPingNote()` ใน `server/brain.js` (ห้ามบอกเธอว่าผู้ใช้เปิด/ปิดแอป) · หน้าเว็บที่เปิดค้างโดยไม่มีใครแตะเกิน `LOOKING_IDLE_MS` นับว่าไม่มีคนดู (`isLooking()`) |
| ทักก่อนได้กี่ข้อความที่ยังไม่ได้คำตอบ (รวมทุกแบบ) | `server/brain.js` + `server/mood.js` | `INITIATION_BUDGET`, `WORRY_BUDGET`, `mayInitiate()`, `sayFirst()` · `noteInitiation()` (บรรทัด "ทักไปแล้วยังไม่ได้คำตอบ" ใน state.md, ล้างเมื่อผู้ใช้ตอบใน `markUserMessage()`) |
| ทักตอนเปิดแอป | `server/brain.js` | `greet()` ทักเฉพาะแชทใหม่ที่ยังไม่เคยคุย (`FIRST_MESSAGE`) คนจริงไม่รู้ว่าอีกฝ่ายเปิดแอป |
| ข้อความที่ส่งแล้วแต่เธอยังไม่ตอบ (กันหายตอนรีเฟรช) | `server/store.js` + `server/index.js` | `addPending()`, `replyToPending()`, route `/api/send` |
| รูป, สติกเกอร์, ตอบกลับ, รีแอคชัน (ฝั่งสมอง) | `server/brain.js` | `<chat_features>` ใน `stablePrompt`, `turn()`, `addReaction()` |
| เก็บรีแอคชันในประวัติแชท (บรรทัด "รีแอค … โดย … ที่ข้อความ …" ใน log ของวันนั้น) | `server/store.js` | `logReaction()`, `parseEntries()` (คืน `reactions` ต่อ bubble) |
| รูป, สติกเกอร์, ตอบกลับ, รีแอคชัน (ฝั่งหน้าเว็บ) | `src/components/chat.js` | `bubble()`, `parseMessage()`, `STICKERS`, `REACTIONS` |
| ค้นหา, ดูรูปเต็ม, "เปิดอยู่ที่อื่น" | `src/components/overlays.js` | |
| เข้าจากเครื่องอื่น (LAN, Cloudflare Tunnel), กันเดารหัสผ่าน | `server/index.js` + `server/gate.js` | ทุก API ต้องล็อกอิน (`handleApi()`), `isBlocked()` / `recordFailure()`, `isLocal()`, `LOCAL_ONLY` — ห้ามทำให้คำขอผ่าน tunnel ถูกนับเป็น local |
| กันเว็บอื่นยิงคำขอมาที่แอป (CSRF, DNS rebinding) | `server/gate.js` | `makeHostCheck()` (ชื่อ host ที่ยอมรับ, `ALLOWED_HOSTS`), `isOwnPage()` (POST ต้องเป็น JSON จากหน้าเดียวกัน) |
| ล็อกไฟล์, เขียนไฟล์แบบไม่พังกลางทาง | `server/fsutil.js` | `withFileLock()`, `writeAtomic()`, `updateText()` |
| ตอบข้อความเดียวกันซ้ำ / ตอบไม่สำเร็จแล้วลองใหม่ | `server/index.js` | `replyToPending()` (`inFlight` เก็บคำตอบที่กำลังเขียน) |
| รีสตาร์ทเองเมื่อล้ม, ย้อนโค้ดเมื่อ /api/health ไม่ตอบ | `scripts/run.js` | `start()`, `watchHealth()`, `MAX_CRASHES` |
| โลโก้แอป, manifest หน้าจอโฮม | `server/appicon.js` | `currentIcon()` (หา `logo.*` ใน `data/` แล้วโฟลเดอร์หลัก), `PUBLIC_PATHS` (เปิดได้โดยไม่ต้องมีรหัส ห้ามใส่อะไรที่เป็นข้อมูลส่วนตัว) |
| ค่าเริ่มต้นโหมด full role | `src/main.js` | `isFullRole: readPref("fullRole", true)` |
| เปิด/ปิด cloudflared | `scripts/run.js` | `startTunnel()` |
| เมื่อไหร่ "อ่านแล้วไม่ตอบ" ได้ | `server/brain.js` | `stablePrompt` หัวข้อ how_to_be_human |
| คำบอกตัวละครว่าตอบช้าเพราะอะไร | `server/brain.js` | `replyNoteFor()` (ไม่บอกนาที ไม่ให้ขอโทษ ช้าไม่ถึง `LATE_MINUTES` ไม่พูดอะไร) |
| ภาษาแชท: ไหม→มั้ย, ตัดค่ะ/ครับ, พิมพ์ผิด (ปุ่มข้าง ๆ บนแป้นไทย ส่วนใหญ่ไม่แก้) | `server/humanize.js` | `humanize()`, `makeTypo()` (`KEY_ROWS`, `ON_PURPOSE`, `LEAVE_TYPO`) (ค่าเปิด/ปิดอยู่ใน `data/style.md` ผู้ใช้แก้เอง) |
| ช่วงเวลาจริงจัง (ไม่พิมพ์ผิด ไม่หายไปทำอย่างอื่น) | `server/humanize.js` | `SERIOUS` (ใช้ร่วมกับ `server/pacing.js`, `server/brain.js`) |
| เลียนจังหวะผู้ใช้ / เตือนพูดซ้ำ | `server/humanize.js` | `userStyleNote()`, `repetitionNote()` (นับนิสัยใน `PET_HABITS` จากแชทวันนี้ ห้ามยกประโยคเก่าของเธอกลับไปให้ดู) |
| เวลาตื่น/นอน/ความเร็วพิมพ์ของตัวละคร | `data/persona.md` (ผู้ใช้แก้เอง) | หัวข้อ "จังหวะการตอบ" |
| อารมณ์กลับสู่ปกติเร็วแค่ไหน (เจ็บ/หึง/ห่วงหายช้า `SLOW_MOODS`), เหงาเมื่อหายไปนาน, ความสนิทเพิ่มต่อข้อความ (ถึง `CLOSENESS_FROM_MESSAGES`) | `server/mood.js` | ค่าคงที่ด้านบน และ `passTime()` |
| ขั้นความสนิทและการพูดในแต่ละขั้น | `server/mood.js` | `STAGES` |
| คำสั่งที่ส่งให้ตัวละคร (วิธีคุยแบบคน, กฎจดความจำ, care) | `server/brain.js` | `stablePrompt`, `nowPrompt`, `JSON_REPLY_GUIDE` |
| เครื่องมือที่ตัวละครใช้ (จำ/สอน/อารมณ์/เรื่องค้าง/ไดอารี่/สถานะความสัมพันธ์) | `server/brain.js` | `TOOLS`, `HANDLERS` |
| สิ่งที่เธอพูดถึงตัวเอง (ไดอารี่ ความเห็น คนรอบตัว สถานะ อารมณ์) บันทึกเมื่อข้อความแสดงจริง ถ้าถูกพิมพ์แทรกจนไม่ได้ส่งก็ไม่บันทึก | `server/brain.js` | `HELD`, `holdEffects()`, `commitHeld()`, `dropHeld()` (เรียกจาก `cutLastReply()`) |
| สถานะความสัมพันธ์ ("- สถานะตอนนี้:" ใน relation.md ของแชทนั้น) | `server/life.js` + `server/brain.js` | `setRelationStatus()` · tool `update_relationship` |
| จำนวน bubble สูงสุด | `server/brain.js` | `MAX_BUBBLES` |
| เรื่องค้าง (ซ้ำความหมายเดียวกันจดครั้งเดียว, เก่าแล้วไม่ถาม) / ไดอารี่ (ชีวิตเธอเอง วันละไม่กี่เรื่อง) / คนรอบตัว (people.md) | `server/life.js` (test: `test/realism.test.js`) | `loadThreads()` (`isLive()`, `STALE_DAYS`), `addThread()` (`SAME_THREAD`), `diaryProblem()` (`ABOUT_USER`, `MAX_DIARY_PER_DAY`), `loadDiary()` (`DIARY_BUDGET`), `notePerson()`, `peopleFor()` |
| ห่วงผู้ใช้ (พูดถึงการทำร้ายตัวเอง), ปลอบแบบเพื่อนไม่ใช่นักบำบัด | `server/brain.js` + `server/life.js` + `server/away.js` | `<care>` ใน `stablePrompt`, `CRISIS`, `noteWorry()` (เรื่องค้าง `[ห่วง]` ขึ้นก่อน), `openWorry()` · away `WORRY_FIRST_HOURS`, `WORRY_FOLLOW_UP_HOURS` |
| วันนี้ของเธอ: ค้นเน็ตตอนเช้า (อากาศ ซีรี่ ข่าว แผนของวัน เรื่องยาว), เมือง | `server/world.js` (test: `test/world.test.js`) | `maybeRefresh()` (เรียกจาก `away.js` ทุกนาที), `RESEARCH_SYSTEM`, `cleanFound()`, `renderToday()`, `fitToday()` (ส่วนที่ส่งให้สมอง: แผนวันและเรื่องยาวก่อน) · route `/api/today/refresh` |
| ลิงก์ที่เธอส่งได้ (ตัดลิงก์ที่แต่งเอง), เปิดลิงก์ที่ผู้ใช้ส่ง | `server/world.js` + `server/brain.js` | `checkShared()`, `checkReply()`, `turn()` (`web.fetch`, `turnOpenedLinks` กันหน้าเว็บสั่งสอนนิสัย) · ฝั่งหน้าเว็บ `withLinks()` ใน `src/components/chat.js` |
| จังหวะของแต่ละรอบ: ไม่ถามซ้ำ, ตอบสั้นตามผู้ใช้, ไม่ปิดด้วยคำถามทุกรอบ, ไม่ลาซ้ำ, 555 ไม่ทุกข้อความ | `server/humanize.js` + `server/brain.js` | `rhythmFor()` (`maxBubbles`, `maxChars`), `isQuestion()`, `capBubbles()`, `fitLength()`, `oneQuestion()`, `tameLaughs()` · `<this_turn>` ใน `nowPrompt` |
| โค้ชตรวจแชทรายวัน (ข้อเสนอรอผู้ใช้กดรับ) | `server/coach.js` + การ์ดใน `src/components/teach.js` | `COACH_SYSTEM`, `maybeReview()` (เรียกจาก `away.js`), `decide()` · routes `/api/coach*` · ห้ามให้ข้อเสนอเปลี่ยนอะไรเองโดยไม่ผ่านการกดรับ |
| วันสำคัญ (dates.md), วันครบรอบที่คุยกัน | `server/life.js` | `noteDate()`, `upcomingDays()`, `firstChatDay()` · tool `remember_date` · `<special_days>` |
| วันไม่ปกติ (ยุ่ง/ไม่อยู่/ไม่สบาย/อารมณ์ไม่ดี), เป้าหมายระยะยาว, วันหยุด | `server/world.js` + `server/pacing.js` + `server/away.js` | `pickDayType()` (`ODD_DAY_CHANCE`), `DAY_KINDS`, `dayKind()`, `todayActivities()` |
| ทำอะไรด้วยกัน (ซีรี่ เพลง เกม) | `server/brain.js` | `<together>` ใน `stablePrompt` |
| ทักตามหลังข้อความของเธอ: นึกได้ทีหลัง หรือผู้ใช้เงียบกลางบทสนทนา (ไม่ขึ้นกับว่าเปิดแอปอยู่ไหม) | `server/brain.js` + `src/engine.js` + `server/away.js` | `FOLLOW_UPS`, `planFollowUp()`, `afterthought()`, `isAfterthoughtDue()` · engine `armAfterthought()` · route `/api/afterthought` · ค่า `idleMinutes` ใน `server/config.js` |
| หยิบเรื่องเก่ามาพูดเอง | `server/recall.js` + `server/brain.js` | `pickCallback()`, `callbackNote()`, `CALLBACK_CHANCE` |
| ความเห็นของเธอ (opinions.md) | `server/life.js` | `noteOpinion()`, `opinionsFor()` · tool `note_opinion` |
| ขอความเห็นผู้ใช้เรื่องในชีวิตเธอ | `server/world.js` | `stories[].askFriend`, `adviceGiven()` (memory หัวข้อ "คำแนะนำจากผู้ใช้") |
| รู้ตารางชีวิตผู้ใช้ | `server/usage.js` | `routineNote()` · `<user_routine>` |
| อ่านแล้วลืมตอบ | `server/pacing.js` + `server/brain.js` | `FORGOT`, `PACING.forgetChance` · `replyNoteFor()` |
| ห่วงการใช้งาน (คุยดึก คุยเยอะ) | `server/usage.js` + `server/brain.js` | `recordUse()`, `careNote()`, `CARE_EVERY_MS` · เก็บแค่จำนวน ห้ามเก็บเนื้อหา |
| จำเลือนเรื่องเล็กที่เก่า, หัวข้อที่จัดระเบียบแล้วห้ามหาย | `server/recall.js` + `server/brain.js` | `selectMemory({ fadeDays })`, `KEEP_TOPICS` · `tidyProblem()` |
| อ่าน/เขียนไฟล์ .md | `server/store.js` | |
| เรียก Claude ในเครื่อง / API | `server/llm.js` | |
| API ของหน้าเว็บ | `server/index.js` | `routes` |
| จังหวะฝั่งหน้าเว็บ: รวมข้อความที่พิมพ์ต่อกัน, รอผู้ใช้พิมพ์เสร็จ, อ่านแล้ว/ส่งแล้ว, "กำลังพิมพ์" เฉพาะตอนพิมพ์จริงตามความยาว, พิมพ์แล้วลบ, ยกเลิกข้อความตัวเอง, คิดใหม่เมื่อผู้ใช้ส่งเพิ่มก่อนเธอตอบ, ออฟไลน์ตอนวางมือถือ | `src/engine.js` (test: `test/engine.test.js`) · หน้าเว็บส่ง `ui` ให้จาก `src/main.js` | `schedule()`, `reply()`, `speak()` (`MAX_TYPING_MS`), `glance()`, `hasMoreBeforeFirst` · engine ห้ามแตะ DOM เอง ให้เรียกผ่าน `ui` |
| ค่าตั้งค่าแอปที่แก้ในหน้าเว็บได้ (เดิมอยู่ใน .env) | `server/config.js` + การ์ดใน `src/components/teach.js` | `FIELDS` (เพิ่มค่าใหม่ที่นี่ที่เดียว ฟอร์มสร้างเอง), `getConfig()` |
| ความจำระยะสั้นแยกต่อตัวละคร, ตัวที่ไม่ได้เปิดตอบเอง | `server/brain.js` + `server/away.js` | `session()` / `me.*`, `everyCharacter()` |
| กันจดความจำซ้ำ | `server/store.js` + `server/textmatch.js` | `remember()`, `findSameFact()`, `SAME_FACT` |
| เปิด claude รอไว้ล่วงหน้า, system prompt คงที่ | `server/llm.js` + `server/brain.js` | `prepareSpare()`, `askClaudeCode({ keepWarm })`, `claudeCodeTurn()` (ส่วนที่เปลี่ยนทุกรอบอยู่ใน `<context>` ของข้อความ ไม่ใช่ system prompt) |
| ข้อความแบบไหนทำให้เธอหยุดพิมพ์ / ทำให้คิดคำตอบใหม่ | `src/interrupt.js` | `shouldInterrupt()`, `isFiller()` |
| หยุดพิมพ์กลางคัน: ตัดคำตอบให้เหลือเฉพาะที่โผล่, ร่างที่ยังไม่ได้ส่ง | `src/engine.js` (`speak()`, `cutReply()`) + `server/brain.js` | `cutLastReply()`, `takeDraftNote()`, route `/api/cut` |
| หน้าตาแชท / สถานะ | `src/components/chat.js` | |
| หน้าตาแถบสอน | `src/components/teach.js` | |
| หน้าตาโหมด editlogic | `src/components/logic.js` | |
| หัวหน้าเว็บ, แถบ, โหมด full role, ป้าย "AI" เหนือชื่อตัวละคร (เฉพาะโหมดแก้ไข ซ่อนใน full role ด้วย `data-debug`) | `src/components/header.js` | |

## หลังแก้
- แก้ไฟล์ใน `server/` หรือ `scripts/` ต้องรีสตาร์ทเซิร์ฟเวอร์ (หน้าเว็บมีปุ่มให้) ถ้าเปิดไม่ขึ้น หรือเปิดได้แต่ `/api/health` ไม่ตอบใน 30 วินาที ระบบจะย้อนกลับเอง
- ส่วนที่ไม่ต้องใช้สมองมี test ใน `test/` (ผู้ใช้รัน `npm test` เอง) ถ้าแก้ไฟล์ที่มี test ให้แก้ test ให้ตรงด้วย
- แก้ไฟล์ใน `src/` แค่โหลดหน้าเว็บใหม่
