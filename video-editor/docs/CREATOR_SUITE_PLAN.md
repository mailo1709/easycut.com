# Creator Suite – Bestandsanalyse und Entwicklungsplan

Stand: Dezember 2026. Dies ist der Plan, noch keine Umsetzung. Er wurde ehrlich am vorhandenen Code geprüft.

## Wichtige Vorbemerkung: Was die App technisch ist

easyCut ist **keine native iPad-App (Swift)**, sondern eine **Web-App (PWA)**, die in Safari läuft. Daraus folgt:

- **Core ML und Vision (Apple) sind nicht nutzbar.** Für KI-Aufgaben stehen nur WebGL/WebGPU, WebAssembly und ONNX-Modelle im Browser zur Verfügung. Bereits im Einsatz sind:
  - Whisper für Untertitel
  - Freistellen von Personen
  - CLIP-Bild-KI
  - Piper für die Vorlesestimme
- **Dynamisch ausführbarer Code aus einem „Marketplace“** ist auf iPadOS für native Apps verboten. Für eine Web-App ist er ein Sicherheitsrisiko. Erweiterungen sind deshalb nur als **Datenpakete** möglich, nicht als Programmcode. Beispiele: LUTs, Schriften, Sounds, Vorlagen, Presets, Modelle.
- **Externe SSDs** sind nur über „Teilen → In Dateien sichern“ und ZIP-Import nutzbar (siehe `STATUS.md`).
- **Ein großes Sprachmodell lokal** (z. B. für frei formulierte Anweisungen) bräuchte 1–4 GB und WebGPU. Auf dem iPad ist das möglich, aber langsam. Auf dem iPhone ist es instabil. Die vorhandene Lösung ist regelbasiert: Deutsch, 0 MB, sofort.

Mit einem Umbau auf eine native App wären Core ML, Vision und der direkte SSD-Zugriff möglich. Das wäre aber ein **Neubau**, und du hast ausdrücklich gesagt, dass die App nicht neu gebaut werden soll. Dafür bräuchte es außerdem einen Mac mit Xcode und ein Apple-Entwicklerkonto.

## Phase A – Was schon da ist (Wiederverwendung statt Neubau)

| Baustein im Code | Was er kann | Nutzen für |
| --- | --- | --- |
| `ai/analyze.ts`, `library/ai/analysis.ts` | Bildproben, Bewegung, Szenenwechsel, Stille. Ergebnisse werden **zwischengespeichert**. | 01, 02, 05, 13 |
| `ai/director.ts`, `store/directorActions.ts` | Auto-Schnitt auf Ziellänge, Stile, Takt, Zooms, Musik, SFX. Erzeugt nur neue Clips. | 01, 04, 13 |
| `ai/commands.ts`, `store/commandActions.ts` | Deutsche Anweisungen, regelbasiert, ohne Internet | 01, 11 |
| `store/assistActions.ts` | Vorschläge mit Haken. Jede Änderung ist ein normaler Rückgängig-Schritt. | 08, 11, 12 |
| `vision/clipModel.ts`, `vision/tagger.ts` | CLIP-Bild-KI (Download-Paket): Bilder mit Text beschreiben bzw. vergleichen | 02 |
| `library/search.ts`, `library/duplicates.ts` | Schnelle Suche über Stichwörter und Indizes, Duplikate per SHA-256 | 02, 08 |
| `library/bpm.ts`, Beat-Sync | Tempo, Beats | 05 |
| Whisper (`subtitles/`) | Gesprochenes erkennen, mit Wortzeiten | 01, 04, 13 |
| Freistellen, Masken, Tracking | Person freistellen, Bewegung verfolgen | 03, 09 |
| `library/projectCheck.ts`, `storageReport.ts` | Fehlende Medien, Speicher | 08 |
| `components/editor/formatMath.ts`, Export-Profile | Freies Format, Füllen/Ganz zeigen, Profile | 09 |
| Teleprompter, Kamera-Studio | Takes, Szenenliste aufgenommen/fehlt, Pegel/Clipping | 07 |
| Vorlagen, Presets, eigene Animationen | Speichern von Stilen | 06 |
| Generatoren und Download-Center | Pakete installieren und löschen | 10 |

