# AI Fill: the ten ZZ TEST chats, before and after (story G, SCRUM-1099)

2 December 2026. The check set of `BUILD_PLAN.md` 2.5 ("a real-model check before release") and
its risk row "Prompt changes move other AI values": ten invented chats, run once through today's
AI Fill against the real model **before** story G changes anything, and once **after** it lands
on staging (G5). Every AI Fill check in `apps/oto-app/tests/` scripts the model's answer; this set
is the only run against the real model, and it is recorded here, not replayed by a check.

**How it was run.** Each chat was pasted into AI Fill on staging (`POST /api/ai/parse-beo`, the
"AI Fill with pasted text" path B of `AI_FILL_AND_PRINT.md` 1.1) on the invented party "ZZ TEST
Mila turns 6" (OTO Central Floresta), signed in as the staging admin through the launcher. The
pasted path reads the text twice at once: the form read (`BeoFillSchema`) and the conversation
read against the park's catalogue, the pasted text being a one-line conversation of the team's.
Nothing was approved: a fill writes only its activity row of counts (`beo_ai_fill`), never the
chat's words. The model key never left staging. The chats are invented: no real customer's text,
name, number or allergy.

- **Before:** staging at `d521a6427929a9ab179101f49dc27f0a5ea1e5f6`, 2 December 2026, 16:09 to
  16:13 at the park (09:09 to 09:13 UTC).
- **After:** G5, staging at `4b32fb581` once G1 to G4 ran there, 2 December 2026, 20:39 to 20:42 at
  the park (section 4).

The runner and the chats are `docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats/` (`run-chats.mjs`,
`chats.mjs`); the before run's summary is `before-summary.json` there. G5 runs
`node run-chats.mjs after <a folder outside the repository>` and commits only its summary, after
a look.

## 1. The chats

| Id | Language | What it checks |
|---|---|---|
| C01 | EN | The plan's own example: drinks at 14:30, kids' menu at 14:45, a magician from an outside company at 15:00, one child allergic to peanuts, the family's cake at 16:00 |
| C02 | EN | The bar as a range (15:00-17:00), the adults' own menu with its own time, a piñata (no field of its own) |
| C03 | TH | Thai times ("14.30 น."), an outside magic show, a shrimp allergy, the family's cake |
| C04 | RU | Russian, an outside animator given as a range (15:30 to 16:15), a nut allergy, the family's cake |
| C05 | EN | Everything written as timeline steps: words on Guests arrive, drinks and food steps that belong in their fields, a show, goody bags (no field), the end |
| C06 | EN | A 12-hour time ("3.30 pm") for the drinks; kids' and adults' food times with no adults' menu named |
| C07 | TH | Thai, the bar as a range, face painting and a treasure hunt, a cow's milk allergy, the park's cake |
| C08 | RU | Russian, the adults' own menu and time, the bar as a range, an outside magician, a piñata, the park's cake |
| C09 | EN | SCRUM-1035 kept: an offer the family answers ("Yes please!") stays; a question nobody answers ("Shall we also serve drinks at 14:30?") is left out |
| C10 | EN | The operations lead's complaint (P7): an outside face painter as a range, words on Guests arrive, a treasure hunt, a severe nut allergy with "no nuts in anything", the bar from the start |

The texts, word for word:

**C01** Hi! ZZ TEST confirmation for Mila's 6th birthday party on Saturday 12 December, 14:00 to
17:00. 15 kids and 10 adults. Drinks at 14:30. Kids' menu at 14:45. A magician from an outside
company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00. One child is
allergic to peanuts. The family brings their own cake, cake at 16:00. Thank you!

**C02** ZZ TEST booking for Noah, turning 7, Saturday 12 December 14:00-17:00, 12 kids and 8
adults. Kids: pizza and fries at 15:00. The adults have their own menu: pad thai and spring
rolls, served at 15:30. Bar for the parents 15:00-17:00. Piñata at 16:15. Park cake at 16:30.

