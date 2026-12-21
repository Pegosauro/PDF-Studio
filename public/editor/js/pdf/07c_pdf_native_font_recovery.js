/* Recupero temporaneo dei glifi assenti nei font PDF incorporati. */
(function (App) {
  // Document sessions are objects, so closing the tab releases the full font.
  // Never add recovered fonts to the persistent custom font catalogue.
  const sessionFonts = new WeakMap();
  const normalized = name => String(name || "").toLowerCase().replace(/[^a-z0-9]/g,"");
  const missing = (field,value) => [...new Set([...value].filter(char=>!field.glyphs.get(char)))];
  App.getMissingNativePdfGlyphs = missing;

  App.releaseTemporaryNativeFonts = session => { if (session) sessionFonts.delete(session); };

  function cacheFor(session) {
    if (!session) return new Map();
    if (!sessionFonts.has(session)) sessionFonts.set(session,new Map());
    return sessionFonts.get(session);
  }

  function verifiedFont(bytes,field,chars) {
    if (!bytes?.byteLength || bytes.byteLength > 20000000) throw new Error("File font troppo grande o non valido.");
    const kit = App.libs.fontkit;
    if (!kit) throw new Error("Motore font non disponibile.");
    const font = kit.create(new Uint8Array(bytes));
    if (String(font.postscriptName || "").toLowerCase() !== field.name.toLowerCase()) {
      throw new Error("Il font non corrisponde esattamente a "+field.name+".");
    }
    const rights = font["OS/2"]?.fsType;
    if (rights?.noEmbedding || rights?.bitmapOnly || rights?.noSubsetting ||
        (rights?.viewOnly && !rights?.editable)) {
      throw new Error("La licenza del font non permette questa incorporazione modificabile.");
    }
    // Same PostScript name is necessary, but verify overlapping glyph metrics
    // too. Do not silently substitute a visually different font or variant.
    for (const [char,glyph] of field.glyphs) {
      if (!glyph || !font.hasGlyphForCodePoint(char.codePointAt(0))) continue;
      const actual = font.glyphForCodePoint(char.codePointAt(0)).advanceWidth*1000/font.unitsPerEm;
      if (Math.abs(actual-glyph.width)>Math.max(4,glyph.width*.015)) {
        throw new Error("Il font ha metriche diverse dall’originale.");
      }
    }
    if (chars.some(char=>!font.hasGlyphForCodePoint(char.codePointAt(0)))) {
      throw new Error("Il font trovato non contiene tutte le lettere richieste.");
    }
    return {bytes,font};
  }

  async function prepare(field,value,record) {
    const chars = missing(field,value);
    if (!chars.length) return null;
    const {font,bytes} = verifiedFont(record.bytes,field,chars);
    const libs = App.libs;
    const doc = await libs.PDFDocument.create();
    doc.registerFontkit(libs.fontkit);
    const prefix = Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>String.fromCharCode(65+n%26)).join("");
    const embedded = await doc.embedFont(bytes,{subset:true,customName:prefix+"+"+field.name});
    const glyphs = Object.create(null);
    for (const char of chars) {
      const hex = embedded.encodeText(char).toString().slice(1,-1);
      const width = font.glyphForCodePoint(char.codePointAt(0)).advanceWidth*1000/font.unitsPerEm;
      if (!/^[\da-f]{4}$/i.test(hex) || !(width>0)) throw new Error("Carattere non incorporabile come glifo singolo.");
      glyphs[char] = {hex,width};
    }
    const page = doc.addPage([1,1]);
    page.node.setFontDictionary(libs.PDFName.of("Recovered"),embedded.ref);
    const pdf = await doc.saveAsBase64({updateFieldAppearances:false});
    const recovery = {id:crypto.randomUUID?.() || String(Date.now())+Math.random(),
      name:field.name,glyphs,pdf};
    App.prepareNativePdfTextEdit(field,value,recovery);
    return recovery;
  }

  async function getTemporaryRecord(session,field,value) {
    const record = cacheFor(session).get(field.name);
    if (record) {
      try { return await prepare(field,value,record); } catch { /* try another source */ }
    }
    // Check already bundled/imported font definitions first. Names are only a
    // prefilter; the actual font binary must pass the exact-identity checks.
    const expected = normalized(field.name);
    for (const def of App.getAvailableFonts?.() || []) {
      if (def.standard || ![def.label,def.value].some(name=>normalized(name) && expected.startsWith(normalized(name)))) continue;
      for (const resource of new Set([def.file,...Object.values(def.files || {})].filter(Boolean))) {
        try {
          const bytes = new Uint8Array(await App.fontResourceToArrayBuffer(resource));
          const recovery = await prepare(field,value,{bytes});
          cacheFor(session).set(field.name,{bytes});
          return recovery;
        } catch { /* different face */ }
      }
    }
    return null;
  }

  async function localFont(session,field,value) {
    if (typeof window.queryLocalFonts !== "function") return null;
    try {
      const fonts = await window.queryLocalFonts({postscriptNames:[field.name]});
      for (const entry of fonts) {
        try {
          const bytes = new Uint8Array(await (await entry.blob()).arrayBuffer());
          const recovery = await prepare(field,value,{bytes});
          cacheFor(session).set(field.name,{bytes});
          return recovery;
        } catch { /* not compatible */ }
      }
    } catch { /* permission denied or browser unsupported */ }
    return null;
  }

  async function fetchFont(url) {
    const response = await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",
      signal:AbortSignal.timeout?.(8000)});
    if (!response.ok) throw new Error("Font non disponibile online.");
    return response;
  }

  // Free fonts only. Request a family and style (never PDF content or typed
  // characters). Google Fonts may return several language-specific files.
  // Accept one only when its PostScript name, glyph widths and coverage match.
  async function onlineFont(session,field,value) {
    const match = /^(.*?)(?:-(Regular|Italic|BoldItalic|Bold|LightItalic|Light|MediumItalic|Medium|SemiBoldItalic|SemiBold|ExtraBoldItalic|ExtraBold|BlackItalic|Black|ThinItalic|Thin))?$/i.exec(field.name);
    if (!match || !/^[a-z0-9 -]{1,120}$/i.test(match[1])) return null;
    const style = (match[2] || "Regular").toLowerCase();
    const weights = {thin:100,light:300,regular:400,medium:500,semibold:600,bold:700,extrabold:800,black:900};
    const weight = weights[style.replace("italic","") || "regular"] || 400;
    const family = match[1].replace(/([a-z0-9])([A-Z])/g,"$1 $2");
    const query = new URL("https://fonts.googleapis.com/css2");
    query.searchParams.set("family",family+(style.includes("italic")?":ital,wght@1,":":wght@")+weight);
    try {
      const css = await (await fetchFont(query)).text();
      const urls = [...new Set([...css.matchAll(/url\(\s*['"]?(https:\/\/fonts\.gstatic\.com\/[^'")\s]+)['"]?\s*\)/g)].map(m=>m[1]))];
      for (const url of urls.reverse().slice(0,12)) {
        try {
          const bytes = new Uint8Array(await (await fetchFont(url)).arrayBuffer());
          const recovery = await prepare(field,value,{bytes});
          cacheFor(session).set(field.name,{bytes});
          return recovery;
        } catch { /* another subset or an incompatible font */ }
      }
    } catch { /* offline or no exact match */ }
    return null;
  }

  App.recoverNativePdfFont = async function(session,field,value,mode="automatic",file) {
    if (!missing(field,value).length) return null;
    if (mode === "file") {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const recovery = await prepare(field,value,{bytes});
      cacheFor(session).set(field.name,{bytes});
      return recovery;
    }
    // LocalFontAccess needs a user gesture for the initial permission prompt.
    if (mode === "requested") {
      const local = await localFont(session,field,value);
      if (local) return local;
    }
    const existing = await getTemporaryRecord(session,field,value);
    if (existing) return existing;
    if (mode === "automatic") {
      try {
        if ((await navigator.permissions.query({name:"local-fonts"})).state === "granted") {
          return await localFont(session,field,value);
        }
      } catch { /* browser does not support local fonts */ }
      return null;
    }
    return await onlineFont(session,field,value);
  };
})(window.PDFStudio);