**Schwächen, die heute schon bekannt sind:**
- Die Analyse sieht nur Helligkeit, Farbe, Bewegung und Ton. **Objekte und Personen werden nur mit dem CLIP-Paket erkannt.**
- Es gibt keine gemeinsame „AI Engine“-Schicht. Jede Funktion ruft ihre Analyse selbst auf (der Cache ist aber gemeinsam).
- Anweisungen verstehen nur bekannte Satzmuster.

## Phase B – Machbarkeit der 13 Funktionen

Legende: **Offline** = ✅ / 🟡 (nur nach einmaligem Modell-Download). **Kosten** = laufende Kosten (keine Cloud → 0 €). **Aufwand** = S / M / L / XL.

| # | Funktion | Machbar im Browser | Aufwand | Offline | Mehrwert | Bemerkung |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | AI Director | ✅ größtenteils vorhanden | M | ✅ | hoch | Fehlt noch: „beste Takes“ über Whisper-Text, Hook am Anfang / Überraschung am Ende, Ergebnis immer als **neue Projektversion** statt Überschreiben |
| 02 | Smart Asset Finder | 🟡 | M | 🟡 CLIP (~90 MB) | sehr hoch | Satzsuche per CLIP-Text-Bild-Vergleich, ähnliche Aufnahmen, gemeinsamer Index. „Nacht + Regen + Autos“ ist mit CLIP realistisch. Personen werden **nicht** per Gesicht identifiziert. |
| 11 | Timeline Copilot | ✅ | M | ✅ | sehr hoch | Vorhandene Anweisungen ausbauen: **Vorschau als Liste der Änderungen, auf Spuren beschränken, Bestätigen, ein Rückgängig-Schritt, „zweite Version“ = Kopie des Projekts** |
| 06 | Creator Memory | ✅ | S–M | ✅ | hoch | Zählt, welche Untertitelstile, Schriften, Übergänge usw. benutzt werden. Bei neuen Projekten gibt es Vorschläge. Eigene Seite zum Ansehen und Löschen. |
| 05 | Audio DNA | ✅ | M | ✅ | hoch | Vorhanden: Beats und BPM. Neu: Lautstärkeverlauf → Drops, Aufbau, Abschnitte; Musik an Abschnittsgrenzen kürzen (das Original bleibt). Schnitte auf Beats gibt es schon. |
| 08 | Project Doctor | ✅ | S–M | ✅ | hoch | Bündelt die vorhandenen Prüfungen, dazu Clipping, fps-Mischung, Lücken, Exportgrenzen. Reparatur nur nach Freigabe. |
| 09 | Multi-Format Factory | ✅ | M–L | ✅ | hoch | Fehlt noch: **Bildausschnitt je Format folgt der Person** (Freistellmaske bzw. Tracking), Texte in sichere Zonen, Batch-Export mehrerer Formate nacheinander |
| 12 | Editing Simulator | ✅ | S–M | ✅ | mittel | Vorschau klein, ohne Ton, mit Plattform-Rand. Prüft Textgröße, Kontrast, Lautheit und Bitrate. Bericht mit Vorschlägen. |
| 13 | Content Repurposing | ✅ | M | ✅ | hoch | Nutzt Director und Whisper: Highlights nach Sprache, Bewegung und Lautstärke, Teaser, Zitatgrafik aus Untertitelsätzen |
| 04 | Viral Hook Lab | ✅ | M | ✅ | mittel | 3–5 Varianten des Anfangs als eigene Projektversionen, Vergleich nebeneinander, Varianten-Export. Performance-Daten nur als **CSV-Import** (TikTok-Statistik). Keine Versprechen. |
| 07 | Live Edit Companion | 🟡 | M | ✅ | mittel | Schärfe (Kantenmaß), Belichtung (Histogramm) und Pegel/Clipping in der Live-Vorschau sind möglich. Teleprompter-Szenenliste und Takes gibt es schon. Manuelle Kamerasteuerung ist in Safari ⛔. |
| 03 | Scene Rebuilder | 🟡 | XL | 🟡 | mittel | Freistellen und Hintergrund tauschen gibt es schon. Himmel tauschen ist machbar (Himmelsmaske). **Objekte entfernen und Bild erweitern** bräuchten Inpainting-Modelle (≥ 200 MB, auf dem iPad sehr langsam, bei Video kaum stabil). Machbar wären nur einzelne Bilder, als Experiment. |
| 10 | Marketplace | 🟡 | M | ✅ | mittel | Nur als **Datenpakete** (siehe oben) mit Version, Kompatibilität, Installieren, Aktualisieren, Deinstallieren und eigenen `.ecpack`-Paketen. Kein Online-Shop ohne Server. |

