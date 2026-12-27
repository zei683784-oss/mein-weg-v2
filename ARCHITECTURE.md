# <bdi>ARCHITECTURE.md</bdi> — دستور المشروع الهندسي

> مشروع **<bdi>Mein Weg: Ausbildung V2</bdi>**
> محاكاة ثلاثية الأبعاد للويب والموبايل باستخدام <bdi>Three.js + Vite + TypeScript (strict)</bdi>.
> هذا الملف هو المرجع الملزم قبل أي خطوة تنفيذية.

---

## 1. الهوية وقواعد اللعبة الأساسية

- **النوع:** <bdi>Ausbildung + Hustle Tycoon</bdi> في ألمانيا (تبدأ في غرفة <bdi>WG</bdi> بميزانية <bdi>280 €</bdi>).
- **اللغة الأساسية:** العربية (<bdi>RTL</bdi>) مطعّمة بمصطلحات ألمانية أصيلة معزولة بـ `<bdi>` للأرقام والمصطلحات اللاتينية.
- **قاعدة <bdi>0-Button Money</bdi>:** ممنوع كسب أي يورو من أزرار رسائل نصية مجانية. كل يورو يُكسب عبر تفاعل ثلاثي الأبعاد حقيقي وملموس.
- **الهوية والغمر <bdi>3D-First (Diegetic Design)</bdi>:** الهدف تجسيد تجربة العيش والـ <bdi>Ausbildung</bdi> في ألمانيا بواقعية حقيقية كاملة. كل تفاعل في اللعب يتم عبر عناصر <bdi>3D</bdi> حقيقية داخل العالم؛ ممنوع استبدال اللعب بقوائم <bdi>2D</bdi> مملة. يُستخدم <bdi>DOM</bdi> فقط لـ <bdi>HUD</bdi> خفيف وعرض النصوص العربية بوضوح عند التركيز على عنصر <bdi>3D</bdi> (مثل شاشة لابتوب أو ورقة رسمية).
- **أولوية الأداء:** مبدأ <bdi>3D-First</bdi> لا يلغي ميزانية الأداء؛ إذا تعارض الغمر البصري مع (`FPS ≥ 55` / `≤ 100 Draw Calls` / `≤ 150k` مثلث / `Textures ≤ 1024`)، تفوز ميزانية الأداء دائماً، وأي استثناء يُعرض على المستخدم قبل تنفيذه.
- **منع الترقيع الصارم:** ممنوع `eslint-disable` أو `@ts-ignore` أو `@ts-expect-error` أو تعطيل أي قاعدة، وأي خطأ يُصلح من جذره.

---

## 2. الدستور الهندسي (خطوط حمراء غير قابلة للتفاوض)

1. **<bdi>Single Renderer</bdi>:** مثيل `WebGLRenderer` واحد فقط على مستوى التطبيق، يُعاد استخدامه عبر `Engine.ts`. عند تبديل المشاهد تُنظَّف كل الموارد الخاصة بالمشهد (`geometry` / `material` / `texture`) عبر `ResourceTracker.dispose()`.
2. **<bdi>Single GameLoop</bdi>:** حلقة `requestAnimationFrame` مركزية واحدة (`GameLoop.ts`) مع `deltaTime` مضبوط (`dt = Math.min(rawDt, 0.05)`)، وإيقاف تلقائي عند انتقال الصفحة للخلفية (`visibilitychange`) مع تصفير الطابع الزمني عند العودة.
3. **هدف الأداء:** قريب من <bdi>60 FPS</bdi> (معيار القبول: `FPS ≥ 55`) على متصفح <bdi>Chrome Android</bdi> في الوضع الأفقي (<bdi>landscape</bdi>):
   - `pixelRatio` محدود بـ `Math.min(window.devicePixelRatio, 1.5)`.
   - تقليل `backdrop-filter` إلى الحد الأدنى أو تجنبه على الموبايل.