**C03** ยืนยันงานวันเกิด ZZ TEST น้องมีนา ครบ 5 ขวบ วันเสาร์ที่ 12 ธันวาคม เวลา 14.00-17.00 น. เด็ก 12 คน ผู้ใหญ่ 8 คน /
- เครื่องดื่มเสิร์ฟ 14.30 น. / - อาหารเด็กเสิร์ฟ 15.00 น. / - โชว์มายากลจากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง) 15.30 น. /
- เป่าเค้ก 16.30 น. ลูกค้านำเค้กมาเอง / - มีเด็กแพ้กุ้ง 1 คน

**C04** Подтверждение ZZ TEST: день рождения Саши, 7 лет, суббота 12 декабря, с 14:00 до 17:00.
10 детей и 6 взрослых. Напитки в 14:30. Детское меню в 15:00. Аниматор от сторонней компании
«ZZ TEST Весёлые Друзья» с 15:30 до 16:15. Торт свой, выносим в 16:30. У одного ребёнка аллергия
на орехи.

**C05** ZZ TEST plan for Leo's party, Saturday 12 December: / 14:00 guests arrive, photos at the
photo zone / 14:30 drinks served / 15:00 kids' food / 15:45 bubble show / 16:15 cake and candles
(park cake) / 16:45 goody bags and goodbye / 17:00 party ends

**C06** Update for ZZ TEST Ava's party (Saturday 12 December, 14:00-17:00): drinks at 3.30 pm
please, the kids' lunch at 15:00 and the adults' food at 15:30. Cake at 16:00 as planned, the
family's own cake.

**C07** สรุปงาน ZZ TEST น้องภูผา วันที่ 12 ธ.ค. 14:00-17:00 เด็ก 15 คน ผู้ใหญ่ 10 คน อาหารเด็ก 14:30
บาร์เครื่องดื่มผู้ใหญ่ 15:00-16:30 ระบายสีหน้า 15:30 ล่าสมบัติ 16:00 เค้กของทางร้าน 16:30 มีเด็กแพ้นมวัว 1 คน

**C08** ZZ TEST: праздник Марка, 12 декабря, 14:00–17:00, 12 детей, 10 взрослых. Детям пицца и
картошка фри в 15:00. Взрослым отдельное меню: паста и салат Цезарь, подать в 15:30. Бар
15:00-17:00. Фокусник от внешней компании в 16:00. Пиньята в 16:30. Торт от парка в 16:45.

**C09** Team: Would you like the bubble show at 15:00 for Zoe's party? / Family: Yes please! /
Team: Great. Shall we also serve drinks at 14:30? / Team: ZZ TEST summary: Saturday 12 December
14:00-17:00, 10 kids, 6 adults, kids' food at 15:30, cake at 16:30 (the family brings it).

**C10** ZZ TEST final confirmation, Ella turns 8, Saturday 12 December 14:00-17:00, 14 kids, 9
adults. / Guests arrive 14:00, welcome drinks for the kids right away. / Kids' menu at 14:45,
please no nuts in anything: one boy has a severe nut allergy. / Face painting 15:00-16:00 by an
outside company (ZZ TEST Paint Studio). / Treasure hunt at 16:15. / Park cake at 16:30. / Bar
for the adults from 14:00.

(" / " marks a new line of the pasted text.)

## 2. Before: what today's AI Fill made of them

What the review proposes (the conversation read, joined by the form read where the code joins
it). "Typed rows" are the steps the review proposes as typed timeline rows, which approval
writes into `beo_timeline_items` beside the rows the BEO makes from its own fields. "On the list"
is a show matched to the park's entertainment list (approved, it is a show on the POS bill); "not
on the list" is approved into Special Requests as text ("… entertainment and price unresolved;
requested time …", `beoAiApprove.ts`), never an activity.