## Phase C – Architektur (gemeinsame Bausteine)

1. **`ai/engine.ts` – gemeinsame KI-Schicht**
   - Eine Funktion `analyzeAsset(id, needs[])` liefert Bild-, Ton-, Sprach- und CLIP-Ergebnisse.
   - Jede Datei wird **einmal** analysiert. Das Ergebnis kommt in die Datenbank-Tabelle `analysis`, versioniert.
   - Es gibt eine Warteschlange mit Fortschritt, Abbrechen und Fortsetzen nach Neustart.
   - Die Qualität ist einstellbar: schnell / gründlich.
2. **Model Manager**
   - Baut auf dem vorhandenen Download-Center auf (Whisper, CLIP, Piper, Freistellen).
   - Neu ist eine Kompatibilitätsprüfung: WebGPU, freier Speicher, Gerät.
3. **Änderungs-Plan (`EditPlan`)**
   - Director, Copilot, Doctor, Hook Lab und Repurposing liefern alle eine **Liste geplanter Änderungen**. Diese Liste wird angezeigt, kann auf Spuren eingeschränkt und bestätigt werden.
   - Danach wird sie als **ein** Rückgängig-Schritt angewendet oder als **neue Projektversion** gespeichert.
   - Bestehende Projekte werden nie stillschweigend überschrieben.
4. **Creator Memory**
   - Neue Tabelle `prefs` mit Zählern und Einstellungen. Sie wird nur lokal gespeichert, ist abschaltbar und löschbar.
5. **Datenbank**
   - Dexie-Version +1 mit den Tabellen `analysis`, `prefs` und `packs` (Versionen).
   - Die Migration ist rein additiv, vorhandene Daten bleiben unverändert.
6. **UI**
   - Keine neuen Menü-Ebenen. Alles kommt in das vorhandene **KI-Studio** (Tabs) und die **Befehlspalette** (⌘K, Magic Keyboard).
   - Ein Fortschrittsbalken für KI-Aufgaben steht in der Kopfzeile.
7. **Tests**
   - Unit-Tests für jede Rechenlogik (Plan, Memory, Audio-Abschnitte, Format-Ausschnitt).
   - Ein e2e-Schritt je Funktion im vorhandenen Browser-Test.

**Cloud:** Optional ist das nur später sinnvoll, z. B. für frei formulierte Anweisungen über eine Sprach-API. Dann gäbe es eine Kostenanzeige und einen eigenen API-Schlüssel. Standard bleibt: **alles lokal, 0 €.**

## Phase D – Reihenfolge

