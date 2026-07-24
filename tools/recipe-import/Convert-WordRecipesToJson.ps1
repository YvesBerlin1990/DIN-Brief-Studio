param(
    [Parameter(Mandatory = $true)]
    [string]$Docx,

    [string]$Output = "recipes.json",

    [string]$AndroidAssets
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

function Convert-ToSlug {
    param([string]$Value)

    $slug = $Value.ToLowerInvariant()
    $slug = $slug.Replace([string][char]0x00E4, "ae")
    $slug = $slug.Replace([string][char]0x00F6, "oe")
    $slug = $slug.Replace([string][char]0x00FC, "ue")
    $slug = $slug.Replace([string][char]0x00DF, "ss")
    $slug = [regex]::Replace($slug, "[^a-z0-9]+", "-").Trim("-")
    if ([string]::IsNullOrWhiteSpace($slug)) {
        return "rezept"
    }
    return $slug
}

function Normalize-Label {
    param([string]$Value)

    $normalized = $Value.Trim().ToLowerInvariant()
    $normalized = [regex]::Replace($normalized, "[:\uFF1A]+$", "")
    return [regex]::Replace($normalized, "\s+", " ")
}

function Clean-Line {
    param([string]$Value)

    $cleaned = $Value.Trim()
    $cleaned = [regex]::Replace($cleaned, "^[\u2022\u25CF\u25AA\u25E6\-\u2013\u2014*]\s*", "")
    $cleaned = [regex]::Replace($cleaned, "^\d+[\.)]\s*", "")
    return [regex]::Replace($cleaned, "\s+", " ").Trim()
}

function Get-SectionName {
    param([string]$Line)

    $label = Normalize-Label $Line
    $sections = @{
        ingredients  = @("zutaten", "ingredienten", "ingredients", "einkaufsliste")
        instructions = @("zubereitung", "anleitung", "zubereitungsschritte", "schritte", "kochschritte", "instructions", "directions")
        notes        = @("notizen", "notiz", "hinweise", "tipp", "tipps", "notes")
    }

    foreach ($section in $sections.Keys) {
        if ($sections[$section] -contains $label) {
            return $section
        }
    }
    return $null
}

function Get-Metadata {
    param([string]$Line)

    if (-not $Line.Contains(":")) {
        return $null
    }

    $parts = $Line.Split(":", 2)
    $label = Normalize-Label $parts[0]
    $value = $parts[1].Trim()
    if ([string]::IsNullOrWhiteSpace($value)) {
        return $null
    }

    $metadata = @{
        servings = @("portionen", "portion", "personen", "servings")
        time     = @("zeit", "dauer", "gesamtzeit", "kochzeit", "backzeit", "time")
        category = @("kategorie", "gang", "art", "category")
    }

    foreach ($key in $metadata.Keys) {
        if ($metadata[$key] -contains $label) {
            return @{ Key = $key; Value = $value }
        }
    }
    return $null
}

function Test-IsHeading {
    param([string]$Style)

    $lower = $Style.ToLowerInvariant()
    return $lower.StartsWith("heading") -or $lower.StartsWith("titel") -or $lower.StartsWith("ueberschrift")
}

function New-Recipe {
    param([string]$Title)

    return [ordered]@{
        id           = Convert-ToSlug $Title
        title        = Clean-Line $Title
        category     = ""
        servings     = ""
        time         = ""
        ingredients  = @()
        instructions = @()
        notes        = @()
    }
}

function Test-LooksLikeRecipeTitle {
    param(
        [pscustomobject]$Paragraph,
        [string]$Line,
        [System.Collections.IDictionary]$Current,
        [array]$Following
    )

    if (Test-IsHeading $Paragraph.Style) {
        return $true
    }
    if ($Line.Contains(":") -or $Line -match "[\.!\?;,\s]$") {
        return $false
    }

    $wordCount = @($Line -split "\s+" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }).Count
    if ($wordCount -lt 1 -or $wordCount -gt 8) {
        return $false
    }

    $hasContent = $Current.ingredients.Count -gt 0 -or $Current.instructions.Count -gt 0 -or $Current.notes.Count -gt 0
    if (-not $hasContent) {
        return $false
    }

    $checked = 0
    foreach ($item in $Following) {
        if ([string]::IsNullOrWhiteSpace($item.Text)) {
            continue
        }
        $checked += 1
        if ($null -ne (Get-SectionName $item.Text) -or $null -ne (Get-Metadata $item.Text)) {
            return $true
        }
        if ((Test-IsHeading $item.Style) -or $checked -ge 3) {
            break
        }
    }
    return $false
}

function Add-ToList {
    param(
        [System.Collections.IDictionary]$Recipe,
        [string]$Key,
        [string]$Value
    )

    $list = [System.Collections.ArrayList]$Recipe[$Key]
    [void]$list.Add($Value)
    $Recipe[$Key] = @($list)
}