4. **ميزانية الأداء الصريحة لكل مشهد:**
   - <bdi>Draw Calls</bdi>: حد أقصى **~100**
   - المثلثات (<bdi>Triangles</bdi>): حد أقصى **~150,000**
   - حجم الـ <bdi>Texture</bdi>: حد أقصى **<bdi>1024 px</bdi>**
   - الإضاءة: **ضوء واحد فقط بظل** أو إضاءة مخبوزة (<bdi>Baked lighting</bdi>) — ممنوع تعدد أضواء الظلال.
5. **منع الترقيع:** ممنوع حيل مثل `left: -9999px` أو حقن أنظمة فوق بعضها أو تكرار الأنظمة. لكل نظام مصدر حقيقة واحد (<bdi>Single Source of Truth</bdi>).
6. **فصل الأنظمة:** تتواصل الأنظمة عبر `EventBus` أو `StateStore` فقط. ممنوع الاستدعاء المباشر المتشابك بين الأنظمة.
7. **واجهة <bdi>HUD</bdi> موحدة في <bdi>DOM</bdi>:** كل النصوص داخل <bdi>DOM</bdi> (وليس داخل الـ `Canvas`) لضمان عمل <bdi>RTL</bdi> و`<bdi>` بشكل صحيح، مع `safe-area-inset` للهواتف ذات النوتش، وزر <bdi>Fullscreen</bdi>، وملف `manifest.json` جاهز من البداية.
8. **الإضاءة والمواد والكاميرا:** توازن بصري كامل في كل مشهد (لا مواد سوداء مطفية، ولا اختراق كاميرا للجدران).
9. **<bdi>SaveSystem</bdi> بإصدار منذ <bdi>Milestone 1</bdi>:** يتضمن `schemaVersion` وسلسلة `migrations` متتابعة (`v1 → v2 ...`) مع حماية من تلف بيانات `localStorage`.
10. **الأصول:** <bdi>Milestone 1</bdi> بالكامل <bdi>Primitives</bdi>/إجرائي بدون <bdi>GLB</bdi>. لاحقاً عند استخدام <bdi>GLB</bdi>: ضغط <bdi>Draco</bdi> أو <bdi>Meshopt</bdi> وضغط الـ <bdi>Textures</bdi>.
11. **إعداد <bdi>Vite base</bdi>:** `base: './'` دائماً (مسار نسبي). يعمل تلقائياً على <bdi>GitHub Pages</bdi> (مع `manifest.json` ذي `start_url: "./"`) وعلى البناء المحلي و<bdi>Capacitor</bdi> بدون فروع شرطية، ما دمنا لا نستخدم <bdi>History API sub-path routing</bdi>.
12. **طاولة الصيانة داخل <bdi>WgRoomScene</bdi>:** لا تُبنى كمشهد مستقل؛ بل عبر كاميرا مركّزة (<bdi>focus camera</bdi>) داخل `WgRoomScene` بدون تبديل مشهد أو تفريغ/إعادة بناء الغرفة.

---

## 3. هيكل المجلدات

```text
mein-weg-v2/
├── .github/workflows/deploy-pages.yml
├── public/
│   ├── manifest.json
│   └── icons/
├── src/
│   ├── main.ts
│   ├── core/
│   │   ├── Engine.ts
│   │   ├── GameLoop.ts
│   │   ├── SceneManager.ts
│   │   ├── ResourceTracker.ts
│   │   ├── EventBus.ts
│   │   ├── StateStore.ts
│   │   ├── SaveSystem.ts
│   │   └── InputManager.ts
│   ├── scenes/
│   │   ├── BaseScene.ts
│   │   ├── BootTestScene.ts
│   │   └── WgRoomScene.ts       # تشمل طاولة الصيانة عبر Focus Camera
│   ├── systems/
│   │   ├── TimeSystem.ts
│   │   ├── RepairSystem.ts
│   │   └── PlayerController.ts
│   ├── ui/
│   │   ├── HudRoot.ts
│   │   ├── PerfOverlay.ts
│   │   ├── TouchControls.ts     # Floating Joystick (يسار) + Drag Look (يمين)
│   │   ├── InteractionPrompt.ts
│   │   └── TagesberichtModal.ts
│   ├── data/
│   │   ├── constants.ts
│   │   └── repairCatalog.ts
│   └── styles/
│       └── main.css
├── ARCHITECTURE.md
├── index.html
├── vite.config.ts
├── eslint.config.js
├── .prettierrc
└── tsconfig.json
```