| Schritt | Inhalt | Grund |
| --- | --- | --- |
| 1 | Gemeinsame KI-Schicht + EditPlan (Vorschau / Bestätigen / Undo / neue Version) | Alles Weitere baut darauf auf |
| 2 | **Timeline Copilot** | Größter Alltagsnutzen, Grundlage ist schon da |
| 3 | **AI Director 2** (beste Takes, Hook, Ende, Textanweisung, neue Version) | Nutzt 1 und 2 |
| 4 | **Smart Asset Finder** (CLIP-Satzsuche, ähnliche Aufnahmen, Timeline-Drag) | Gemeinsamer Index aus 1 |
| 5 | **Creator Memory** | Klein, fließt danach in alles ein |
| 6 | **Audio DNA** | Wird von Director, Hook Lab und Repurposing genutzt |
| 7 | **Project Doctor** + Editing Simulator | Fast nur Bündelung vorhandener Prüfungen |
| 8 | **Multi-Format Factory** | Braucht Tracking bzw. Freistellung |
| 9 | Repurposing, Hook Lab | Kombinieren 3, 6 und 8 |
| 10 | Live Companion, Marketplace (Datenpakete) | Unabhängig |
| 11 | Scene Rebuilder: Himmel tauschen; Objekt entfernen nur als Bild-Experiment | Größtes Risiko, kleinster Ertrag |

## Grobe Größenordnung

- **Schritte 1–7:** etwa 4–6 Arbeitsetappen im bisherigen Umfang.
- **Schritte 8–11:** noch einmal etwa 4–5.
- Jede Etappe endet mit Build, Tests (Unit + Browser-Test Handy/Tablet), einem Update dieser Datei und deinem „Ja, merge“.

## Fortschritt

- **Schritt 1 erledigt (Grundlage):** Änderungen aus „Anweisungen“ und „Assistent“ erscheinen zuerst als **Vorschau**. Die Vorschau bietet:
  - Vorher/Nachher umschalten und abspielen
  - eine Liste „Was ändert sich?“
  - Spuren abwählen
  - Übernehmen (= ein ↶-Schritt), **Als neue Version** (neues Projekt, das aktuelle bleibt unverändert) oder Verwerfen
  - Bedienung per Tastatur: Enter, Esc, Tab, Leertaste

  Während die Vorschau offen ist, wird nichts automatisch gespeichert. Die Timeline ist in dieser Zeit gesperrt.
  Code: `ai/editPlan.ts` (getestet), `store/planActions.ts`, `components/ai/PlanBar.tsx`.
  Der Auto-Schnitt (KI-Regie) bekommt die Vorschau erst in Schritt 3.
- **Schritt 2 erledigt (Timeline Copilot):** Unter „💬 Anweisungen“ gibt es jetzt diese neuen Anweisungen. Alle erscheinen erst als Vorschau.
  - „Kürze die ersten / letzten N Sekunden“: schneidet auf allen Spuren, der Rest rückt nach.
  - „den zweiten / letzten Übergang weicher / knackiger / entfernen“
  - „Untertitel etwas / deutlich nach oben / unten“
  - „Entferne alle längeren Pausen“: Stille über 0,7 s im Voiceover, sonst im Originalton.
  - „Diese Szene dynamischer / ruhiger“: gemeint ist die ausgewählte Szene bzw. die Szene am Abspielkopf.
  - „Zweite Version mit …“: „Als neue Version“ ist dann vorausgewählt.
  - „nur die Musik / Video / Text …“: Nur diese Spur ist vorausgewählt.

  Code: `ai/copilot.ts` (getestet), Erweiterungen in `ai/commands.ts` und `store/commandActions.ts`.

  Grenze: Die Anweisungen werden über feste Satzmuster erkannt, ohne Sprachmodell. Frei formulierte Sätze außerhalb dieser Muster werden nicht verstanden. Die App sagt dann „Nicht verstanden“.