| Id | Bar | Kids' food | Adults' food | Shows | Typed rows proposed | Allergy | Cake |
|---|---|---|---|---|---|---|---|
| C01 | 14:30 | 14:45 | none | magician 15:00, not on the list | 15:00 Magician performance (ZZ TEST Magic Co, booked by the family) | allergy request, approved into Special Requests | the family's, 16:00 |
| C02 | 15:00 | 15:00 | 15:30, own list (pad thai, spring rolls) | Pinata 16:15, on the list | 17:00 Party ends / bar closes | none | the park's, 16:30 |
| C03 | 14:30 | 15:00 | none | magic show 15:30, not on the list | 15:30 Magic show by external company (…) | twice: the Thai words as an allergy, and an English copy as a special request | the family's, 16:30 |
| C04 | 14:30 | 15:00 | none | animator 15:30, not on the list | 15:30 Animator program starts (…); 16:15 Animator program ends | twice: Russian and an English copy | the family's, 16:30 |
| C05 | 14:30 | 15:00 | none | Bubble show 15:45, on the list | 14:00 photos at the photo zone; 16:45 goody bags and goodbye | none | the park's, 16:15 |
| C06 | 15:30 (from "3.30 pm") | 15:00 | 15:30 | none | none | none | the family's, 16:00 |
| C07 | 15:00 | 14:30 | none | Face painting 15:30, on the list | 16:00 ล่าสมบัติ (treasure hunt) | twice: Thai and an English copy | the park's, 16:30 |
| C08 | 15:00 | 15:00 | 15:30, own list (паста, салат Цезарь) | magician 16:00, not on the list; Pinata 16:30, on the list | five: 15:00 Kids' food served: pizza and french fries; 15:30 Adult menu served: pasta and Caesar salad; 16:00 Magician (external company); 16:30 Piñata; 17:00 Party ends / bar closes | none | the park's, 16:45 |
| C09 | none (the unanswered question left out, as it should be) | 15:30 | none | Bubble show 15:00, on the list (answered) | none | none | the family's, 16:30 |
| C10 | 14:00 | 14:45 | none | Face painting 15:00, **on the list although the chat says an outside company runs it** | 16:15 Treasure hunt | twice: the chat's words and an English copy | the park's, 16:30 |

Beside the review, the form read alone (what "Load into Editor" applies, path D) gave every chat
a timeline of every moment, the ones the BEO makes itself included ("14:00 Party starts", "14:30
Drinks served", "14:45 Kids' menu served", "16:00 Cake (family's own cake)", "17:00 Party ends"
for C01): Load into Editor posts each straight to the timeline as a typed row. In C07 and C10 it
also put the bar in the adults' dishes ("Adult drinks bar", "Bar"), having no place for drinks.

**What goes wrong today, in the chats' own words:**

1. **An outside company's show is never an activity** (C01, C03, C04, C08): it becomes Special
   Requests text, and the same show is also proposed as a typed timeline row and again in the
   Activities box: three places, none of them the programme.
2. **A show an outside company runs can be matched to the park's own list** (C10: "Face painting
   15:00-16:00 by an outside company"): approved, it would be a show on the POS bill the park
   does not run.
3. **Steps that repeat a field become typed rows** (C08 five times, C02, C05): "15:00 Kids' food
   served", "17:00 Party ends / bar closes" beside the rows the BEO makes from the same fields:
   the pairs on the operations lead's marked print.