---

## 4. سجل أحداث <bdi>EventBus</bdi>

> **قاعدة ملزمة:** أي حدث جديد يُضاف في `EventBus.ts` يجب توثيقه هنا باسمه ونوع حمولته ووصفه المختصر قبل اعتماده.

| الحدث                   | نوع الحمولة (<bdi>Payload</bdi>)                                 | الوصف المختصر                                                                 | الخطوة |
| ----------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------ |
| `scene:request`         | `{ sceneId: SceneId }`                                           | طلب الانتقال الآمن إلى مشهد آخر عبر `SceneManager`                            | 0.2    |
| `app:visibility`        | `{ hidden: boolean }`                                            | إشعار عند انتقال التطبيق للخلفية أو العودة (`visibilitychange`)               | 0.2    |
| `perf:stats`            | `{ fps: number; drawCalls: number; triangles: number }`          | تحديث إحصاءات الأداء المخنّقة (`~4 Hz`) لعرضها في `PerfOverlay`                | 0.2    |
| `perf:toggle`           | `undefined`                                                      | إظهار/إخفاء لوحة مراقبة الأداء                                                | 0.2    |
| `fullscreen:toggle`     | `undefined`                                                      | طلب الدخول/الخروج من وضع <bdi>Fullscreen</bdi>                                | 0.2    |
| `input:reset`           | `undefined`                                                      | تصفير فوري للجويستيك وتدوير الكاميرا لمنع علق الحركة                          | 1.2    |
| `input:mode`            | `{ mode: InputMode }`                                            | تبديل وضع الإدخال بين `explore` (لعب حر) و`focus` (تركيز)                     | 1.3    |
| `interact:target`       | `{ target: InteractTarget \| null }`                             | تحديث العنصر التفاعلي المصوّب عليه ضمن مدى `2.4m`                              | 1.3    |
| `interact:trigger`      | `undefined`                                                      | تنفيذ التفاعل مع العنصر المصوّب عليه حالياً                                     | 1.3    |
| `focus:changed`         | `{ target: FocusTarget \| null }`                                | إشعار `HudRoot` بحالة كاميرا التركيز (`workbench` / `laptop`)                 | 1.3    |
| `focus:exit`            | `undefined`                                                      | طلب الخروج السلس من وضع التركيز والعودة لمنظور الشخص الأول                    | 1.3    |
| `bed:interact`          | `undefined`                                                      | تفاعل مبدئي مع السرير (تمهيد لمنطق النوم في الخطوة 1.5)                       | 1.3    |
| `door:interact`         | `undefined`                                                      | تفاعل مبدئي مع الباب (تمهيد للخروج والمدينة في <bdi>M3</bdi>)                 | 1.3    |
| `hud:toast`             | `{ message: string }`                                            | عرض رسالة مؤقتة قصيرة في `HudRoot`                                            | 1.3    |
| `repair:toggleCover`    | `undefined`                                                      | طلب فتح أو إغلاق الغطاء الجانبي لكيس الـ <bdi>PC</bdi>                        | 1.4a   |
| `repair:inspectPart`    | `{ part: RepairPartId }`                                         | فحص قطعة داخل الكيس وعرض اسمها وتلميحها دون كشف مباشر للعطل                   | 1.4a   |
| `repair:removePart`     | `{ part: RepairPartId }`                                         | طلب فك قطعة من الكيس ونقلها لبساط <bdi>ESD</bdi> إن كانت العاطلة              | 1.4a   |
| `repair:partRemoved`    | `{ part: RepairPartId }`                                         | إشعار بنجاح فك القطعة العاطلة ونقلها إلى بساط <bdi>ESD</bdi>                  | 1.4a   |
| `repair:partInstalled`  | `{ part: RepairPartId }`                                         | إشعار بنجاح تركيب القطعة البديلة داخل الكيس (مخطط لـ `1.4b`)                  | 1.4b   |
| `repair:completed`      | `{ jobId: string; rewardEur: number }`                           | إشعار بإتمام الصيانة والإقلاع بنجاح وإضافة الأجر (`0-Button Money`)           | 1.4b   |
| `repair:failedAttempt`  | `{ reason: RepairFailReason; part: RepairPartId }`               | إشعار بمحاولة خاطئة (فك قطعة سليمة أو قطعة بديلة خاطئة)                       | 1.4a   |
| `repair:reset`          | `undefined`                                                      | إعادة المهمة غير المنتهية لحالتها الأولى للاعب العادي (بدون أجر أو ترجيع وقت) | 1.5b   |
| `repair:toggleHitboxes` | `undefined`                                                      | إظهار/إخفاء مناطق اللمس غير المرئية (`?debug=1` فقط)                          | 1.5b   |
| `repair:debugHit`       | `{ target: string }`                                             | عرض آخر هدف أصابه الـ <bdi>Raycast</bdi> في شريط التشخيص (`?debug=1` فقط)     | 1.5c   |
| `repair:hint`           | `{ label: string; part: RepairPartId }`                          | إرسال اسم ومواصفة القطعة المفحوصة/المختارة بالعربية مع <bdi>bdi</bdi>         | 1.4a   |
| `repair:selectSpare`    | `{ spareIndex: number }`                                         | اختيار/رفع قطعة بديلة من صندوق قطع الغيار على الطاولة                         | 1.4b   |
| `repair:installPart`    | `{ part: RepairPartId }`                                         | محاولة تركيب القطعة المختارة في مكان العطل داخل الكيس                         | 1.4b   |
| `repair:powerOn`        | `undefined`                                                      | الضغط على زر تشغيل الكيس لاختبار الإقلاع (<bdi>BIOS / Boot</bdi>)             | 1.4b   |
| `repair:spawnNext`      | `undefined`                                                      | وصول الزبون التالي (مرتبط بدورة اليوم في 1.5 أو زر `?debug=1`)                | 1.4c   |
| `story:toggleNebenjob`  | `undefined`                                                      | تبديل بوابة `story.nebenjobUnlocked` للاختبار فقط (`?debug=1`)                | 1.4b   |
| `day:sleepRequested`    | `undefined`                                                      | طلب النوم عند التفاعل مع السرير `interact_bed`                                | 1.5    |
| `day:ended`             | `{ day: number; earningsEur: number; repairsCompleted: number }` | إشعار بانتهاء اليوم قبل فتح `Tagesbericht` وحفظ التقدم                        | 1.5    |
| `report:open`           | `{ day: number }`                                                | فتح دفتر `Tagesbericht` ثلاثي الأبعاد مع طبقة <bdi>DOM</bdi>                  | 1.5    |
| `report:close`          | `undefined`                                                      | إغلاق التقرير والانتقال إلى اليوم الجديد (`08:00`) وحفظه فوراً                 | 1.5    |
| `save:written`          | `{ schemaVersion: number }`                                      | إشعار بنجاح كتابة الحفظ داخل `localStorage`                                   | 1.5    |
| `save:reset`            | `undefined`                                                      | مسح الحفظ وإعادة تحميل الصفحة (مخصص فقط لزر الاختبار خلف `?debug=1`)          | 1.5    |