- **Schritt 3 erledigt (KI-Schnittregisseur 2):**
  - **Wunsch in eigenen Worten:** Ein Satz wie „Dynamisches 45-Sekunden-TikTok mit spannendem Einstieg und überraschendem Ende“ wird erkannt. Länge, Stil, Einstieg, Ende, Musik-Stimmung, ohne Zooms/Übergänge/Effekte und Titel werden übernommen. Was erkannt wurde, wird angezeigt.
  - **Spannender Einstieg:** Die stärkste Szene kommt kurz und mit Zoom-Stoß an den Anfang.
  - **Überraschendes Ende:** Eine starke Szene aus einem anderen Medium wird aufgespart und kommt mit Blitz-Übergang an den Schluss.
  - Auch der Auto-Schnitt zeigt das Ergebnis jetzt erst als **Vorschau**.

  Code: `ai/brief.ts`, `arrange()` in `ai/director.ts`, beides getestet.

  Grenze: „Beste Takes“ werden weiterhin nach Bildqualität gewählt (Schärfe, Belichtung, Bewegung, kein Wackeln), nicht nach dem gesprochenen Inhalt. Das kommt mit der gemeinsamen Medienanalyse (Whisper-Text je Clip) in Schritt 4.
- **Schritt 4 erledigt (Smart Asset Finder), im KI-Studio unter „🔎 Medien finden“:**
  - **Medien analysieren:** Die Bild-KI (CLIP, offline) sieht sich jedes eigene Bild bzw. Video einmal an, bei Videos 3 Stellen. Sie merkt sich dabei einen Fingerabdruck aus 512 Zahlen in der Datenbank-Tabelle `embeds`.
    - Die Analyse lässt sich pausieren und läuft später dort weiter, wo sie aufgehört hat.
    - Selbst erzeugte Pakete werden ausgelassen.
  - **Satzsuche auf Deutsch:** z. B. „Autos bei Nacht mit Regen“.
    - Ein eingebautes Wörterbuch (~300 Wörter) übersetzt die Suche ins Englische, weil die Bild-KI nur Englisch versteht.
    - Unbekannte Wörter werden angezeigt und unverändert weitergegeben.
    - Die Treffer sind nach Passung sortiert.
  - **Ähnliche Aufnahmen:** Funktioniert für jeden Treffer und für den ausgewählten Timeline-Clip.
  - **+ Timeline:** Legt ein Medium mit einem Tipp in die Timeline.

  Code: `ai/semantic.ts` (getestet), `vision/finder.ts`, Erweiterung von `vision/clip.worker.ts`, `components/ai/FinderTab.tsx`.

  **Ehrliche Grenzen:**
  - In der Testumgebung gibt es kein Bild-KI-Modell, weil der Download dort gesperrt ist. Getestet sind Übersetzung, Rangliste, „Ähnliche“, „+ Timeline“ und der Hinweis ohne Modell, alles mit simulierten Fingerabdrücken.
  - Ob die echte Bild-KI die Fingerabdrücke richtig liefert, ist hier nicht getestet. Sie nutzt dieselben Modelldateien wie die schon vorhandene Verschlagwortung. Ein Test auf dem iPad mit geladener Bild-KI steht noch aus.
  - Keine Gesichtserkennung, keine Suche im Ton/Gesprochenen.
  - Auf dem iPad dauert die Analyse etwa 0,5–1 s je Bild bzw. Video.
- **Schritt 5 erledigt (Creator Memory), im KI-Studio unter „🧠 Mein Stil“:**
  - **Lernen:** Beim Speichern merkt sich easyCut je Projekt, was es enthält:
    - Untertitel-Look
    - Schriften
    - Übergänge
    - Musik-Stimmungen
    - Filter, LUTs, Effekte
    - Formate
    - Schnitt-Stil der KI-Regie
    - Anteil an Zooms
  - Daten: Tabelle `memory`, nur auf dem Gerät. Jedes Projekt zählt einmal; wird es erneut gespeichert, ersetzt der neue Stand den alten.
  - **Ansehen und verwalten:**
    - Die Top 3 je Bereich werden angezeigt.
    - Mit ✕ lässt sich ein einzelner Eintrag vergessen; er bleibt dauerhaft vergessen.
    - „Alles löschen“ entfernt alles Gelernte.
    - Das Gedächtnis lässt sich ausschalten.
    - „Aus allen Projekten lernen“ geht alle vorhandenen Projekte einmal durch.
  - **Vorschlagen:** Die KI-Regie startet in Projekten ohne eigene KI-Einstellungen mit deinem häufigsten Stil und deiner häufigsten Musikstimmung und zeigt das an.
  - **Anwenden:** „Meinen Stil auf dieses Projekt anwenden“ übernimmt Untertitel-Look, Lieblingsschrift und Lieblingsübergang, mit Vorschau.

  Code: `ai/memory.ts` (getestet), `store/memoryActions.ts`, `components/ai/MemoryTab.tsx`.

  Grenze: Gelernt wird aus dem Projektinhalt, nicht aus jedem einzelnen Tipp. Eigene Arbeitsabläufe werden nicht aufgezeichnet.
