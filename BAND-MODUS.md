# Band-Modus: alle lesen mit

Ein Gerät spielt die Musik. Bis zu drei weitere Geräte zeigen dazu den Text, die Akkorde und die Liedteile an. Alle bleiben an derselben Stelle wie das spielende Gerät, auch beim Vorspulen, beim Pausieren und beim nächsten Titel. Die mitlesenden Geräte machen keinen Ton.

## Was man braucht

- Alle Geräte sind im **selben WLAN**, also nicht im Gastnetz.
- Auf jedem Gerät ist der Player geöffnet und die **Titel sind geladen** (Knopf „Schlagerparty-Titel laden“).
- Ein Gerät spielt, z. B. Laptop oder Tablet. Die anderen lesen mit, z. B. Handy oder Tablet.

## Einmal vorher einrichten

Beim ersten Verbinden fragt das Handy nach zwei Dingen. Bitte beides **erlauben**:

1. **Kamera:** Die Kamera bleibt aus, es wird nichts gefilmt. Mehr dazu unten unter „Warum fragt das Handy nach der Kamera?“.
2. **Lokales Netzwerk** (Android: „Lokales Netzwerk“ oder „Geräte in der Nähe“, iPhone: „Geräte im lokalen Netzwerk“). Ohne diese Erlaubnis darf der Browser die anderen Geräte im WLAN nicht ansprechen.

Hast du aus Versehen „Nicht erlauben“ getippt, geht es so:
- **Android:** Einstellungen → Apps → Chrome → Berechtigungen → Kamera und Lokales Netzwerk erlauben.
- **iPhone:** Einstellungen → Safari → Kamera erlauben. Falls Safari unter Einstellungen → Datenschutz & Sicherheit → Lokales Netzwerk aufgeführt ist, dort einschalten.

## Verbinden mit Internet (einfachster Weg)

1. Auf dem **spielenden Gerät**: Knopf **„Band“** → **„Dieses Gerät spielt“**. Es erscheint ein vierstelliger Code, z. B. **2157**.
2. Auf jedem **mitlesenden Gerät**: Knopf **„Band“** → Code eingeben → **„Mitlesen“**.
3. Fertig. Oben steht dann „Band: liest mit“, auf dem spielenden Gerät „Band: spielt (1 lesen mit)“.

Der Code bleibt gleich. Wird die Seite neu geladen oder bricht die Verbindung kurz ab, finden sich die Geräte nach ein paar Sekunden von selbst wieder.

## Verbinden ohne Internet (mit QR-Code)

Hat das WLAN kein Internet, verbinden sich die Geräte über QR-Codes. Das geht für jedes mitlesende Gerät einzeln:

1. **Spielendes Gerät:** „Band“ → „Dieses Gerät spielt“ → **„Gerät per QR-Code verbinden“**. Ein QR-Code erscheint.
2. **Mitlesendes Gerät:** „Band“ → **„Ohne Internet: QR-Code scannen“** und den Code vom spielenden Gerät scannen. Danach zeigt es selbst einen QR-Code.
3. **Spielendes Gerät:** **„Weiter: Antwort scannen“** und den Code vom mitlesenden Gerät scannen.
4. Fertig. Für das nächste Gerät wieder bei Schritt 1 anfangen.

Bricht so eine Verbindung ab, muss man die Codes neu tauschen.

## Während des Auftritts

- **Bedienen:** Nur das spielende Gerät bedient alles, also Titel, Start, Pause, Springen, Tempo und Tonart.
- **Was Mitleser einstellen können:** „Eigenen Text zeigen“ und „Akkorde ausblenden“. Das gilt nur für das eigene Gerät.
- **Akkorde:** Wird auf dem spielenden Gerät transponiert, zeigen alle die neuen Akkorde.
- **Bildschirm:** Er bleibt im Band-Modus an.
- **Ende:** „Band“ → „Band-Modus beenden“.

## Wie funktioniert das? (ganz einfach erklärt)

**Kennenlernen über einen Briefkasten.** Damit sich die Geräte finden, legt das spielende Gerät einen Briefkasten mit dem vierstelligen Code auf unserem eigenen Server an. Das mitlesende Gerät wirft dort einen Zettel ein: „Ich will mitlesen.“ Das spielende Gerät antwortet: „So erreichst du mich im WLAN.“ Danach wird der Briefkasten nicht mehr gebraucht, und nach zehn Minuten ist er leer. Ohne Internet übernehmen die QR-Codes die Rolle der Zettel.

**Danach reden die Geräte direkt miteinander.** Die Nachrichten laufen auf kurzem Weg durchs WLAN, nicht übers Internet. Keine fremde Firma ist beteiligt.

**Wie die Mitleser immer an der richtigen Stelle sind.** Das spielende Gerät sagt etwa jede Sekunde, und sofort bei jeder Änderung: „Wir sind bei 1:23, Tempo normal, es läuft.“ Damit das genau passt, vergleichen die Geräte vorher ihre Uhren, wie Musiker, die vor dem Einsatz auf denselben Takt hören. Jedes mitlesende Gerät zählt dann selbst weiter. Auch wenn eine Nachricht mal einen Moment später ankommt, bleibt der Text im Takt. Der Abstand liegt meist bei wenigen Hundertstelsekunden.

**Warum fragt das Handy nach der Kamera?** Browser verraten ihre Adresse im WLAN normalerweise nicht. Sie nennen nur einen Spitznamen, den die anderen Geräte erst erfragen müssen. Manche Handys, vor allem Android, hören diese Nachfrage aber nicht. Mit der Kamera-Erlaubnis nennt der Browser seine echte Adresse, also gewissermaßen die Hausnummer statt des Spitznamens. Die Kamera wird dabei nicht eingeschaltet. Nur beim QR-Weg filmt sie kurz, um den Code zu lesen, und das Bild bleibt auf dem Gerät.

**Warum spielt nur ein Gerät Musik?** Mehrere Geräte mit Ton würden nie ganz gleichzeitig klingen, das hört man als Echo. Deshalb kommt der Ton nur vom spielenden Gerät, und die anderen zeigen an.

## Wenn es nicht klappt

1. Sind alle Geräte im **selben WLAN**? Nicht im Gastnetz, und das Handy nicht nur über mobile Daten verbunden.
2. Sind **Kamera** und **lokales Netzwerk** erlaubt (siehe oben)?
3. Auf allen Geräten die **Seite neu laden** und noch einmal verbinden.
4. Bleibt eine Fehlermeldung stehen, davon ein **Foto oder Screenshot** machen und an Maki schicken. Die Zeile in eckigen Klammern verrät, woran es liegt.

Am Router muss nur eine Sache stimmen: Die Geräte im WLAN müssen untereinander reden dürfen. Bei der Fritzbox heißt die Einstellung „Aktive WLAN-Geräte dürfen untereinander kommunizieren“, und sie ist normalerweise eingeschaltet.