### آلة حالات مهمة الصيانة (`activeRepair.phase`)

> مصدر الحقيقة الوحيد في `StateStore` كـ <bdi>JSON</bdi> صافٍ؛ لا تُنفَّذ أي خطوة خارج مرحلتها. **قواعد Step 1.5c:**
>
> 1. **توفر أهداف اللمس مشتق من `phase` فقط** عبر الدالة النقية `getRepairPhaseEligibility(job)` في `RepairSystem.ts`، ويعيد `PcWorkbenchRig` بناء قائمة `activeRaycastTargets` في كل تحديث فلا تُدرج أبداً أجسام مخفية/معطّلة (لأن <bdi>Three.js Raycaster</bdi> يلتقط الأجسام حتى لو كانت `visible = false`).
> 2. **الـ <bdi>Rig</bdi> دالة من الحالة فقط:** لا يعتمد `PcWorkbenchRig` على أعلام محلية متفرقة؛ إطار التركيب `pc_install_slot_guide` فعّال فقط في `part_removed` عند اختيار قطعة بديلة، ولمس/سحب أي قطعة في `cover_open` هو دائماً فحص أو فك فقط وليس تركيباً أبداً.
> 3. **مسار إعادة واحد (`repair:reset`):** يعيد `RepairSystem` حالة `activeRepair` بالكامل للبداية (مع مسح `selectedSpareIndex` و`inspectedPart` و`installed*`)، ويُصفّر `InputManager` أي مؤقت ضغط مطوّل أو إيماءة معلّقة، ويمسح `HudRoot` شريط التلميح، ويلغي `PcWorkbenchRig` كل حركات الغطاء/القطع الجارية ويعود فوراً للشكل الابتدائي (بدون أجر وبدون ترجيع وقت، ومغلق على المهام المنتهية).
>
> **حركة الغطاء الجانبي:** باب بمفصل عمودي على الحافة اليسرى يفتح للخارج واليسار (`~102°`) بهامش فوق سطح الطاولة/بساط <bdi>ESD</bdi> وبدون اختراق أي جسم، ويُغلق بعكس مسار الفتح تماماً. **وصول الزبائن مرتبط بدورة اليوم لا بمؤقت حقيقي.**