- **Schritt 6 erledigt (Audio DNA), im Clip-Menü eines Musik-Clips unter „KI“ → „🧬 Musik-Analyse“:**
  - **Song analysieren:** Aus dem Lautstärkeverlauf (10 Werte/s) und dem vorhandenen Beat-Raster entstehen Abschnitte auf Taktgrenzen:
    - Intro, Strophe, Aufbau, Drop, Refrain, Ruhig, Outro
    - Ein **Drop** ist ein Abschnitt, der deutlich lauter einsetzt als die Takte davor.
    - Ein **Aufbau** ist der Abschnitt davor, wenn er ansteigt.
    - Angezeigt als farbiger Streifen; der weiße Rahmen zeigt, welcher Teil des Songs gerade spielt.
  - **Musik kürzen** auf 15 s, 30 s, 60 s oder auf die Länge des Videos: Der Ausschnitt beginnt auf einem Takt bzw. Abschnittsanfang, enthält wenn möglich den Drop im ersten Drittel und endet auf einem Takt. Endet er nicht an einem Abschnittsende, wird ausgeblendet. Die Musikdatei bleibt unverändert, es ändern sich nur Startpunkt und Länge des Clips.
  - **Schnitte zur Musik:** Die Clips der Hauptspur werden auf Schnittpunkte gelegt, im Drop/Refrain alle 2 Beats, in der Strophe jeden Takt, in ruhigen Teilen alle 2 Takte.
  - **Effekte am Drop:** Riser endet genau am Drop, Treffer auf dem Drop, Whoosh an anderen Abschnittswechseln. Es werden nur Effekte benutzt, die schon in der Mediathek liegen; fehlen sie, sagt die App das.
  - Alles erscheint zuerst als **Vorschau** (übernehmen, als neue Version oder verwerfen).

  Code: `ai/audioDna.ts` (getestet), `store/audioDnaActions.ts`, `MusicDnaRow` in `components/inspector/AiSections.tsx`.

  **Ehrliche Grenzen:** Die Erkennung arbeitet nur mit der Lautstärke, nicht mit Melodie oder Gesang. Bei sehr gleichmäßigen Songs (z. B. Lo-Fi) gibt es oft nur einen Abschnitt und keinen Drop. Ein Refrain wird an der Lautstärke erkannt, nicht daran, dass er sich wiederholt.
