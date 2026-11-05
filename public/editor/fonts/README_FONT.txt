Cartella font personalizzati
=============================

Font inclusi in PDF Studio:

- xavier-mono-regular.ttf (Xavier Mono)
- handy-regular.ttf (Handy)

Qui vanno copiati i file .ttf oppure .otf dei font che vuoi usare nell'app.

Dopo aver copiato un font, aggiungi la relativa voce in:

  js/config/00_custom_fonts.js

Esempio con un solo file:

  {
    value: "NomeFont",
    label: "Nome Font",
    cssFamily: "Nome Font",
    file: "fonts/NomeFont.ttf"
  }

Esempio con varianti:

  {
    value: "NomeFont",
    label: "Nome Font",
    cssFamily: "Nome Font",
    files: {
      regular: "fonts/NomeFont-Regular.ttf",
      bold: "fonts/NomeFont-Bold.ttf",
      italic: "fonts/NomeFont-Italic.ttf",
      bolditalic: "fonts/NomeFont-BoldItalic.ttf"
    }
  }

Nota: per incorporare font personalizzati in esportazione PDF, il browser deve poter leggere i file font.
Se apri l'app direttamente da file locale e il browser blocca la lettura, usa GitHub Pages o un piccolo server locale.