function Get-DocxParagraphs {
    param([string]$Path)

    if ([System.IO.Path]::GetExtension($Path).ToLowerInvariant() -ne ".docx") {
        throw "Bitte eine .docx-Datei verwenden. Alte .doc-Dateien vorher in Word als .docx speichern."
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path $Path))
    try {
        $entry = $archive.GetEntry("word/document.xml")
        if ($null -eq $entry) {
            throw "Die Datei sieht nicht wie eine gueltige Word-.docx-Datei aus."
        }

        $stream = $entry.Open()
        try {
            $reader = [System.IO.StreamReader]::new($stream)
            $xmlText = $reader.ReadToEnd()
        }
        finally {
            $stream.Dispose()
        }
    }
    finally {
        $archive.Dispose()
    }

    [xml]$xml = $xmlText
    $manager = [System.Xml.XmlNamespaceManager]::new($xml.NameTable)
    $manager.AddNamespace("w", $wordNamespace)

    $items = New-Object System.Collections.ArrayList
    foreach ($paragraph in $xml.SelectNodes("//w:p", $manager)) {
        $textNodes = $paragraph.SelectNodes(".//w:t", $manager)
        $text = (($textNodes | ForEach-Object { $_."#text" }) -join "").Trim()
        if ([string]::IsNullOrWhiteSpace($text)) {
            continue
        }

        $styleNode = $paragraph.SelectSingleNode("./w:pPr/w:pStyle", $manager)
        $style = ""
        if ($null -ne $styleNode) {
            $style = $styleNode.GetAttribute("val", $wordNamespace)
        }

        [void]$items.Add([pscustomobject]@{ Text = $text; Style = $style })
    }

    return @($items)
}

function Convert-Recipes {
    param([array]$Paragraphs)

    $recipes = New-Object System.Collections.ArrayList
    $current = $null
    $activeSection = $null

    for ($index = 0; $index -lt $Paragraphs.Count; $index += 1) {
        $paragraph = $Paragraphs[$index]
        $line = $paragraph.Text.Trim()
        $section = Get-SectionName $line
        $meta = Get-Metadata $line
        $isHeading = Test-IsHeading $paragraph.Style

        if ($isHeading -and $null -eq $section) {
            if ($null -ne $current) {
                [void]$recipes.Add($current)
            }
            $current = New-Recipe $line
            $activeSection = $null
            continue
        }

        if ($null -eq $current) {
            $current = New-Recipe $line
            continue
        }

        if ($null -ne $section) {
            $activeSection = $section
            continue
        }

        if ($null -ne $meta) {
            $current[$meta.Key] = $meta.Value
            continue
        }

        $cleaned = Clean-Line $line
        if ([string]::IsNullOrWhiteSpace($cleaned)) {
            continue
        }

        $followingEnd = [Math]::Min($Paragraphs.Count - 1, $index + 5)
        $following = if ($index + 1 -le $followingEnd) { @($Paragraphs[($index + 1)..$followingEnd]) } else { @() }
        if (Test-LooksLikeRecipeTitle $paragraph $line $current $following) {
            [void]$recipes.Add($current)
            $current = New-Recipe $line
            $activeSection = $null
        }
        elseif ($activeSection -eq "ingredients") {
            Add-ToList $current "ingredients" $cleaned
        }
        elseif ($activeSection -eq "instructions") {
            Add-ToList $current "instructions" $cleaned
        }
        elseif ($activeSection -eq "notes") {
            Add-ToList $current "notes" $cleaned
        }
        else {
            Add-ToList $current "notes" $cleaned
        }
    }

    if ($null -ne $current) {
        [void]$recipes.Add($current)
    }

    return @($recipes)
}

function Set-UniqueIds {
    param([array]$Recipes)

    $seen = @{}
    foreach ($recipe in $Recipes) {
        $baseId = $recipe.id
        if (-not $seen.ContainsKey($baseId)) {
            $seen[$baseId] = 1
            continue
        }

        $seen[$baseId] += 1
        $recipe.id = "$baseId-$($seen[$baseId])"
    }

    return $Recipes
}

$paragraphs = Get-DocxParagraphs $Docx
$recipes = Convert-Recipes $paragraphs

if ($recipes.Count -eq 0) {
    throw "Keine Rezepte gefunden. Nutze pro Rezept am besten eine Ueberschrift plus 'Zutaten:' und 'Zubereitung:'."
}

$payload = [ordered]@{
    schemaVersion = 1
    recipes       = @(Set-UniqueIds $recipes)
}

$outputPath = [System.IO.Path]::GetFullPath($Output)
$outputFolder = [System.IO.Path]::GetDirectoryName($outputPath)
if (-not [string]::IsNullOrWhiteSpace($outputFolder)) {
    New-Item -ItemType Directory -Force -Path $outputFolder | Out-Null
}

$json = $payload | ConvertTo-Json -Depth 12
[System.IO.File]::WriteAllText($outputPath, $json, [System.Text.Encoding]::UTF8)

Write-Host "Fertig: $($recipes.Count) Rezept(e) nach $outputPath geschrieben."

if (-not [string]::IsNullOrWhiteSpace($AndroidAssets)) {
    New-Item -ItemType Directory -Force -Path $AndroidAssets | Out-Null
    $target = Join-Path $AndroidAssets ([System.IO.Path]::GetFileName($outputPath))
    Copy-Item -Force -Path $outputPath -Destination $target
    Write-Host "Android-Asset aktualisiert: $target"
}