`cover_closed` → `cover_open` → `part_removed` → `part_installed` → `cover_closed_after` → `boot_success` → `paid`

### آلة حالات دورة اليوم (`dayPhase`)

> تتحكم بها `TimeSystem` في `StateStore`، وعند تحميل الصفحة تبدأ دائماً في **`active`** (لا تعلّق أبداً في `sleeping` أو `report`):

`active` → `sleeping` → `report` → `newDay` (`day + 1`, `08:00`, تصفير `dailyLog`) → `active`

---

## 5. مواصفة التحكم باللمس المتعدد (الخطوة 1.2 — على طريقة <bdi>PUBG</bdi>)

- **نصف الشاشة الأيسر (<bdi>Floating Joystick</bdi>):** يظهر الجويستيك تحت إصبع اللاعب أينما لمس داخل النصف الأيسر، ويختفي عند الرفع. يحتوي على <bdi>Dead Zone</bdi> وحد أقصى لنصف القطر.
- **نصف الشاشة الأيمن (<bdi>Drag Look</bdi>):** سحب الإصبع يدوّر الكاميرا، مع حساسية قابلة للتعديل تُحفظ في `SaveSystem`، وحدود لميل الكاميرا (<bdi>pitch clamp</bdi>) لمنع انقلابها.
- **استقلالية الأصابع:** استخدام <bdi>Pointer Events</bdi> مع تتبّع `pointerId` مستقل لكل إصبع، ليعمل المشي وتدوير الكاميرا معاً بدون تداخل.
- **حماية اللمس:** تطبيق `touch-action: none` ومنع قائمة السياق والتحديد والتكبير بالقرصة (<bdi>pinch zoom</bdi>).
- **توافق أزرار <bdi>HUD</bdi>:** أزرار التفاعل و<bdi>Fullscreen</bdi> والقائمة ولوحة الأداء لا تعطّل المنطقتين، واللمس عليها لا يبدأ جويستيك ولا تدوير كاميرا.
- **تصفير آمن فوري:** عند خروج الإصبع أو حدوث `pointercancel` أو انتقال اللعبة للخلفية (`visibilitychange`)، يُصفَّر الجويستيك فوراً ولا تبقى الحركة عالقة.
- **مصدر واحد للإدخال:** الجويستيك والتدوير يكتبان في `InputManager` فقط؛ الأنظمة الأخرى تقرأ الحالة منه ولا تستمع لأحداث اللمس مباشرة.
- **أوضاع `InputManager`:** يدعم وضع **`explore`** (حركة وتدوير طبيعيان وتصويب <bdi>Raycast</bdi>) ووضع **`focus`** (يُصفَّر الجويستيك وتُعطَّل الحركة والتدوير واللمس العائم مؤقتاً أثناء التركيز على الطاولة أو اللابتوب أو النوم والتقرير، وتُمرَّر نقرات/سحب اللمس الخاصة بالطاولة عبر `InputManager` فقط بدون مستمعات `Pointer` داخل المشهد أو الأنظمة).

