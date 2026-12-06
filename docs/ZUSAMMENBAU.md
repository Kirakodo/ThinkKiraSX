# Zusammenbau

Das Kit kommt in Einzelteilen. Das Board sitzt schon im schwarzen Rahmen, das Antennenkabel ist schon an der SMA-Buchse.
Meshnology legt keine Anleitung bei. Die Schritte unten passen zu den Teilen im Kit (Stand Dezember 2026).

**Im Kit:**

![Teile des Kits, nummeriert](../images/kit-teile.png)

| Nr. | Teil | Wofür |
|---|---|---|
| 1 | Schwarzer Rahmen mit Board und SMA-Buchse | Vorderteil, Display und Tasten |
| 2 | Grüne Schale | Rückseite, nimmt den Akku auf |
| 3 | Schwarze Trennplatte mit Rillen | kommt zwischen Akku und Board |
| 4 | Akku 3,7 V, 3000 mAh, mit Stecker | Stromversorgung |
| 5 | 3 Schrauben | Gehäuse verschrauben |
| 6 | 3 Ringe | Unterlegring für die Antenne |
| 7 | Schraubendreher | Werkzeug |
| 8 | Antenne 868 MHz (SMA) | LoRa-Funk |
| 9 | Kabel, kleine Antenne (Heltec-Box), Stiftleisten | **nicht nötig** (Reserve, Stiftleisten nur zum Löten) |

> ⚠️ **Nie ohne LoRa-Antenne einschalten.** Senden ohne Antenne kann den Funkteil (bis 28 dBm) sofort zerstören.
> Deshalb die Antenne **zuerst** aufschrauben und erst dann den Akku einstecken oder USB anschließen.

![Aufbau von vorne nach hinten](../images/zusammenbau-aufbau.png)

![Schritt 1: Antenne zuerst](../images/zusammenbau-antenne.png)

1. **Antenne aufschrauben:** Einen Ring (6) auf die SMA-Buchse am Rahmen legen, dann die Antenne (8) aufschrauben,
   nur handfest. Die übrigen Ringe sind Ersatz.
2. **Kabel prüfen:** Das dünne Antennenkabel innen muss fest auf dem kleinen Stecker am Board sitzen und darf
   nicht geknickt sein. Nicht daran ziehen.

   ![Schritt 3: Akku anstecken](../images/zusammenbau-akku.png)

3. **Akku anstecken:** Akkustecker in die 2-polige Akku-Buchse auf der Rückseite des Boards stecken
   (kleine weiße Buchse). Vorher prüfen: rotes Kabel = Plus, passend zur Markierung am Board.
   Im Zweifel nicht einstecken. Das Display kann jetzt kurz angehen, das ist normal.
4. **Trennplatte auflegen:** Die schwarze Trennplatte (3) auf die Rückseite des Boards legen.
   Das Akkukabel seitlich vorbeiführen, nicht einklemmen.
5. **Akku auflegen:** Akku (4) auf die Trennplatte legen.
6. **Zusammensetzen:** Grüne Schale (2) aufsetzen und andrücken, bis alles bündig sitzt.
   Kein Kabel darf dazwischen hängen.
7. **Verschrauben:** Die 3 Schrauben (5) von der grünen Seite eindrehen. Nur leicht anziehen (Kunststoff).
8. **Test:** USB-C anstecken. Das Display oder die LED geht an, der Akku lädt über USB.

Tasten: **PRG** halten + **RST** kurz drücken = Download-Modus (siehe „Installieren“).
