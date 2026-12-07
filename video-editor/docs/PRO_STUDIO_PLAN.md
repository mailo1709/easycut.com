# Profi-Farbstudio und Creator-Plattform: Bestandsaufnahme und Plan

Stand: 4. Dezember 2026. Grundlage sind zwei Aufträge:

- **Professional Color Grading & Editing Workflow Upgrade**
- **Complete Creator Ecosystem**

Dieses Dokument enthält die Analyse, die Lücken, die Reihenfolge, die Liste der Downloads und die Kosten. Umgesetzt wird erst nach Freigabe, in einzelnen Schritten.

---

## 0. Die wichtigste Grundsatzfrage zuerst: Web-App, nicht Swift

Beide Aufträge nennen Swift, SwiftUI, Metal, Core ML und AVFoundation. **easyCut ist aber keine native Swift-App**, sondern eine Web-App (PWA). Sie läuft in Safari auf dem iPad und funktioniert offline.

| Native Technik (Auftrag) | Gegenstück in easyCut (schon im Einsatz) |
|---|---|
| Metal / Core Image | **WebGL2**-Shader (`engine/renderer.ts`): Farbe, LUTs, Masken, Effekte, Übergänge |
| AVFoundation | **WebCodecs** (Dekodieren/Kodieren), Web Audio |
| Core ML / Vision | **ONNX Runtime Web**, **transformers.js**, MediaPipe |
| SwiftData | **IndexedDB** (Dexie) und **OPFS** (Dateien) |

Ein Umbau auf Swift wäre ein kompletter Neubau. Das widerspricht deiner Vorgabe „Baue die App nicht neu“. Außerdem bräuchte er einen Mac mit Xcode und das Apple Developer Program (99 USD im Jahr). **Mein Vorschlag:** Wir bleiben bei der Web-Technik. Alles unten ist für diese Technik geplant.

**Was dadurch nicht oder nur eingeschränkt geht:**

- **ProRes-Export:** nur über ffmpeg.wasm (`prores_ks`). Das ist sehr langsam und erzeugt riesige Dateien. Machbar als langsame Option, nicht als Alltag.
- **HDR (PQ/HLG, 10 Bit):** Die ganze Kette arbeitet mit 8 Bit sRGB/Rec.709 (WebGL2-Texturen, Canvas, WebCodecs-Eingang). Echtes HDR ist **nicht möglich**. Ich biete es nicht als Fake an.
- **GPU-Scopes:** Heute werden die Scopes aus einem verkleinerten Bild auf der CPU berechnet. Das ist echt und läuft in der Wiedergabe mit. Eine Variante auf der GPU ist möglich, aber kein Muss.

---

## 1. Was es schon gibt (Bestandsaufnahme)

### Farbe

Code: `color/`, `components/color/`, `engine/renderer.ts`.

| Gewünscht | Vorhanden | Lücke |
|---|---|---|
| Farbräder Shadows/Mid/High | ✅ Lift / Gamma / Gain / Offset mit Punkt, Helligkeit, Doppeltipp = neutral | Zahleneingabe; Beschriftung als Tiefen/Mitten/Lichter; Pencil-Feinmodus |
| 2D-Farbwähler | ✅ Farbring + Feld + Deckkraft + HEX + alt/neu + Pipette + zuletzt benutzt | RGB-/HSL-Felder, Kopieren/Einfügen, eigene Paletten |
| Regler | ✅ Belichtung, Kontrast, Sättigung, Temperatur, Tint, Vibrance, Tiefen, Lichter; Kurven (Master/R/G/B) | Weiß-/Schwarzpunkt, Farbton global, Schärfe; Zahleneingabe und Reset **je Regler** |
| Scopes | ✅ Waveform, RGB-Parade, Vectorscope, Histogramm, echte Bilddaten, live | GPU-Berechnung (optional), Bereichsauswahl |
| HSL Secondary | ✅ Auswahl nach Farbton/Sättigung/Helligkeit, weiche Kante, umkehren, Maske anzeigen, Pipette; dazu 8 HSL-Bänder | Weichzeichnen der Auswahl, mehrere Auswahlen |
| Masken | 🟡 Clip-Masken (Kreis, Rechteck, abgerundet, Herz, Stern, Verlauf), weich, umkehren; Tracking für Overlays | **Grading nur in einer Maske** (Power Window), freie Form, Maske mit dem Objekt mitbewegen |
| LUT-Studio | 🟡 `.cube`-Import, berechnete Looks, Stärke je Clip | Mehrere LUTs stapeln, Kategorien, Verwaltung, A/B |
| Vergleich | 🟡 Vorher/Nachher mit Schieberegler auf der Farbseite; Farbe kopieren/einfügen | Referenzbild, einzelne Grading-Schritte an/aus |
| Presets | 🟡 Looks und Effekt-Presets | **Grading-Presets** (echte Werte), benennen, ex- und importieren |

### Schnitt, Audio, Export, Verwaltung

