# Code-Assistent für VS Code

TypeScript-Prototyp für native Inline-Vorschläge und Erklärungen in einem Webview-Panel neben dem Editor. Voraussetzung ist VS Code 1.95 oder neuer.

## Lokal ausprobieren

In einer installierten Version kannst du direkt mit Schritt 3 anfangen.

1. Öffne dieses Verzeichnis in VS Code und führe `npm install` aus.
2. Drücke **F5** und wähle bei Bedarf **Code-Assistent starten**. VS Code kompiliert die Erweiterung und öffnet einen Extension Development Host.
3. Öffne dort eine neue Klartextdatei und tippe `console.lo`. Der graue Vorschlag ergänzt `g("Hallo");`. Übernimm ihn mit **Tab**. Die VS-Code-Einstellung `editor.inlineSuggest.enabled` muss aktiv sein.
4. Markiere die Zeile und wähle im Editor-Kontextmenü **Markierten Code erklären**. Das Tastenkürzel ist **Strg+Alt+Umschalt+E** unter Windows und Linux oder **Cmd+Option+Umschalt+E** unter macOS.

Die lokale Demo läuft ohne Netzwerkzugriff. Sie erkennt einfache Textmuster für `console.log`, `for` und `if`. Wähle in einer TypeScript-Datei bei `console.lo` den IntelliSense-Eintrag `log`, um die Ergänzung `("Hallo");` zu sehen. Wenn VS Code bei `if (` oder `for (` automatisch die schließende Klammer setzt, ergänzt die Demo den Inhalt dazwischen.

## API-Modus

1. Öffne die Befehlspalette und wähle **Code-Assistent: Einrichten**.
2. Gib die vollständige HTTPS-URL einer Chat-Completions-kompatiblen API, die Modellkennung und deinen API-Schlüssel ein. Der Assistent prüft die Verbindung mit einer Testnachricht ohne Editorinhalt. Der Anbieter kann diese Anfrage abrechnen.
3. Nach erfolgreicher Prüfung speichert die Erweiterung Endpunkt und Modell in den Benutzereinstellungen und den Schlüssel in VS Code SecretStorage für genau diesen Endpunkt. **Code-Assistent: API-Schlüssel löschen** entfernt den Schlüssel des aktuell eingestellten Endpunkts. Leere `codeAssistent.endpoint`, um zur lokalen Demo zurückzukehren.

Für Inline-Vorschläge erhält der Anbieter die Sprachkennung und einen begrenzten Kontext von maximal 1.200 UTF-16-Codeeinheiten vor und 400 nach der Einfügestelle. Bei sichtbarer IntelliSense-Vorschau kann der Ausschnitt den ausgewählten Vorschlag enthalten. Für Erklärungen erhält der Anbieter die Sprachkennung und den markierten Text.

Setze `codeAssistent.inlineEnabled` in den Arbeitsbereichseinstellungen auf `false`, um Inline-Vorschläge für das Projekt abzuschalten. Der Befehl **Markierten Code erklären** bleibt verfügbar. Dateien wie `.env`, `.env.local`, `.envrc` und `dev.env` sind von Inline-Vorschlägen ausgenommen. Manuell ausgelöste Erklärungen senden auch dort die Auswahl, wenn der API-Modus aktiv ist.

API-Fehler bei Erklärungen erscheinen im Panel. Wenn eine Inline-Anfrage scheitert, zeigt die Statusleiste einen Hinweis mit Fehlertext und einem Klick zur Einrichtung.

## VSIX bauen

Führe `npm ci` und `npx @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license` im Projektordner aus. Der Paketbefehl kompiliert die Erweiterung. In VS Code kannst du die erzeugte Datei über **Aus VSIX installieren…** testen.

Für den Marketplace trägst du vor dem Paketbau deine Publisher-ID als `publisher` in `package.json` ein.
