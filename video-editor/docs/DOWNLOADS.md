# Download-Liste: Was einmal aus dem Internet geladen werden muss

Alles Weitere läuft offline. Am besten lädst du die Dateien zu Hause im WLAN, **vor** der Reise. Die Größen sind die tatsächlichen Dateigrößen der Pakete.

## KI-Modelle (in der App: Startseite → Download-Center)

| Name | Link (Quelle) | Größe | Wofür | Installation |
| --- | --- | --- | --- | --- |
| Untertitel-KI „Whisper tiny“ (8-bit) | https://huggingface.co/Xenova/whisper-tiny | ≈ 45 MB | Automatische Untertitel, Teleprompter- und Voiceover-Text erkennen | Download-Center → Untertitel-Modell → Laden. Ohne WLAN am iPad geht es auch so: am PC `npm run model` (Ordner `downloader`) ausführen, dann das ZIP im Download-Center unter „Aus ZIP“ übernehmen. |
| Vorlesestimme „Thorsten“ (Piper) | https://huggingface.co/rhasspy/piper-voices/tree/v1.0.0/de/de_DE/thorsten/medium | ≈ 63 MB | Deutsche Offline-Stimme für Skripte und die Story Factory (männlich, beste Qualität) | Download-Center → Vorlesestimme → Laden. Alternativ am PC `npm run model -- stimme`, dann das ZIP importieren. |
| Vorlesestimme „Kerstin“ / „Ramona“ | https://huggingface.co/rhasspy/piper-voices/tree/v1.0.0/de/de_DE | je ≈ 63 MB | Weibliche Offline-Stimmen | wie oben (`kerstin` bzw. `ramona`) |
| Vorlesestimme „Eva“ (klein) | https://huggingface.co/rhasspy/piper-voices/tree/v1.0.0/de/de_DE/eva_k/x_low | ≈ 21 MB | Spart Speicher, klingt etwas robotischer | wie oben (`eva`) |
| Bild-KI „CLIP“ (8-bit) | https://huggingface.co/Xenova/clip-vit-base-patch32 | ≈ 152 MB | Erkennt, was in Bildern und Videos zu sehen ist, und vergibt Stichwörter. Story Factory und Auto-Schnitt finden damit passendes Material. | Download-Center → Bild-KI → Laden, oder am PC `npm run model -- bildki` |

| Sprach-KI „Qwen2.5 1.5B Instruct“ (4-bit) | https://huggingface.co/onnx-community/Qwen2.5-1.5B-Instruct | ≈ 1,2 GB | Schreibt Titel, Beschreibung, Hashtags (Planer) und Skriptentwürfe (Ideen). Läuft nur mit **WebGPU + 16-bit-Shadern**, also iPadOS/Safari 26 oder aktuellem Chrome/Edge. Auf anderen Geräten zeigt die App ehrlich „nicht geeignet“. | Download-Center → Sprach-KI → Laden (danach offline) |

Lizenzen: Qwen2.5 steht unter Apache-2.0. Whisper und CLIP stehen unter MIT. Die Piper-Stimmen haben die Lizenz der jeweiligen Stimme; sie steht auf der Hugging-Face-Seite (Thorsten: CC0).

## Medien (lizenzfrei, auch für TikTok)

Geladen wird in der App unter **Download-Center**. Dafür brauchst du je einen kostenlosen Schlüssel von Pixabay und Freesound. Openverse braucht keinen. Jede Datei bekommt Quelle, Urheber und Lizenz gespeichert. Übernommen werden nur Lizenzen, die eine Nutzung in Videos erlauben (Pixabay-Lizenz, CC0, CC BY). Bei CC BY steht der Namensnachweis im Projekt-Check.

| Bereich | Pakete | Volle Menge | „50-GB-Plan“ | Quelle | Lizenz |
| --- | --- | --- | --- | --- | --- |
| Videos (Natur, Meer, Stadt, Drohne, Menschen, Doku, Architektur, Alltag …) | 20 | ≈ 170 GB | ≈ 25 GB | Pixabay | Pixabay-Lizenz (frei, auch kommerziell, ohne Namensnennung) |
| Bilder (Hintergründe, Texturen, Sticker, Overlays, Filmkorn, Licht …) | 15 | ≈ 17 GB | ≈ 14 GB | Pixabay, Openverse | Pixabay-Lizenz, CC0, CC BY |
| Musik (spannend, traurig, episch, chill, Horror, lustig, elektronisch) | 7 | ≈ 8 GB | ≈ 6 GB | Freesound, Openverse | CC0, CC BY |
| Sounds (Whoosh, Hit, Riser, Ambience, UI, Explosion …) | 13 | ≈ 3 GB | ≈ 5 GB | Freesound, Openverse | CC0, CC BY |
| **Zusammen** | 55 | **≈ 198 GB** | **≈ 49 GB** | | |

**Empfehlung:** Erst den 50-GB-Plan laden. Er reicht für die KI-Regie, die Material nach Art auswählt, z. B. „Natur, ruhig, Drohne“. Die volle Menge nur dann, wenn genug Speicher frei ist. Für große Mengen gibt es den PC-Downloader (Ordner `downloader`, `npm run download`). Er schreibt ZIP-Pakete, die du im Data Center importierst.

Es werden keine Medien erfunden: Was die App anzeigt, liegt wirklich auf deinem Gerät.

Ohne Internet erzeugt easyCut außerdem selbst:
- 816 Übergänge, 1.050 Hintergründe, 540 Looks
- Musik, Sounds und Sticker
- bewegte Overlays, darunter Lichtstrahlen, Nebel, Staub, Glühwürmchen, Filmbrand und Asche

Das geht unter Data Center → Erzeugen.

## Was nicht automatisch installiert werden kann
- **Native Begleit-App** (für Arbeiten direkt auf einer externen SSD): Dafür braucht man Xcode auf einem Mac und ein Apple-Entwicklerkonto (99 €/Jahr). Sie ist nicht Teil dieser Web-App. Siehe `docs/STATUS.md`, Abschnitt 3.
- **Sprach-KI auf älteren Geräten:** Ohne WebGPU mit 16-bit-Shadern läuft sie nicht (zu langsam bzw. Speichermangel). Die übrigen KI-Funktionen arbeiten dort weiter regelbasiert.