| Gewünscht | Vorhanden | Lücke |
|---|---|---|
| Einstellungsebenen | ✅ Spur „Effekte“ (Effekt-Ebene über mehreren Clips) | Grading auf der Ebene, Deckkraft/Stärke der Ebene |
| Keyframes | ✅ Position, Größe, Drehung, Deckkraft; 11 Kurvenarten | Bézier-Editor, Keyframes für Effekte/Farbe, Kopieren/Einfügen |
| Motion Blur | ❌ | Echte Richtungsunschärfe aus der Keyframe-Bewegung (WebGL) |
| Speed Ramping | 🟡 Tempo, Rückwärts, Standbild, 5 feste Tempokurven | Eigene Tempo-Keyframes, Tonhöhe halten |
| Mischpult | ✅ Fader, Balance, Solo/Stumm, Pegel, Limiter, EQ, Bass/Höhen, Hall/Echo, Lautstärke-Keyframes, Ducking, Lautheit angleichen, Entrauschen (einfach) | Kompressor je Spur, bessere Entrauschung |
| Proxys | ✅ Proxys, Speicherbereiche, fehlende Medien | Proxy-Qualität wählbar, neu verknüpfen per Dateiauswahl |
| Versionen | ✅ automatische Sicherungsstände, Sicherung vor KI-Änderungen, Absturz-Wiederherstellung, Plan-Vorschau | Manuelle benannte Speicherpunkte, Vergleich zweier Versionen |
| Export | ✅ H.264/HEVC (WebCodecs), Bitrate, fps, 4K, Profile, Spur-Export, ffmpeg-Fallback | VBR/CBR-Wahl, Warteschlange, geschätzte Dateigröße, Protokoll; ProRes nur langsam; **kein HDR** |

### Text, Motion und Creator-Funktionen

| Gewünscht | Vorhanden | Lücke |
|---|---|---|
| Textanimationen | ✅ viele Ein-/Ausblendungen inkl. Schreibmaschine, Buchstabe/Wort, Pop, Glitch, Endlos-Animationen | Einstellbare Richtung/Intensität/Verzögerung je Animation, Mask Reveal, Kinetic Typography |
| Typografie | 🟡 Schriften (eigene importierbar), Kontur, Schatten, Box, Großbuchstaben | Laufweite (Tracking), Zeilenabstand, Verlauf, Glow, Perspektive |
| Untertitel | ✅ Whisper offline, Wort-Highlight, Stile | Übersetzen (offline möglich), Vorlagen als Pakete |
| Motion Graphics | 🟡 Sticker, Partikel/Licht, Vorlagen | Bauchbinden, Callouts, Pfeile, Diagramme als **bearbeitbare** Vorlagen |
| Publishing / Kalender | 🟡 Posting-Planer (Zeit, Plattformen, Text, Hashtags, Erinnerung, Kalenderdatei), Titel/Hashtags | Echte Plattform-Anbindung (siehe Teil 4) |
| Analytics / Finanzen / Workspace | 🟡 Projektstatus: Idee → In Arbeit → Fertig → Gepostet | Statistik-Import, Einnahmenbuch, Aufgaben, Ideen-Datenbank |
| KI-Assistent | ✅ lokale, regelbasierte Anweisungen, Assistent, Regie, Story Factory, Memory, Finder, Doctor | Ein echtes Sprachmodell (siehe Download-Liste) |

---

## 2. Priorisierte Roadmap

Jeder Schritt ist eine eigene Etappe: Build, Unit-Tests, Browser-Test auf Handy und Tablet, Doku, dann dein „Ja, merge“.

| # | Etappe | Inhalt | Kosten | Offline |
|---|---|---|---|---|
| **F1** | Farbstudio: Bedienung | Studio-Layout, Zahleneingabe + Reset + Feinmodus je Regler und Rad, neue Regler (Weiß/Schwarz, Farbton, Schärfe), Farbwähler mit RGB/HSL, Kopieren/Einfügen, Paletten | 0 € | ✅ |
| **F2** | Farbstudio: Presets + Vergleich | Grading-Presets (10 eingebaute mit echten Werten, eigene speichern/exportieren/importieren), Referenzbild-Vergleich, einzelne Schritte an/aus | 0 € | ✅ |
| **F3** | Power Windows + LUT-Studio | Grading nur innerhalb einer Maske (Kreis/Rechteck/Verlauf/freie Form), Maske folgt dem Objekt (vorhandenes Tracking), Auswahl weichzeichnen; 2 LUTs stapeln, Kategorien, Verwaltung, A/B | 0 € | ✅ |
| **F4** | Editing-Upgrade | Bézier-Keyframe-Editor + Keyframes kopieren, Motion Blur aus echter Bewegung, eigene Tempo-Keyframes, Kompressor je Spur, Grading auf Einstellungsebenen | 0 € | ✅ |
| **F5** | Export-Center | VBR/CBR, Warteschlange (mehrere Projekte), geschätzte Größe, Protokoll, ProRes als langsame Option | 0 € | ✅ |
| **8** | Format-Fabrik (dein letztes „Jo“) | Mehrere Formate auf einmal, Ausschnitt folgt der Person, Texte in sichere Zonen, nacheinander exportieren | 0 € | ✅ |
| **T1** | Text- und Motion-Studio | Laufweite, Zeilenabstand, Verlauf, Glow; Animationsparameter; Bauchbinden/Callouts/Pfeile als bearbeitbare Vorlagen; Vorlagen ex- und importieren | 0 € | ✅ |
| **C1** | Creator-Workspace + Finanzen (lokal) | Status Idee → Skript → Aufnahme → Schnitt → Kontrolle → Geplant → Veröffentlicht → Analyse; Ideen-DB, Aufgaben; Einnahmenbuch mit **geschätzt / bestätigt / erhalten**, CSV-Import, Kooperationen, Fristen | 0 € | ✅ |
| **C2** | Statistik per Import | Dashboard aus **deinen exportierten Statistik-Dateien** (TikTok/Instagram/YouTube-Export), Diagramme mit Zeitraum, regelbasierte Auswertung | 0 € | ✅ |
| **S1** | Social Connect: YouTube | Verbinden (Google OAuth im Browser), Hochladen, Statistik (YouTube Analytics), Einnahmen (nur bei monetarisierten Kanälen) | 0 € (Kontingent) | ❌ Internet |
| **S2** | Social Connect: TikTok, Instagram, Facebook | Braucht einen kleinen eigenen Server (Token-Tausch, Video-URL für Instagram) **und** Plattform-Prüfungen | 0 € bis gering | ❌ Internet |
| **K1** | Echte Sprach-KI (optional) | Lokales Sprachmodell im Browser (WebLLM) **oder** Cloud-KI mit eigenem Schlüssel | 0 € lokal / nutzungsabhängig | lokal ✅ |

