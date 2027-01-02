# orchestration

**Turn the AI coding tool you already use into the lead of a small AI team.**
You choose who writes the code, who checks it and who decides in a dispute: Claude Code, Codex, Antigravity, Gemini. One tool with one model is enough.

**[Same quality, fewer tokens: delegating work to the team cut the worker's token use by 63% on a medium task and 47% on a large one, and every result still passed all hidden tests.](#what-it-costs)**

[Türkçe](#türkçe)

## Install

You need [Node.js 20+](https://nodejs.org), [git](https://git-scm.com) and at least one AI command line tool where you are signed in (`claude`, `codex`, `agy` or `gemini`).

```
npx -y github:MuhammedAkverdi/orchestration install
```

Or let your AI do it. Paste this into it:

> Install this skill for me: https://github.com/MuhammedAkverdi/orchestration

The command copies the skill to `~/.agents/skills` (Codex, Antigravity, Gemini) and `~/.claude/skills` (Claude Code). Restart your tool afterwards. The same command updates it. In your projects it keeps its files in a folder named `.ekip` (Turkish for *team*); git ignores it.

## Use

Open your AI tool in a project and say:

> build a team

Or say at once what you want done: *"let a team add coupon codes to the cart"*.

1. The first time it tells you which accounts it found on this computer and opens a small window: you seat everybody one by one, who writes, who checks, who tests. You can also choose in the chat or take the suggestion. You see which companies get your files and say **yes**. Next time one yes is enough.
2. The team works, the result is checked. This takes a few minutes.
3. Something with pages is opened in the real browser of your computer and clicked through. You get the address and look at it yourself, running, before it is in your project.
4. You hear in plain words what is new and what nobody has tried yet. It gets into your project only after your second **yes**. "Undo it" takes it back.

An empty folder or a folder without git is fine too.

Every tool can have its own team: one in Claude Code, another one in Antigravity. Say *"open my team"* to see or change it, and to watch who is working. There you also choose how hard each one thinks, add accounts or sign out, and switch off the models you do not use. No app for the model you want? Add it with its API key: Grok, DeepSeek, OpenRouter, your own server or any other OpenAI compatible address. Such a service charges you for what you use. A team you build there is ready in that app: go to your project and say *"run the team"* and what you want. On Windows you can have an icon for it near the clock: say *"put the team icon near the clock"*.

The AI you talk to is the lead. A small worker model with a strong auditor from another company is a good start.

## Why the result is more reliable

An AI saying "it works" does not count here.

- **Own copy for every agent.** Each works in its own git worktree. Your folder stays as it is.
- **Checks decide.** Your test command and a list of allowed files are checked by the program, not by an AI. Nothing to prove it → `unverified`, never `pass`.
- **Really used.** The lead writes steps before the work starts ("click Add to cart, see Total: 50"). The program does them in Chrome or Edge, in a clean copy. This is also the proof for projects without tests.
- **Blind audit.** The auditor sees the task and the change, not who made it and not the author's report. A FAIL cannot be repeated away.
- **Merge after your yes.** It is tried and tested in a clean copy first. Nothing is ever pushed.

No reviewer finds everything. Look at important changes yourself.

## It learns from mistakes

When an agent makes a mistake and the repair is proven, the lead writes one short rule into `.ekip/lessons.md`. The next agents with the same kind of work get that rule. The program notices the mistakes (failed tests, a defect found by the auditor), not the AI's own opinion. A rule that does not help is no longer used. You can read, change and delete every line.

## What it costs

Measured on 2027-01-01 with two programming tasks. Every result passed all hidden tests.

| | directly | as a team |
|---|---|---|
| **Lead** (Claude Sonnet), medium task | $0.29, 1.5 min | $0.23, 5 min |
| **Lead** (Claude Sonnet), large task | $0.94, 6 min | $0.22, 10 min |
| **Worker** (Antigravity, Gemini 4 Neon), medium task | 316k tokens read | 118k |
| **Worker**, large task | 977k tokens read | 520k |

Worker tokens: (316k − 118k) / 316k ≈ 63% fewer on the medium task; (977k − 520k) / 977k ≈ 47% fewer on the large task.

*2 runs for the medium and 1 run for the large task of the lead, 3 runs each for the worker. The dollar value is what Claude Code reports for the lead alone; the quota of the worker and the auditor comes on top. The worker reads less mostly because it starts without your plugins and long settings.*

So a team saves the quota of your best model and adds a second pair of eyes, but it takes longer. **For a small change it is not worth it**, and the lead should tell you so.

## Good to know

- **Your quota:** every agent uses your own subscriptions.
- **Your files:** agents of other companies receive files of the project. You are asked in every project before the first one starts.
- **Passwords:** files such as `.env`, `*.pem` or `credentials.json` are kept out of the folders of the agents. Passwords and keys in the variables of your computer are not handed to them; each tool keeps only what its own login needs. A real-looking key inside a normal file stops the work until you decide about it separately. This guards against accidents, not against an agent that searches the computer or the git history on purpose.
- **API keys** you add are stored only on your computer (encrypted on Windows, in a file only you can read on macOS and Linux) and go only to the address of that service. Agents do not get them.
- **Your logins** stay on your computer. The skill sends nothing anywhere itself and has no telemetry. If you use several accounts, follow the rules of the provider.
- **Checks and trials run on your computer**, like your own tests, including code an agent has just written. A preview ends after about an hour. Plain pages can be reached only from this computer; if your project's own program answers to the whole network, you are told.

## State of testing

| | |
|---|---|
| Claude Code, Codex, Antigravity as workers and auditors | used in real tasks (Windows) |
| Claude Code as lead | real tasks from start to merge |
| Codex as lead | setup works; starting agents needs your approval in Codex |
| Antigravity as lead | finds the skill; not used for a whole task yet |
| Gemini CLI | built from its documentation |
| Models by API key | used in a real task with one service (Windows); others only with a simulated service |
| Team panel | used with real accounts on Windows; on macOS and Linux automatic tests only |
| Icon near the clock | Windows only |
| Windows, Linux, macOS | automatic tests with a simulated AI tool |

Problems and ideas: [issues](https://github.com/MuhammedAkverdi/orchestration/issues). Tests: `npm test`. A new tool is one object in [`adapters.mjs`](skills/orchestration/scripts/lib/adapters.mjs).

## Türkçe

**Kullandığın yapay zekâyı küçük bir ekibin lideri yapar.** Kodu kim yazacak, kim denetleyecek, anlaşmazlıkta kim karar verecek, sen seçersin. Tek araç, tek model de yeter.

**[Aynı kalite, daha az token: işi ekibe dağıtmak işçinin token kullanımını orta işte %63, büyük işte %47 azalttı; tüm sonuçlar yine bütün gizli testleri geçti.](#maliyeti-nedir)**

**Kurulum:** [Node.js 20+](https://nodejs.org), [git](https://git-scm.com) ve giriş yaptığın en az bir araç (`claude`, `codex`, `agy`, `gemini`) gerekir.

```
npx -y github:MuhammedAkverdi/orchestration install
```

Ya da yapay zekâna şunu yaz: *"Bu skill'i bana kur: https://github.com/MuhammedAkverdi/orchestration"*. Sonra aracı kapatıp aç.

**Kullanım:** Aracını proje klasöründe aç, **"ekip kur"** yaz. Ya da doğrudan işini söyle: *"ekiple sepete kupon kodu ekle"*.

1. İlk seferde bilgisayarında hangi hesapları bulduğunu söyler ve küçük bir pencere açar: kodu kim yazsın, kim kontrol etsin, kim test yazsın, tek tek seçersin. İstersen sohbette seçersin ya da öneriyi alırsın. Dosyaların hangi şirketlere gideceğini görüp **"evet"** dersin. Sonraki seferlerde tek bir evet yeter.
2. Ekip çalışır, sonuç denetlenir. Birkaç dakika sürer.
3. Sayfası olan işler bilgisayarındaki gerçek tarayıcıda açılıp tıklanarak denenir. Adresi sana verilir; projene girmeden önce çalışırken kendin bakarsın.
4. Ne değiştiğini ve neyin henüz denenmediğini sade bir dille okursun. Ancak ikinci bir **"evet"** ile projene eklenir. "Geri al" dersen geri alınır.

Boş bir klasör ya da git olmayan bir klasör de olur. Ekibini görmek, değiştirmek ya da kimin çalıştığına bakmak için *"ekibimi aç"* de. Orada her üyenin ne kadar düşüneceğini (efor) de seçer, hesap ekler ya da çıkış yapar, kullanmadığın modelleri kapatırsın. İstediğin modelin uygulaması yoksa API anahtarıyla eklersin: Grok, DeepSeek, OpenRouter, kendi sunucun ya da OpenAI uyumlu başka bir adres. Bu servisler kullandıkça ücret alır. Orada kurduğun ekip o uygulamada hazır olur: projene gir, *"ekibi çalıştır"* de ve ne istediğini söyle. Windows'ta saatin yanında bir simgesi de olabilir: *"ekip simgesini saatin yanına koy"* de.

- Her ajan projenin ayrı bir kopyasında çalışır. Sonucu yapay zekânın sözü değil, senin test komutun ve işi kimin yazdığını bilmeyen bir denetçi belirler.
- Sen "evet" demeden hiçbir şey ana dalına girmez, hiçbir şey internete gönderilmez.
- Her aracın kendi ekibi olabilir: aynı projede Claude Code başka, Antigravity başka ekip kullanır.
- Hatadan ders alır: bir hata düzeltilip kanıtlanınca kısa bir kural `.ekip/lessons.md` dosyasına yazılır, sonraki ajanlar bu kuralı alır. Her satırı okuyabilir, değiştirebilir, silebilirsin.

## Maliyeti nedir

Ölçtük: büyük işte lider olan Claude, işi tek başına yapmaya göre %76, orta boy işte %22 daha az harcadı; işçinin ve denetçinin kotası bunun dışında, iş de daha uzun sürüyor. Küçük bir değişiklik için ekip kurmaya değmez.

İşçi tokenleri: (316k − 118k) / 316k ≈ %63 daha az (orta iş); (977k − 520k) / 977k ≈ %47 daha az (büyük iş).

- Ajanlar senin kotanı harcar. Başka şirketlerin ajanları proje dosyalarını görür; her projede önce sana sorulur.
- `.env`, `*.pem`, `credentials.json` gibi şifre dosyaları ajanların klasörüne konmaz. Bilgisayarının ortam değişkenlerindeki şifre ve anahtarlar da verilmez; her araçta yalnız kendi girişi için gerekenler kalır. Normal bir dosyada gerçeğe benzeyen bir anahtar varsa, sen ayrıca karar verene kadar iş durur. Bu, kazaya karşı korur; bilgisayarı ya da git geçmişini bilerek arayan bir ajana karşı korumaz.

**Test durumu**

| | |
|---|---|
| Claude Code, Codex, Antigravity: işçi ve denetçi olarak | gerçek işlerde kullanıldı (Windows) |
| Claude Code: lider olarak | baştan birleştirmeye kadar gerçek işler |
| Codex: lider olarak | kurulum çalışıyor; ajan başlatmak için Codex'te senin onayın gerekiyor |
| Antigravity: lider olarak | skill'i buluyor; henüz baştan sona bir işte kullanılmadı |
| Gemini CLI | belgelerine bakılarak yazıldı |
| API anahtarıyla eklenen modeller | bir servisle gerçek bir işte kullanıldı (Windows); diğerleri yalnız sahte bir servisle |
| Ekip paneli | Windows'ta gerçek hesaplarla kullanıldı; macOS ve Linux'ta yalnız otomatik testler |
| Saatin yanındaki simge | yalnız Windows |
| Windows, Linux, macOS | sahte bir yapay zekâ aracıyla otomatik testler |

## License

[MIT](LICENSE)