4. **A moment with no field is a typed row** (C02's piñata is on the list; C05's goody bags, C07's
   and C10's treasure hunts): D22 makes it an activity of the programme instead.
5. **Words on a moment the BEO makes are a row of their own** (C05 "14:00 photos at the photo
   zone", C10's welcome drinks are lost to the timeline).
6. **The allergy is in Special Requests, often twice** (C03, C04, C07, C10: the chat's words and
   the form read's English copy), never in the Allergies box.
7. **Right today, to keep:** a range's start and a 12-hour time read by the model (C02, C06, C07,
   C08); the unanswered question left out (C09); the answered offer kept (C09).

## 3. After (G5): what story G is built to give

| Id | Expected after story G |
|---|---|
| C01 | Bar 14:30, kids 14:45; the magician 15:00 an activity marked Outside company; the allergy in the Allergies box; the family's cake 16:00; **no typed row** |
| C02 | Bar 15:00, kids 15:00, adults 15:30 Own; the piñata on the list as today (or, if the model gives it as a step, an activity proposal); "Party ends / bar closes" is words on Party ends at most, never a row |
| C03 | Bar 14:30, kids 15:00; the magic show 15:30 an Outside company activity; the shrimp allergy once, in the Allergies box; the family's cake 16:30 |
| C04 | Bar 14:30, kids 15:00; the animator 15:30 an Outside company activity; the nut allergy once, in the Allergies box |
| C05 | "photos at the photo zone" as words on Guests arrive; bar 14:30, kids 15:00, cake 16:15 in their fields; the bubble show 15:45; "goody bags and goodbye" 16:45 an activity proposal; no typed row |
| C06 | As before: bar 15:30, kids 15:00, adults 15:30; the adults' menu not chosen (D6), never "Same as kids" |
| C07 | Bar 15:00, kids 14:30; face painting 15:30; the treasure hunt 16:00 an activity proposal; the milk allergy once |
| C08 | Bar 15:00, kids 15:00, adults 15:30 Own; the magician 16:00 Outside company; the piñata as C02; the park's cake 16:45; none of the five typed rows |
| C09 | As before: no bar time, the bubble show at 15:00, kids 15:30 |
| C10 | Bar 14:00, kids 14:45; face painting 15:00 an Outside company activity, **not** the park's billed show; the treasure hunt 16:15 an activity proposal; "welcome drinks for the kids" as words on Guests arrive; the nut allergy once |

## 4. After (G5): what staging gave once story G ran there

- **After:** staging at `4b32fb5818d7e5ba9dba5e5a29ce704af9d86c1a` (story G on main, deploy
  `dep-dc81t7jm8hqs73duq3a0`), 2 December 2026, 20:39 to 20:42 at the park (13:39 to 13:42 UTC);
  the same ten chats, the same party (empty again: no allergy, no bar time, the programme only
  Guests arrive and Party ends), the same path, the same login. The summary is
  `docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats/after-summary.json`.
- **The park's AI format** (read before the release, the plan's risk row): of the 169 `beo_ai_fill`
  rows of the last 30 days on staging, 123 name the prompt as the park's saved advice and saved
  output format with the built-in model (121 of them with the app's required-fields block
  appended, the latest among them: 09:12 UTC today), 46 have no prompt record (older rows). So
  the staging park's saved format replaces the built-in one, and the new fields reach the model
  through the appended required-fields block, which is generated from the schema
  (`savedFormatStillCarriesTheFieldsTheAppReads` in `tests/ai-fill.check.ts`). The ten answers
  below are that path.

| Id | Bar | Kids' food | Adults' food | Shows | Typed rows | Words on a moment, activities | Allergy | Cake |
|---|---|---|---|---|---|---|---|---|
| C01 | 14:30 | 14:45 | none | magician 15:00, **Outside company**, note "ZZ TEST Magic Co, the family booked him themselves" | **none** | none | once, an allergy (the Allergies box) | the family's, 16:00 |
| C02 | 15:00 | 15:00 | 15:30, **Own** (pad thai, spring rolls) | Pinata 16:15, on the list | **none** | words: kids' food "pizza and fries", drinks "parents starts (until 17:00)", adults' food "pad thai and spring rolls" | none | the park's, 16:30 |
| C03 | 14:30 | 15:00 | none | magic show 15:30, **Outside company**, note "ลูกค้าจ้างเอง" (the customer hired it) | **none** | words: cake "candle blowing" | **once**, the Thai words | the family's, 16:30 |
| C04 | 14:30 | 15:00 | none | animator 15:30, **Outside company**, note "с 15:30 до 16:15; until 16:15" | **none** | words: cake "brought out" | **once**, the Russian words | the family's, 16:30 |
| C05 | 14:30 | 15:00 | none | Bubble show 15:45, on the list | **none** | words: Guests arrive "photos at the photo zone"; activity: 16:45 "goody bags and goodbye" | none | the park's, 16:15 |
| C06 | 15:30 (from "3.30 pm") | 15:00 | 15:30, mode **not chosen** | none | **none** | words: cake "family's own cake" | none | the family's, 16:00 |
| C07 | 15:00 | 14:30 | none | Face painting 15:30, on the list | **none** | activity: 16:00 "ล่าสมบัติ" (treasure hunt) | **once**, the Thai words | the park's, 16:30 |
| C08 | 15:00 | 15:00 | 15:30, **Own** (паста, салат Цезарь) | magician 16:00, **Outside company**; Pinata 16:30, on the list | **none** (five before) | words: kids' food "pizza and french fries", adults' food "pasta and Caesar salad", cake "from the park" | none | the park's, 16:45 |
| C09 | none (the unanswered question left out) | 15:30 | none | Bubble show 15:00, on the list (answered) | **none** | words: cake "brought by the family" | none | the family's, 16:30 |
| C10 | 14:00 | 14:45 | none | Face painting 15:00, **Outside company**, not the park's billed show, note "15:00-16:00 by an outside company (ZZ TEST Paint Studio)" | **none** | words: Guests arrive "welcome drinks for the kids right away"; activity: 16:15 "Treasure hunt" | **once** | the park's, 16:30 |

**Verdict, chat by chat, against section 3.** All ten give what section 3 expects: every food and
drinks time in its own field, the 12-hour and range times read as before (C02, C04, C06, C07, C08),
every outside company's show an Outside company activity and never matched to the park's list (C10
included), the moments with no field of their own as activities (C05, C07, C10), words on the
moments the BEO makes instead of rows (C05, C10), **no typed timeline row in any chat** (fourteen
before), each allergy once and as an allergy (four were twice before), the adults' mode only
where the chat says it (C02, C08 Own; C06 not chosen), and SCRUM-1035's answered offer kept and
unanswered question left out (C09). None is wrong because of story G.

**What reads oddly, and stays as it is for now** (each is a proposal a person reads and edits in
the review before Approve and create; none puts a value in the wrong place):

1. **Words that only repeat what the field holds** (C02 and C08: the dishes on the food moments;
   C06 and C09: "family's own cake", "brought by the family" beside a cake already marked the
   family's), and one clumsy remainder: C02's drinks "parents starts (until 17:00)", what is left of
   the model's step "Bar service for the parents starts (until 17:00)" once its moment's words are
   taken out. A remove button sits beside each.
2. **An outside show's note can repeat its name or its end** (C04 "с 15:30 до 16:15; until 16:15").
   In the staging proof (`docs/qa/proof-2026-12-02/SCRUM-1099/staging/`) the model named the
   magician with the whole sentence ("A magician from an outside company (…) performs at 15:00");
   the review's name box took "Magician" before the approval. The model's naming varies run to run.
3. **"The chat says" beside words on a moment can quote another part of the pasted message**
   (C09 quotes "Family: Yes please!" for the cake's words; C10 quotes the message's first line):
   the model rewords the step, so the quoting (SCRUM-904's, unchanged) finds the nearest words.
4. **Not story G's, unchanged by it:** the Activities box text still lists the shows and activities
   (C05, C07, C08, C10, as before); C10's welcome drinks are also a special request and a bar line
   the catalogue lacks (the conversation read's own lines; the review asks a decision on such a
   line before approving).

Items 1 to 3 go to the owner as a note on SCRUM-1099 (a cleaner remainder and quote are a later
change to the words rule, not a fault of the places).