**Empfehlung:** F1 → F2 → F3 → 8 → F4 → F5 → T1 → C1 → C2, danach S1/S2 erst nach deiner Freigabe für die Entwicklerkonten.

### Fortschritt

- **F1 erledigt.**
  - Jeder Regler auf „Grundlagen“ hat:
    - antippbaren Wert für Zahleneingabe,
    - ⟲ zum Zurücksetzen (auch per Doppeltipp),
    - − / + für feine Schritte,
    - einen Rückgängig-Schritt pro Änderung.
  - Gruppen Licht / Farbe / Detail, mit neuen Reglern:
    - **Weiß**, **Schwarz**
    - **Farbton** (±180°)
    - **Schärfe** (Unscharf-Maskierung, wirkt in Vorschau und Export)
  - Farbräder:
    - „🎯 Fein“ (Ziehen 4× langsamer)
    - Zahlen für Farbton/Stärke/Helligkeit zum Antippen
  - Farbwähler:
    - H/S/L-Felder
    - Farbe kopieren/einfügen (#hex, rgb(), hsl())
    - eigene Paletten auf dem Gerät
  - Ehrliche Grenze: Die Paletten liegen nur im Browser dieses Geräts; sie wandern nicht automatisch auf ein anderes Gerät.
  - Das „Studio-Layout“ ist die vorhandene Farbseite (Profi-Modus mit Vorschau und Messanzeigen); sie wurde nicht neu gebaut.
- **F2 erledigt.**
  - Neuer Reiter **„✨ Looks“**:
    - 10 eingebaute Looks mit echten Werten: Kino Teal & Orange, Urlaub warm, Meer & Himmel, Sonnenuntergang, Analog-Film, Kühl & klar, Schwarz-Weiß, Pastell, Dramatisch, Natur satt.
    - Ein Tippen wendet den Look an; Rückgängig ist möglich.
    - Eigene Looks speichern.
    - Looks als Datei `.easycut-look.json` sichern oder teilen (z. B. AirDrop) und wieder importieren. Die Datei wird geprüft; nur Farbwerte werden übernommen.
  - **Schritte an/aus:** Grundlagen, Farbräder, Kurven, Einzelne Farben, Auswahl sowie Filter & LUT lassen sich einzeln abschalten. Die Einstellung bleibt erhalten. Das gilt für Vorschau und Export.
  - **Referenz-Vergleich:** Bei „Vorher/Nachher“ kann links statt des Originals ein Referenzbild stehen. Das ist entweder das aktuelle Bild („📸 Dieses Bild merken“, um einen anderen Clip daran anzugleichen) oder ein Foto vom Gerät.
  - Ehrliche Grenzen:
    - Das Angleichen an die Referenz macht man selbst, mit Auge und Messanzeigen. Es gibt keinen automatischen Farbabgleich.
    - Die Referenz gilt nur für diese Sitzung.
    - Die Vorschaufarben der Look-Kacheln sind Symbolfarben, keine Vorschau deines Clips.
- **F3 erledigt.**
  - Neuer Reiter **„◎ Bereich“** (Power Window):
    - Formen: Kreis, Rechteck, Verlauf, freie Form (3–12 Punkte)
    - Weiche Kante, Drehung, „Außen statt innen“
    - Grundlagen, Filter, Farbräder, Kurven und Einzelne Farben wirken nur im Bereich; die LUT wirkt weiter auf das ganze Bild.
    - Griffe direkt in der Vorschau: Mitte verschieben, Größe ziehen, Punkte der freien Form
    - **„🎯 Ab hier verfolgen“**: Die Mitte folgt dem Bildinhalt (gleiche Verfolgung wie bei Stickern, auf dem Gerät).
    - Schritt „Bereich“ lässt sich wie die anderen Schritte abschalten.
  - **LUT-Studio:**
    - zweite LUT „darüber“ mit eigener Stärke
    - A/B-Taste springt zur vorher gewählten LUT und zurück
    - „⚙ Verwalten“: eigene LUTs umbenennen, in Kategorien einsortieren, löschen
  - Ehrliche Grenzen:
    - Die Verfolgung bewegt nur die Mitte; Größe und Drehung des Bereichs bleiben gleich. Bei schnellen Bewegungen oder Verdeckung kann sie abreißen.
    - Der Bereich liegt im Bildausschnitt des Projekts, nicht auf dem Clip: Verschiebst du den Clip, bleibt der Bereich stehen.
    - Die A/B-Erinnerung gilt nur in dieser Sitzung.
- **Schritt 8 (Format-Fabrik) erledigt.**
  - Im Export gibt es „🏭 Format-Fabrik“:
    - Formate 9:16, 4:5, 1:1 und 16:9 auswählen; der Export läuft nacheinander. Jedes Format ist eine Kopie, das Projekt bleibt unverändert.
    - **Ausschnitt folgt der Person:** Die Freistellung (MediaPipe, auf dem Gerät) findet die Person zweimal pro Sekunde. Der Clip wird so verschoben, dass sie in der Mitte bleibt, aber nie so weit, dass ein schwarzer Rand entsteht.
    - **Texte in sichere Zonen** bei Hochformaten (gleiche Regel wie der Projekt-Check).
    - **„👁 Ansehen“** zeigt ein Format im Editor als Vorschau; dann übernehmen, als neue Version speichern oder verwerfen.
  - Ehrliche Grenzen:
    - Die Personensuche erkennt Menschen, keine Tiere oder Gegenstände.
    - Clips mit eigener Bewegung (Keyframes/Position) oder „Einpassen“ werden nicht verschoben.
    - Ohne erkannte Person bleibt der Ausschnitt mittig.
    - Mehrere Formate dauern entsprechend länger als ein einzelner Export.
- **F4 (Editing-Upgrade) erledigt.**
  - **Eigene Bewegungskurve (Bézier):** Unter „Keyframes“ gibt es die Bewegung „✏️ Eigene Kurve“. Zwei Griffe lassen sich ziehen, auch über den Rahmen hinaus (Über-/Unterschwingen). Dazu gibt es fünf Vorlagen.
  - **Keyframes kopieren/einfügen:** „📋 Kopieren“ merkt sich die Bewegung. „📥 Einfügen“ setzt sie ab dem Abspielkopf ein, auf demselben oder einem anderen Clip. Was nicht mehr in den Clip passt, wird abgeschnitten und gemeldet.
  - **Bewegungsunschärfe:** Sie wird aus der echten Keyframe-Bewegung berechnet (2–12 Zwischenbilder innerhalb der Verschlusszeit), in Vorschau und Export. Ohne Bewegung kostet sie nichts.
  - **Eigene Tempo-Keyframes:** Unter Tempo gibt es „✏️ Eigene“ mit 2 bis 8 Punkten (0,1× bis 4×) zum Ziehen. Der Ton folgt dem Tempo.
  - **Kompressor je Spur** im Mischpult: Voreinstellungen Sprache, Musik sanft und Stark oder eigene Werte, mit Kennlinie. Er wirkt beim Abspielen, im Export und bei der Lautheitsmessung.
  - **Grading auf Einstellungsebenen:** Das gab es schon. Die ganze Farbseite (Looks, Räder, Kurven, Fenster, LUTs) wirkt auch auf eine Effekt-Ebene und damit auf alles darunter. Das ist jetzt per Test abgesichert.
  - Ehrliche Grenzen:
    - Die Bewegungsunschärfe gilt für Video-, Bild- und Sticker-Clips mit Keyframes. Sie gilt nicht für Texte und nicht für Bewegung im Video selbst (z. B. eine schwenkende Kamera).
    - Die Keyframe-Zwischenablage gilt nur in der laufenden Sitzung.
    - Der Kompressor zeigt keine eigene Pegelreduktion an; die Kennlinie zeigt die Einstellung.
- **F5 (Export-Center) erledigt.**
  - **Bitrate variabel oder konstant:** Wählbar unter „Einstellungen anpassen“. Kann das Gerät „konstant“ nicht, nutzt die App „variabel“ und schreibt das ins Ergebnis.
  - **Geschätzte Größe** steht vor dem Start, die echte Größe nach dem Export.
  - **Warteschlange:** Mehrere Projekte werden nacheinander mit denselben Einstellungen exportiert, jedes in seinem Seitenverhältnis. Ein Fehler stoppt die übrigen nicht. Die Dateien landen auch im Ordner „exports“.
  - **Protokoll:** Die letzten 50 Exporte (einzeln, Format-Fabrik, Warteschlange, auch Fehler) mit Einstellungen, Größe, Schätzung und Dauer. Es lässt sich als CSV herunterladen.
  - **ProRes (MOV)** in Proxy, LT, 422 und HQ, mit 10-bit-4:2:2-Farben und unkomprimiertem Ton (PCM). Es wird offline mit dem schon vorhandenen ffmpeg.wasm aus verlustfreien Einzelbildern berechnet. Eine neue Abhängigkeit kommt nicht dazu.
  - Ehrliche Grenzen:
    - ProRes läuft ohne Hardware und ist deshalb sehr langsam. Die Dateien sind sehr groß; der Browser-Speicher reicht für kurze Clips (etwa bis 1 Minute). ProRes ist für Final Cut, Premiere oder DaVinci gedacht, nicht zum Hochladen. Der Browser kann ProRes nicht selbst abspielen.
    - Die Größenschätzung ist eine Obergrenze. Ruhige Videos werden deutlich kleiner (im Test 16 statt geschätzt 50 MB), weil die Browser-Encoder auch bei „konstant“ nicht künstlich auffüllen.
    - Die Warteschlange läuft nur, solange die App offen und im Vordergrund ist.
    - Das Protokoll liegt nur in diesem Browser auf diesem Gerät.
- **T1 (Text- und Motion-Studio) erledigt.**
  - **Feinschliff** im Text-Bereich: Laufweite (−10 bis +60), Zeilenabstand (0,7× bis 2,5×), Farbverlauf (zwei Farben, Richtung), Leuchten (Farbe, Stärke).
  - **Grafik-Elemente** direkt am Text: Balken (Bauchbinde), Unterstrich, Sprechblase, Pfeil (4 Richtungen), jeweils mit eigener Farbe. Die Grafik wächst mit dem Text mit.
  - **7 neue Vorlagen** unter „Bauchbinden, Callouts & Pfeile“: alles bleibt bearbeitbar (Text, Farben, Grafik, Animation).
  - **Animationsparameter:** Stärke der Bewegung (20 % bis 300 %: Weg, Drehung, Zoom) und eine eigene Dauer fürs Ausblenden.
  - **Eigene Textvorlagen:** „⭐ Als Vorlage“ speichert den Stil. „⤓ Datei“ exportiert ihn als `.easycut-text.json`, die sich auf einem anderen Gerät importieren lässt. Beim Import werden unbekannte Felder und ungültige Werte verworfen.
  - Ehrliche Grenzen:
    - Die Laufweite gilt Buchstabe für Buchstabe. Bei Schriften mit verbundenen Buchstaben (z. B. Pacifico) entstehen dann Lücken.
    - Die Grafik-Elemente sind fest gezeichnete Formen und keine frei verformbaren Vektorgrafiken. Pfeile und Sprechblasen lassen sich nicht einzeln, sondern nur mit dem Text verschieben.
    - Eine Vorlagen-Datei enthält nur den Stil. Schriften aus „Eigene Schrift“ müssen auf dem anderen Gerät ebenfalls importiert sein.
- **C1 (Creator-Workspace und Finanzen) erledigt.** Er ist fürs iPad gebaut: Vollbild, Menü links, Eingabe und Liste nebeneinander. Zu finden auf der Startseite unter „Workspace“.
  - **Projekte nach Arbeitsschritt:** Idee → Skript → Aufnahme → Schnitt → Kontrolle → Geplant → Veröffentlicht → Analyse. Alte Stände werden umgedeutet: „In Arbeit“ wird zu Schnitt, „Fertig“ zu Kontrolle. Wer im Posting-Planer einplant, setzt das Projekt auf „Geplant“, wer postet, auf „Veröffentlicht“.
  - **Ideen-Datenbank** mit Notizen, Schlagwörtern und Suche. „Als Projekt anlegen“ legt ein Projekt mit Status „Idee“ an.
  - **Aufgaben** mit Datum und Projekt-Verknüpfung.
  - **Fristen:** Aufgaben, Abgaben aus Kooperationen und Zahlungsziele stehen sortiert in einer Liste. Überfälliges ist rot markiert. Die Startseite zeigt die Zahl der Fristen der nächsten 3 Tage.
  - **Einnahmenbuch:**
    - Jeder Eintrag hat einen Stand: geschätzt, bestätigt oder erhalten.
    - Es gibt Zahlungsziele. Summen zeigen „Noch offen“ und „Überfällig“, jeweils pro Jahr.
    - **CSV-Import** aus einer eigenen Liste, einem Bank-Export oder einem Rechnungsprogramm. Nötig sind die Spalten Datum und Betrag. Ausgaben, Doppelte und unlesbare Zeilen werden übersprungen, und die Zeilennummer wird gemeldet.
    - **CSV-Export** für Excel und Numbers.
  - **Kooperationen:** Partner, Leistung, Honorar, Abgabetermin, Ansprechperson, Notizen und Stand. „Honorar ins Einnahmenbuch“ trägt es als „bestätigt“ ein, mit Zahlungsziel 30 Tage nach Abgabe.
  - Alles liegt nur auf dem Gerät und ist in der Datensicherung (Einstellungen) enthalten.
  - Ehrliche Grenzen:
    - Keine Verbindung zu Bank, PayPal oder Plattformen. Zahlen kommen nur aus deinen Einträgen oder Dateien.
    - Kein Steuerprogramm: keine Umsatzsteuer, keine Ausgaben- oder Gewinnrechnung, keine Belege.
    - Erinnerungen an Fristen gibt es nur in der App. Für Push-Mitteilungen bei geschlossener App nutze den Kalender-Eintrag im Posting-Planer.
    - Ohne iCloud keine Synchronisierung zwischen iPad und iPhone. Zum Übertragen dient die Datensicherung.
- **C2 (Statistik per Import) erledigt.** Zu finden im Workspace unter „📊 Statistik“, gebaut fürs iPad.
  - **Import** eigener Export-Dateien als **CSV oder Excel (.xlsx)**. Der Excel-Leser nutzt das schon vorhandene fflate, es kommt keine neue Abhängigkeit dazu.
    - Erkannt werden Kopfzeile (auch nach Vorspann-Zeilen), Plattform (aus Datei- und Spaltennamen), Art (Tageswerte oder Beiträge), Datum, Titel, Link und Kennzahlen, auf Deutsch und Englisch.
    - Lesbare Datumsformate: ISO, deutsch, US, „Nov 8, 2026“, „November 8“ ohne Jahr, Excel-Datumszellen.
    - Vor dem Import lässt sich jede Zuordnung prüfen und ändern, mit Vorschau.
    - Summenzeilen und unlesbare Zeilen werden übersprungen und gemeldet. Erneuter Import überschreibt dieselben Tage oder Beiträge, statt sie doppelt zu zählen.
  - **Übersicht:**
    - Zeitraum (7/28/90/365 Tage, alles), Kennzahl, Plattformen ein- und ausschaltbar.
    - Kacheln mit Summe und Vergleich zum Zeitraum davor. Der Vergleich nutzt den **Tagesdurchschnitt** und erscheint nur, wenn davor mindestens die Hälfte der Tage Daten hat.
    - Liniendiagramm mit festen Plattform-Farben: Tage ohne Daten bleiben Lücken statt Null. Beim Berühren zeigt ein Tooltip die Werte, eine Tabellenansicht gibt es auch.
    - Beitragsliste, sortierbar nach jeder Kennzahl.
  - **Regelbasierte Auswertung** mit genannter Datengrundlage: Trend (ab 14 Tagen), stärkster Wochentag (ab 21 Tagen, als Median), Ausreißer-Tag, Beiträge weit über dem Median, Interaktionsrate (ab 5 Beiträgen). Bei zu wenig Daten kommt ausdrücklich keine Aussage.
  - Ehrliche Grenzen:
    - Keine Verbindung zu TikTok, Instagram oder YouTube: Es zählen nur Dateien, die du selbst herunterlädst. Live-Zahlen gäbe es erst mit S1/S2 (Entwicklerkonten).
    - Die Erkennung arbeitet über Spaltennamen. Getestet ist sie mit **nachgebauten** Beispieldateien, nicht mit echten Exporten. Wenn eine Plattform ihr Format ändert, musst du die Spalten im Import einmal von Hand zuordnen.
    - Die Auswertung zeigt Zusammenhänge, keine Ursachen.
    - Excel: Formeln werden nicht berechnet, es zählt der gespeicherte Wert. Bei mehreren Tabellenblättern wählst du eines pro Import.

---

## 3. Social Media: was die Plattformen offiziell erlauben

Stand meines Wissens. **Vor dem Bau prüfe ich jede Plattform erneut**, weil sich die Regeln oft ändern.

| Plattform | Veröffentlichen | Statistik | Einnahmen | Hürden |
|---|---|---|---|---|
| **YouTube** | ✅ Data API v3 `videos.insert` | ✅ YouTube Analytics API (Aufrufe, Wiedergabezeit, Ø Dauer, Zuschauerbindung, Abos) | 🟡 nur bei monetarisierten Kanälen: geschätzte Einnahmen (Scope `yt-analytics-monetary.readonly`) | Uploads ungeprüfter Google-Projekte sind **nur privat** sichtbar, bis Google das Projekt prüft. Tageskontingent 10.000 Einheiten; ein Upload kostet etwa 1.600, also rund 6 Uploads pro Tag |
| **TikTok** | 🟡 Content Posting API | 🟡 Display API: Aufrufe, Likes, Kommentare, Shares je Video, Follower; **keine** Zuschauerbindung | ❌ keine API | Ohne TikTok-Prüfung („Audit“) **nur private Posts**. Token-Tausch braucht einen Server (Client Secret). Domain-Bestätigung nötig |
| **Instagram** | 🟡 Content Publishing API (nur Business-/Creator-Konto) | ✅ Insights: Reichweite, Aufrufe, Likes, Kommentare, Saves, Shares | ❌ keine API | Meta-App mit App Review. **Das Video muss unter einer öffentlichen URL liegen**, Meta holt es dort ab, deshalb braucht es Cloud-Speicher. Tageslimit an Posts |
| **Facebook-Seite** | ✅ Video API (Seiten-Token) | ✅ Page/Video Insights | ❌ | Meta-App + Review |

**Folgen:**

- Einnahmen von TikTok und Instagram gibt es **nicht** per Schnittstelle. Sie kommen über manuelle Eingabe oder CSV-Import, klar getrennt in geschätzt, bestätigt und erhalten.
- Wo die API ein Veröffentlichen nicht erlaubt, nutzt die App den ehrlichen Ersatzweg: exportieren, dann „Teilen“ an die Plattform-App mit vorbereitetem Text und Hashtags. Das gibt es heute schon im Posting-Planer.
- Passwörter werden nie gespeichert, nur Zugangs-Tokens aus dem OAuth-Ablauf. Am Server bleiben sie verschlüsselt, auf dem Gerät nur das Nötigste.

---

## 4. Download-, Konto- und Einrichtungsliste

Legende:

- **Integriert:** schon in der App, nichts zu tun.
- **Ich:** kann ich einbauen, ohne dass du etwas tust.
- **Du:** musst du selbst anlegen, kaufen oder herunterladen.

### 4.1 Schon integriert (nicht doppelt herunterladen)

| Komponente | Zweck | Lizenz | Lokal/Cloud |
|---|---|---|---|
| React 18, zustand, Dexie, fflate, mp4-muxer, TanStack Virtual, lucide-react | App-Gerüst, Datenbank, ZIP, MP4 | MIT/Apache | lokal |
| @ffmpeg/ffmpeg 0.12 (ffmpeg.wasm) | Export-Fallback, Formate | LGPL (Kern), Nutzung im Browser ok | lokal |
| @huggingface/transformers 3.8 + onnxruntime-web | Whisper-Untertitel, CLIP-Bild-KI, Upscaling | Apache-2.0; Modelle je eigene Lizenz | lokal (Modelle einmal laden) |
| @mediapipe/selfie_segmentation | Person freistellen | Apache-2.0 | lokal |
| @diffusionstudio/piper-wasm + Piper-Stimmen | Offline-Vorlesestimme | MIT; Stimmen je eigene Lizenz (im Download-Center angegeben) | lokal |
| Fontsource-Schriften (Anton, Bebas Neue, Montserrat, Oswald …) | Text | SIL OFL, kommerziell frei | lokal |
| Eigene Generatoren | Soundeffekte, Musik, LUTs, Masken, Sticker, Hintergründe | selbst erzeugt, frei nutzbar | lokal |
| Playwright (Test) | Browser-Tests | Apache-2.0 | Entwicklung |

### 4.2 Kostenlos, kann ich einbauen (deine Freigabe pro Etappe reicht)

| Komponente | Zweck | Link | Kosten | Lizenz / kommerziell | Lokal/Cloud | Wer |
|---|---|---|---|---|---|---|
| Opus-MT (Helsinki-NLP), z. B. `opus-mt-de-en`, `opus-mt-en-de` | Untertitel offline übersetzen | https://huggingface.co/Helsinki-NLP/opus-mt-de-en | 0 € | CC-BY-4.0, kommerziell ok mit Namensnennung | lokal, ~300 MB je Sprachrichtung als Download-Paket | Ich |
| WebLLM (MLC) | Lokales Sprachmodell für einen echten KI-Assistenten | https://github.com/mlc-ai/web-llm | 0 € | Apache-2.0 | lokal, braucht **WebGPU** in Safari ⚠️ erst prüfen, ob dein iPadOS es aktiviert hat | Ich |
| Qwen2.5-1.5B-Instruct (für WebLLM) | Sprachmodell (kann Deutsch, mittelmäßig) | https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct | 0 € | Apache-2.0 ⚠️ bei 3B/7B andere Lizenz, vor Einbau prüfen | lokal, ~1 GB Download | Ich |
| Google Fonts (Auswahl) | Mehr Schriften | https://fonts.google.com | 0 € | meist SIL OFL, je Schrift prüfen | lokal | Ich |
| Google Identity Services (Token-Modell) | YouTube-Anmeldung im Browser ohne Server | https://developers.google.com/identity/oauth2/web/guides/use-token-model | 0 € | Google-Nutzungsbedingungen | Cloud | Ich (Code), Du (Konto, siehe 4.3) |

### 4.3 Konten, die nur du anlegen kannst (erst wenn wir Social Connect bauen)

| Komponente | Zweck | Link | Kosten | Einrichtung (kurz) |
|---|---|---|---|---|
| Google Cloud-Projekt + YouTube Data API v3 + YouTube Analytics API | Hochladen, Statistik, YouTube-Einnahmen | https://console.cloud.google.com/ · Doku: https://developers.google.com/youtube/v3/guides/uploading_a_video und https://developers.google.com/youtube/analytics | 0 € (Kontingent) | Projekt anlegen → beide APIs aktivieren → OAuth-Zustimmungsbildschirm → Web-Client-ID mit `https://mailo1709.github.io` → mir die **Client-ID** geben (die ist nicht geheim). Für öffentliche Uploads: Prüfung durch Google beantragen |
| TikTok for Developers | Posten, Statistik | https://developers.tiktok.com/ · https://developers.tiktok.com/doc/content-posting-api-get-started · https://developers.tiktok.com/doc/display-api-overview | 0 € | App anlegen → Login Kit + Content Posting API + Display API → Domain bestätigen → für öffentliche Posts: Audit beantragen |
| Meta for Developers | Instagram + Facebook | https://developers.facebook.com/ · https://developers.facebook.com/docs/instagram-platform/content-publishing | 0 € | Instagram auf **Business- oder Creator-Konto** umstellen → Meta-App → Instagram API + Pages → App Review ⚠️ evtl. Unternehmensverifizierung |
| Cloudflare (Workers + R2) | Kleiner Server für Token-Tausch, öffentliche Video-URL für Instagram | https://developers.cloudflare.com/workers/ · Preise: https://developers.cloudflare.com/workers/platform/pricing/ · https://developers.cloudflare.com/r2/pricing/ | Gratis-Stufe (Workers ~100.000 Anfragen/Tag, R2 ~10 GB) ⚠️ Werte vor Einrichtung prüfen | Konto anlegen; den Server-Code schreibe ich, du trägst die Geheimnisse selbst in Cloudflare ein (nie im Chat) |
| Eigene Domain (optional) | Falls TikTok/Meta `github.io` nicht akzeptieren | z. B. https://www.cloudflare.com/products/registrar/ | ~10–15 €/Jahr ⚠️ je Endung | erst nötig, wenn eine Plattform es verlangt |

### 4.4 Optional, kostenpflichtig

| Komponente | Zweck | Link | Kosten | Bemerkung |
|---|---|---|---|---|
| Claude API (Anthropic) | Starke Cloud-KI für Skripte, Hooks, Auswertungen | https://www.anthropic.com/pricing | nutzungsabhängig (pro Token) | Braucht Internet. Der Schlüssel gehört auf den Server (Cloudflare), nicht in die App. Nur mit deiner Freigabe |
| Apple Developer Program | **Nur** falls du doch eine native App willst | https://developer.apple.com/programs/ | 99 USD/Jahr | Für die Web-App **nicht nötig** |

### 4.5 Medien, die du selbst holen musst (Lizenz je Datei)

Ich packe keine fremden Medienpakete in die App, weil die Lizenzen meist das Weiterverteilen verbieten. Du kannst sie aber selbst importieren; die App merkt sich Quelle und Lizenz.

| Quelle | Inhalt | Link | Kommerziell |
|---|---|---|---|
| Pixabay | Musik, Sounds, Videos | https://pixabay.com/service/license-summary/ | ja, Weiterverkauf der Datei selbst nein |
| Mixkit | Musik, Sounds, Videos | https://mixkit.co/license/ | je Kategorie verschieden, prüfen |
| YouTube Audio Library | Musik | https://studio.youtube.com (Audio-Mediathek) | ja, teils mit Namensnennung |
| Eigene `.cube`-LUTs | Looks | – | je Anbieter prüfen; viele „free LUTs“ haben unklare Lizenzen |

---

## 5. Kostenübersicht

| Ausbaustufe | Einmalig | Laufend |
|---|---|---|
| F1–F5, 8, T1, C1, C2 (alles offline) | 0 € | 0 € |
| S1 YouTube | 0 € | 0 € (im Kontingent) |
| S2 TikTok/Instagram/Facebook | 0 € (evtl. Domain 10–15 €/Jahr) | 0 € in der Gratis-Stufe von Cloudflare, darüber nutzungsabhängig ⚠️ |
| K1 KI lokal | 0 € | 0 € |
| K1 KI Cloud (Claude) | 0 € | nutzungsabhängig, nur nach Freigabe |

---

## 6. Bewertung der Zusatzideen (Teil 7)

| Idee | Bewertung |
|---|---|
| Brand Kit | **sinnvoll, klein**: Logo, Farben, Schriften zentral → in T1 |
| Thumbnail-Studio | **sinnvoll**: Standbild + Text-Vorlagen + Varianten → nach T1 |
| Script-to-Video | **gibt es schon** (Story Factory, Voiceover-Sync) |
| Voiceover-Studio | **gibt es schon** (Aufnahme-Studio, Teleprompter, Entrauschen) |
| Zusammenarbeit in Echtzeit | ❌ braucht dauerhaften Server und Konten; Projekt-Pakete (`.seacut`) zum Weitergeben gibt es schon |
| Lizenz-Manager | **sinnvoll, klein**: Quelle/Lizenz je Medium gibt es schon im Datenmodell → Übersicht + Prüfung vor Export |
| Copyright-Check | 🟡 nur anhand gespeicherter Lizenzangaben; ein Abgleich mit Content-ID ist nicht möglich |
| Automatisches Backup | 🟡 lokal + Projekt-Pakete vorhanden; Cloud-Backup nur mit Cloud-Speicher (S2) |
| Ideen-Datenbank | **sinnvoll** → C1 |
| A/B-Test | 🟡 Varianten bauen ja (Hook Lab); Messen nur über importierte Statistik |
| Kommentar-Verwaltung | 🟡 YouTube ja; TikTok kaum; Instagram mit Review → später |
| Community-Dashboard | über Statistik-Import (C2) bzw. APIs (S1/S2) |
| Sponsoring-Manager | **sinnvoll** → C1 (Kooperationen, Fristen, Dokumente lokal) |

**Weitere Vorschläge:**

- **Rechnungsnummern-Hinweis:** Das Einnahmenbuch wird ausdrücklich **keine** Buchhaltungssoftware (GoBD). Es gibt einen CSV-Export für deine Steuerberatung.
- **Plattform-Regelcheck vor dem Posten:** Länge, Format, Dateigröße je Plattform. Das ist eine Erweiterung des Projekt-Checks.

---

## 7. Ehrliche Grenzen auf einen Blick

- Keine native Swift-App: Ich schlage vor, die Web-Technik beizubehalten.
- Kein HDR-Export, ProRes nur langsam.
- Social-Media-Funktionen brauchen Internet, eigene Entwicklerkonten, teils einen kleinen Server und Prüfungen durch die Plattformen. Bis dahin sind Posts dort nur privat möglich.
- Keine Einnahmen-Daten von TikTok und Instagram per Schnittstelle, nur manuell oder per Import.
- Keine Statistiken ohne echte Datenquelle: Es werden nie Beispielzahlen als echte Werte angezeigt.