- **Schritt 7 erledigt (Project Doctor + Editing Simulator), im KI-Studio unter „🩺 Projekt-Check“:**
  - **Prüfen** mit Punktzahl (0–100), sortiert nach ⛔ Fehler, ⚠️ Warnung, 💡 Tipp:
    - fehlende Dateien, leeres Projekt, keine Hauptspur
    - schwarze Lücken, winzige Clip-Reste (< 0,15 s)
    - Clips, die länger sind als ihre Datei (Standbild/Stille am Ende)
    - Ton, der nach dem letzten Bild weiterläuft
    - Text zu klein fürs Handy, Text unter der TikTok-Oberfläche (nur Hochformat), Text zu kurz zum Lesen (0,25 s pro Wort + 0,3 s), Text ohne Rand/Schatten
    - übersteuerter Ton (Spitze über −0,5 dBFS) und Lautheit abseits von −14 LUFS (gemessen wie beim Export)
    - Länge (über 10 min / über 90 s / unter 3 s), Auflösung über 4K, ungerade Bildgröße
  - **Reparieren:** je Befund oder „Alles reparieren“, immer erst als Vorschau.
  - **Editing Simulator:** „TikTok-Rand in der Vorschau zeigen“ blendet ein, wo Knöpfe, Beschreibung und Reiter das Video verdecken. Wird nicht exportiert.

  Code: `ai/doctor.ts` (getestet), `components/ai/DoctorTab.tsx`, Einblendung in `components/Preview.tsx`.

  **Ehrliche Grenzen:** Die TikTok-Ränder sind Näherungswerte; die App-Oberfläche ändert sich je nach Gerät und Version. Kontrast wird nur an Rand/Schatten/Hintergrund erkannt, nicht am tatsächlichen Bild darunter. Ob ein Video „gut ankommt“, wird nicht vorhergesagt.

---

## Umsetzungsstand (Dezember 2026)

**Umgesetzt:**
- **Timeline und Design**
  - Gedämpfte Spurfarben und ein ruhiger Spurkopf mit echten Symbolen (Sperren, Ausblenden, Stumm).
  - Spurhöhe S, M oder L.
  - Einrasten an/aus (Shift+S).
  - Lücken-Knöpfe schließen Lücken.
  - Clips am Anfang ausrichten oder aneinanderreihen.
  - Marker beschriften.
- **Farbkreise**
  - Ziehen am Puck ist relativ und springt nicht unter den Finger.
  - Feinmodus.
  - Doppeltipp setzt nur bei ruhigem Tippen zurück.
  - Die Shader-Berechnung (Lift/Gamma/Gain) wurde geprüft. Der Test misst die Bildänderung.
- **Audio-Restaurierung**
  - Spektrales Entrauschen, Wind-Filter, Hall-Reduktion, De-Clipping und Übersteuerungs-Prüfung.
  - Das Original bleibt erhalten.
- **Sicherheitsbereiche** für TikTok, Instagram und YouTube Shorts, umschaltbar in der Vorschau.
- **iPhone-Medieninfo** beim Import: fps, Codec (ProRes-Varianten), HDR (HLG/PQ), Dolby Vision, Gerät und Objektiv aus den Metadaten.
- **Vorschauqualität** 360p bis 1080p umschaltbar. Der Export bleibt in voller Qualität.
- **Szenen-Format pro Clip**
  - Eigenes Seitenverhältnis (16:9, 9:16, 1:1, 4:5, Kino) mit Unschärfe-, Farb- oder Projekt-Hintergrund.
  - Nicht-destruktiv und jederzeit umstellbar.
  - Gilt in Vorschau und Export.
- **Lokale Sprach-KI** (Qwen2.5 1.5B) für Titel, Beschreibung, Hashtags und Skriptentwürfe, mit Live-Text und Stopp-Knopf.
- **Download-Katalog** auf ≈ 198 GB (voll) bzw. ≈ 49 GB (Plan) erweitert, siehe `DOWNLOADS.md`.

**Ehrliche Grenzen:**
- Die Sprach-KI braucht WebGPU mit shader-f16 (iPadOS 26). Auf anderen Geräten gibt es eine klare Meldung und keinen Fake-Text.
- Apple Log wird nur **vermutet** (ProRes + BT.2020 ohne HDR-Kennung). Safari liefert das Log-Profil nicht sicher.
- Der Export ist SDR (8-bit). HDR und Dolby Vision werden beim Export zu SDR.
- Eine Exportdatei hat immer ein Format. Szenen mit anderem Seitenverhältnis werden darin eingerahmt, nicht als eigene Auflösung gespeichert.
- Die Sicherheitsbereiche sind Richtwerte. Die Plattformen ändern ihre Oberflächen.

