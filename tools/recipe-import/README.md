# Rezepte aus Word in die Android-App importieren

Dieses Projekt enthält zwei Import-Scripts. Auf Windows ist die PowerShell-Variante am einfachsten, weil sie keine Python-Installation braucht:

```powershell
powershell -ExecutionPolicy Bypass -File tools\recipe-import\Convert-WordRecipesToJson.ps1 -Docx C:\Pfad\zu\rezepte.docx -Output recipes.json
```

Wenn du die JSON-Datei direkt in dein Android-Studio-Projekt kopieren willst:

```powershell
powershell -ExecutionPolicy Bypass -File tools\recipe-import\Convert-WordRecipesToJson.ps1 -Docx C:\Pfad\zu\rezepte.docx -Output recipes.json -AndroidAssets C:\Pfad\zu\DeinerApp\app\src\main\assets
```

Alternativ gibt es eine Python-Variante:

```powershell
python tools/recipe-import/word_recipes_to_json.py C:\Pfad\zu\rezepte.docx -o recipes.json
```

Mit Python und direktem Kopieren in dein Android-Studio-Projekt:

```powershell
python tools/recipe-import/word_recipes_to_json.py C:\Pfad\zu\rezepte.docx -o recipes.json --android-assets C:\Pfad\zu\DeinerApp\app\src\main\assets
```

Danach liegt die Datei hier:

```text
app/src/main/assets/recipes.json
```

## Empfohlener Aufbau der Word-Datei

Pro Rezept am besten so strukturieren:

```text
Pfannkuchen

Kategorie: Frühstück
Portionen: 4
Zeit: 25 Minuten

Zutaten:
- 250 g Mehl
- 2 Eier
- 500 ml Milch

Zubereitung:
1. Zutaten verrühren.
2. Teig portionsweise ausbacken.

Notizen:
Schmeckt gut mit Apfelmus.
```

Rezepttitel dürfen normale Zeilen oder Word-Überschriften sein. Das Script erkennt unter anderem `Zutaten:`, `Zubereitung:`, `Notizen:`, `Portionen:`, `Zeit:` und `Kategorie:`.

## Android-Beispiel in Kotlin

Lege `recipes.json` in `app/src/main/assets/` ab und lade sie z.B. so:

```kotlin
val json = context.assets.open("recipes.json")
    .bufferedReader()
    .use { it.readText() }
```

Wenn deine App Gson nutzt:

```kotlin
data class RecipePayload(
    val schemaVersion: Int,
    val recipes: List<Recipe>
)

data class Recipe(
    val id: String,
    val title: String,
    val category: String,
    val servings: String,
    val time: String,
    val ingredients: List<String>,
    val instructions: List<String>,
    val notes: List<String>
)

val payload = Gson().fromJson(json, RecipePayload::class.java)
```

Bei `.doc`-Dateien bitte zuerst in Word als `.docx` speichern.