---

## 6. خارطة المراحل والقبول

- **الخطوة 0.1:** الدستور + <bdi>Vite / TypeScript / ESLint / Prettier</bdi> + <bdi>GitHub Pages Workflow</bdi> + صفحة تحقق أولية.
- **الخطوة 0.2:** `Engine` + `GameLoop` + `SceneManager` + `ResourceTracker` + `EventBus` + `StateStore` + `BootTestScene` + `PerfOverlay` + زر <bdi>Fullscreen</bdi>.
- **الخطوة 1.1:** `WgRoomScene` إجرائية بإضاءة متوازنة وميزانية مضبوطة.
- **الخطوة 1.2:** التحكم باللمس المتعدد (<bdi>PUBG</bdi>) + `InputManager` + `PlayerController` + `HudRoot` الموحد.
- **الخطوة 1.3:** التفاعل السياقي + <bdi>Focus Camera</bdi> لطاولة الصيانة داخل `WgRoomScene`.
- **الخطوة 1.4:** حلقة صيانة <bdi>PC</bdi> ثلاثية الأبعاد (<bdi>0-Button Money</bdi>) — شغل جانبي (<bdi>Nebenjob</bdi>) لطالب <bdi>Ausbildung</bdi>، منفّذة على مراحل `1.4a / 1.4b / 1.4c`.
- **الخطوة 1.5:** `TimeSystem` + النوم + `Tagesbericht` + `SaveSystem` (`v1` + `migrations`).
- **معيار الانتقال بين الخطوات:** اختبار فعلي على <bdi>Chrome Android</bdi> (`FPS ≥ 55`، صفر أخطاء بصرية/تحكم) ثم إضافة <bdi>git tag</bdi> مثل `m1-step1`.

---

## 7. قواعد التسليم والـ <bdi>Git</bdi>

- خطوة واحدة صغيرة فقط في كل رد مباشرة داخل ملفات المستودع.
- قبل كل `commit`: نجاح `npm run lint` و`npm run format:check` و`npm run build` بصفر أخطاء.
- **ممنوع** استخدام `eslint-disable` أو `@ts-ignore` أو `@ts-expect-error` لإخفاء الأخطاء — يُصلَح السبب الجذري دائماً.
- خطوة واحدة = `commit` واحد نظيف برسالة واضحة.
- بعد تأكيد المستخدم على الهاتف يُضاف `git tag` كنقطة رجوع آمنة.

---

## 8. ركائز الأوسبيلدونغ (مخطط فقط، غير منفّذ الآن)

> صيانة الـ <bdi>PC</bdi> داخل الغرفة هي **شغل جانبي (<bdi>Nebenjob</bdi>)** لزيادة الدخل، وليست الـ <bdi>Ausbildung</bdi> نفسها. **الافتتاح الحقيقي للعبة هو الأوسبيلدونغ** (أول يوم في الـ <bdi>Betrieb</bdi> والـ <bdi>Probezeit</bdi>)، ويُفتح الشغل الجانبي لاحقاً **بعد الدوام عند بناء الـ <bdi>Betrieb</bdi>** عبر حدث قصصي يغيّر العلم `story.nebenjobUnlocked` (قيمة `true` الحالية مؤقتة فقط لغياب مشهد الـ <bdi>Betrieb</bdi> الآن). ستُبنى الركائز التالية على نفس `StateStore` و`EventBus` و`SceneManager` بدون أي ترقيع أو أنظمة منفصلة:

- **الـ <bdi>Betrieb</bdi> (الشركة/الدوام):** مهام تدريب عملي حقيقية داخل بيئة العمل، التزام بالحضور والوقت، وراتب شهري ثابت (<bdi>Ausbildungsvergütung</bdi>، مع تفاصيل <bdi>Brutto → Netto</bdi> لاحقاً).
- **الـ <bdi>Berufsschule</bdi> (المدرسة المهنية):** حصص دورية وواجبات وتحديات معرفة تقنية تؤثر على التقدير والتقدم المهني.
- **الـ <bdi>Probezeit</bdi> (فترة التجربة):** تقييم مبكر للالتزام والأداء المهني؛ الإهمال أو تكرار التأخر يعرّض العقد للخطر.
- **امتحانات <bdi>AP1 / AP2</bdi>:** محطات التقييم العملية والنظرية الكبرى التي تحدد التخرج والانتقال من متدرب إلى متخصص <bdi>IT</bdi>.

---

## 9. <bdi>LaptopOS</bdi> (مخطط فقط، غير منفّذ الآن)

- عند التفاعل مع `interact_laptop` لاحقاً، يجلس اللاعب (تنخفض الكاميرا لارتفاع الجلوس وتُقفل أمام شاشة اللابتوب بزاوية ثابتة).
- تُعرض واجهة نظام تشغيل مصغّر مثبّتة على مستطيل شاشة اللابتوب الـ <bdi>3D</bdi> بالضبط عبر طبقة <bdi>DOM</bdi> بـ <bdi>RTL</bdi> و`<bdi>`.
- تحتوي على سطح مكتب وأيقونات تطبيقات: **<bdi>Mail</bdi>**، **<bdi>Bank</bdi>**، **<bdi>Shop</bdi>**، **<bdi>Kleinanzeigen</bdi>**، مع نوافذ تُفتح وتُغلق باللمس.
- كل تطبيق يقرأ ويكتب في `StateStore` عبر `EventBus` فقط بدون منطق متشابك مع المشهد ثلاثي الأبعاد.
- اللوحة المؤقتة الحالية عند التركيز على اللابتوب تبقى كما هي حتى يتم اعتماد تنفيذ <bdi>LaptopOS</bdi>.

---

## 10. هيكل العالم (مخطط فقط، غير منفّذ الآن)

> لا يُنفَّذ أي جزء من هذا القسم حالياً؛ يوثّق فقط البنية المستقبلية لتبقى متوافقة مع الميزانية الحالية:

- **مناطق العالم:** الشقة (<bdi>WG</bdi> ثم استوديو)، الشارع الألماني، الـ <bdi>Betrieb</bdi>، الـ <bdi>Berufsschule</bdi>، والمحلات.
- **الشارع (<bdi>Chunk Streaming</bdi>):** يُبنى الشارع كقطع (<bdi>chunks</bdi>) مستقلة تُحمَّل وتُنظَّف (`dispose`) تلقائياً حسب قرب اللاعب لإبقاء الذاكرة والـ <bdi>Draw Calls</bdi> ضمن الميزانية.
- **المباني من الداخل:** مشاهد منفصلة عن الشارع يتم الانتقال إليها عبر تفاعل باب + انتقال تلاشي (<bdi>fade</bdi>) عبر `SceneManager`.
- **الميزانية الصارمة:** تبقى حدود الأداء نفسها ملزمة لكل مشهد على حدة (`FPS ≥ 55`، `Draw Calls ≤ 100`، `Triangles ≤ 150,000`، `Textures ≤ 1024 px`).