### Video aus einem Satz (KI-Regie + Sprach-KI)
- **Wo:** KI-Regie → „Video aus einem Satz“ oder Story Factory → Schritt 1.
- **Eingabe:** Auftrag, Material-Wunsch (z. B. „Natur, Drohne“) und Länge.
- **Ablauf:**
  1. Die Sprach-KI schreibt Titel, Stimmung und Szenen mit Bild-Suchwörtern (`ai/autoVideo.ts`).
  2. Die App sucht dazu Material in der eigenen Mediathek.
  3. Wenn „gleich fertig schneiden“ an ist, produziert die Story Factory automatisch mit Vorlesestimme, Untertiteln, Musik und Sounds.
- **Hinweise im Ergebnis:**
  - Szenen ohne passendes Material landen in der „Material-Liste“, das ist die Download-Empfehlung.
  - Behauptungen und Zahlen werden wie bisher als „Quelle fehlt“ markiert.
- **Grenze:** Die Sprach-KI braucht WebGPU mit shader-f16 (iPadOS 26). Ohne sie bleibt der bisherige Weg: Skript selbst schreiben, der Rest läuft automatisch.

### Robuster Speicher, Geräte-Check, „Andere Version“
- **Speicher-Ausweich:** Beim ersten Schreiben prüft die App kurz (8 s), ob der Datei-Speicher (OPFS) antwortet. Wenn nicht, gehen Medien, Importe und KI-Modelle in die App-Datenbank (IndexedDB; Modelle in 32-MB-Teilen). Hängt der Speicher mitten im Schreiben, endet der Auftrag nach einem Zeitlimit mit Fehler, statt ewig bei 0 % zu stehen; der nächste Versuch nutzt die Datenbank. Test: `OPFS_HANG=1 node tests/models-e2e.mjs`.
- **Geräte-Check** (Download-Center): misst Datei-Speicher, freien Platz, „dauerhaft speichern“, Internet, Grafikchip für die Sprach-KI, Video-Export und App-Installation – nur echte Messwerte.
- **Andere Version** (Video aus einem Satz): gleicher Auftrag, die Sprach-KI würfelt eine neue Fassung (Sampling statt fester Antwort, mit Hinweis auf die vorige). Ersetzt die vorige Produktion im Projekt; ↶ holt sie zurück. Der Auftrag bleibt für die Sitzung gemerkt.

### Updates kommen sicher an
- `version.json` (nicht vorab gecacht) zeigt, welche Version online liegt.
- **Einstellungen → App-Version → „Nach Update suchen“** vergleicht Gerät und online, stößt den Service Worker an und bietet „Jetzt aktualisieren“ bzw., wenn das Update nicht ankommt, **„Neu installieren“** (entfernt nur Service Worker + App-Cache und lädt frisch; Projekte, Medien, Stimmen und KI-Modelle bleiben).
- Liegt direkt nach dem Öffnen (Startseite, ≤ 20 s) eine neue Version bereit, wird sie automatisch aktiviert.
- Test: `node tests/update-e2e.mjs`.

### Griffe in der Vorschau + Keyframe-Leiste
- Bild/Video/Overlay auswählen → in der Vorschau erscheint ein Rahmen: **Ecken ziehen = Größe** (rastet bei 100 % ein), **↻ = Drehen** (rastet bei 0°/90° ein), **Mitte ziehen = Verschieben** (wie bisher).
- **✂︎ Zuschneiden**: Kanten-Griffe schneiden links/rechts/oben/unten ab (gleiche Werte wie Bearbeiten → Zuschneiden).
- **Keyframe-Leiste** unten im Bild: ◆ setzen/aktualisieren (neue Punkte mit weicher Kurve), ◀ ▶ zum vorigen/nächsten Punkt springen, ✕ löschen. Sobald ein Punkt existiert, setzt jedes Ziehen am Abspielkopf automatisch einen weiteren → Animation.
- Griffe bleiben immer im sichtbaren Bild (auch bei bildfüllenden Clips); in der schmalen Hochformat-Vorschau zeigt die Leiste nur Symbole.
