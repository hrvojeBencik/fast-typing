# дактило.тип — Тренер за српску ћирилицу, латиницу и класу дактилографа

> **In English:** a Monkeytype-style typing trainer for Serbian Cyrillic and Latin, built to prepare for the
> official Serbian typist class exam (*klasa daktilografa*). It measures keystrokes per minute the way the exam
> does, simulates the exam (three 5-minute texts, best result counts, error limit), maps any physical keyboard to
> the Serbian QWERTZ layout in the browser, shows which finger to use, and finds your slowest and most-missed
> letters. Vanilla JavaScript with no dependencies or build step: a typing engine, a canvas chart and Web Audio
> sound, about 1,900 lines. **[Try it live](https://hrvojebencik.github.io/fast-typing/)**.

Minimalistička web aplikacija inspirisana **Monkeytype**-om, napravljena za brzo i precizno slepo kucanje **srpske ćirilice i latinice** i pripremu za polaganje **klase daktilografa**.

🔗 **Live aplikacija (GitHub Pages):** [https://hrvojebencik.github.io/fast-typing/](https://hrvojebencik.github.io/fast-typing/)

---

## Glavne mogućnosti

- **Monkeytype iskustvo bez ometanja:** 3-linijski prikaz teksta sa glatkim skrolovanjem, prilagodljivi kursor (`Линија`, `Блок`, `Доња црта`), fokus mod tokom kucanja i 4 teme (`Carbon` podrazumevana, `Serika Dark`, `Nord`, `Папир` svetla tema).
- **Merenje po daktilografskom standardu:** Prikazuje **ОУМ** (otkucaje u minuti, uključujući razmake), **WPM**, tačnost (`%`), broj grešaka, konzistentnost i interaktivni grafikon brzine kroz vreme.
- **Zvanične klase daktilografa + Simulacija ispita:**
  - Režim **`испит (класа)`** simulira polaganje: **3 rada po 5 minuta** sa realističnim pravnim, upravnim i poslovnim tekstovima, gde se za konačnu ocenu uzima najbolji rad i prati prag dozvoljenih grešaka.
- **Režimi vežbanja:**
  - `време` (`15s`, `30s`, `60s`, `120s`, `5m`)
  - `речи` (`10`, `25`, `50`, `100`)
  - `текст` (30 realističnih sudskih, opštinskih, poslovnih, naučnih i književnih pasusa, uz izbor `насумични`)
  - `тешка слова` (ciljani fokus na `љ, њ, џ, ђ, ћ, ч, ж, ш` / `lj, nj, dž, đ, ć, č, ž, š`)
  - Modifikatori: `@ интерпункција`, `# бројеви`, `Аа велика слова`
- **Podrška za oba pisma (Ћирилица / Latinica):**
  - Jedan klik u zaglavlju (`Ћир` / `Lat`) prebacuje sve tekstove, reči, vizuelnu tastaturu i ugrađeni raspored između srpske ćirilice i srpske latinice.
- **Ugrađena SR QWERTZ tastatura + Sistemski unos:**
  - **Уграђена SR** automatski mapira fizičke tastere na standardni srpski QWERTZ raspored (ćirilični ili latinični) — radi odmah na bilo kom računaru bez instaliranja tastature.
  - **Системска (OS)** koristi sistemsku tastaturu (uz upozorenje ako se unosi pogrešnim pismom).
- **Vizuelni vodič za prste i analiza slabih tačaka:**
  - Opciona tastatura ispod teksta označava sledeći taster (uključujući suprotni `Shift`) i preporučeni prst.
  - Nakon testa izdvaja najsporija i najčešće pogrešna slova uz dugme **„Вежбај ова слова”**.
- **Zvuk i lokalna istorija:** Suptilni zvučni efekti (Web Audio API, bez eksternih audio fajlova) i čuvanje ličnih rekorda u `localStorage`.

---

## Zvanične klase daktilografa

| Klasa | Brzina (ОУМ / otkucaja u min) | Okvirno WPM | Napomena |
| :--- | :--- | :--- | :--- |
| **I А класа** | **350+** | ~70+ | Vrhunski profesionalni nivo |
| **I Б класа** | **300 – 349** | ~60 – 69 | Visoka stručna spremnost |
| **II класа** | **250 – 299** | ~50 – 59 | Čest standard za sudove i upravu |
| **III класа** | **160 – 249** | ~32 – 49 | Osnovna kvalifikovana klasa |

> Na ispitu se najčešće kucaju **3 teksta po 5 minuta**, uz strogo praćenje grešaka (obično do 3 greške za visoke klase), a za konačnu ocenu uzima se najbolji rad.

---

## Prečice na tastaturi

| Prečica | Akcija |
| :--- | :--- |
| `Tab` + `Enter` | Ponovi test |
| `Esc` | Brzi reset / zatvori prozor |
| `Ctrl` + `Backspace` | Obriši celu trenutnu reč |

---

## Struktura projekta

```text
fast-typing/
├── index.html          # Glavna struktura i modali (Vodič za klase, Istorija, Podešavanja)
├── styles.css          # Teme (Carbon, Serika Dark, Nord, Papir) i Monkeytype stilizacija
├── data/
│   └── serbian.js      # Korpus od 500+ reči, 170+ teških reči, 30 ispitnih tekstova, ćir/lat mapiranje
└── js/
    ├── app.js          # UI kontroler, unos, vizuelna tastatura i localStorage
    ├── engine.js       # Motor za kucanje, ОУМ/WPM/tačnost/konzistentnost i analiza grešaka
    ├── chart.js        # Canvas grafikon rezultata
    └── sound.js        # Web Audio API zvuci tastature
```

---

## Lokalno pokretanje

Projekat nema build korak ni eksterne zavisnosti. Dovoljan je bilo koji statički HTTP server:

```bash
git clone https://github.com/hrvojeBencik/fast-typing.git
cd fast-typing
python3 -m http.server 4173
```

Zatim otvori [http://localhost:4173](http://localhost:4173) u pregledaču.
