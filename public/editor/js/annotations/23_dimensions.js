/* One page-space construction shared by screen, thumbnails, hit tests and PDF.
   x1/y1 and x2/y2 are always the measured points, never the offset arrows. */
(function (App) {
  const mm = 25.4 / 72;
  const units = { mm: 1, cm: 10, m: 1000 };
  const pageScale = page => Number(page?.measureScale) > 0 ? Number(page.measureScale) : 1;
  const labelNumber = (n, digits) => (n+Math.abs(n)*1e-12).toFixed(Math.min(3, Math.max(0, digits || 0))).replace(".", ",");
  const point = (x,y) => ({x,y});
  const plus = (p,v,t) => point(p.x+v.x*t,p.y+v.y*t);
  function axes(a) {
    const dx = a.x2-a.x1, dy = a.y2-a.y1;
    const mode = a.dimension.mode;
    const l = Math.hypot(dx,dy);
    const u = mode === "horizontal" ? point(1,0) : mode === "vertical" ? point(0,1) :
      l ? point(dx/l,dy/l) : point(1,0);
    return { dx, dy, u, n: point(-u.y,u.x), span: dx*u.x+dy*u.y };
  }

  App.dimensionGeometry = a => {
    const d = a.dimension;
    const {dx,dy,u,n,span} = axes(a);
    const area = d.mode === "area";
    const unit = Object.hasOwn(units,d.unit) ? d.unit : "mm";
    const factor = mm * pageScale({measureScale:d.scale}) / units[unit];
    if (["angle","radius","diameter","polygon"].includes(d.mode)) {
      return App.smartGeometry(a,factor,unit,value=>labelNumber(value,d.digits));
    }
    const value = area ? Math.abs(dx*dy)*factor*factor : Math.abs(span)*factor;
    const text = labelNumber(value,d.digits)+" "+unit+(area ? "²" : "");
    const lines = [];
    const p = point(a.x1,a.y1), q = point(a.x2,a.y2);
    let center = point(p.x+dx/2,p.y+dy/2);
    const w = text.length*5.7+6, h = 14;
    if (area) {
      const r = point(p.x,q.y), s = point(q.x,p.y);
      lines.push([p,r],[r,q],[q,s],[s,p]);
    } else {
      const start = plus(p,n,Number(d.offset)||0);
      const end = plus(start,u,span);
      lines.push([start,end]);
      center = plus(start,u,span/2);
      const small = Math.abs(span) < w + 16;
      for (const [base,tip,sign] of [[p,start,1],[q,end,-1]]) {
        const shift = (tip.x-base.x)*n.x+(tip.y-base.y)*n.y;
        if (Math.abs(shift)>1) lines.push([base,plus(tip,n,Math.sign(shift)*3)]);
        const dir = sign*(Math.sign(span)||1)*(small?-1:1);
        const back = plus(tip,u,dir*6);
        lines.push([tip,plus(back,n,2)],[tip,plus(back,n,-2)]);
        if (small) lines.push([tip,plus(tip,u,dir*10)]);
      }
      if (small) center = plus(center,n,Math.abs(n.x)*w/2+11);
    }
    return { lines, center, text, w, h, value };
  };

  App.dimensionSvg = (svg,a,box) => {
    const {lines,center,text,w,h} = App.dimensionGeometry(a);
    const add = (tag,attrs) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg",tag);
      App.setSvgAttrs(node,attrs);
      svg.appendChild(node);
      return node;
    };
    const z = App.state.zoom;
    const x = p => (p.x-box.x)*z, y = p => (p.y-box.y)*z;
    add("path",{d:lines.map(([p,q])=>"M"+x(p)+" "+y(p)+"L"+x(q)+" "+y(q)).join(" "),
      fill:"none",stroke:a.stroke,"stroke-width":Math.max(.7,z),"stroke-linecap":"round"});
    add("rect",{x:x(center)-w*z/2,y:y(center)-h*z/2,width:w*z,height:h*z,fill:"white",rx:2*z});
    add("text",{x:x(center),y:y(center)+3.5*z,fill:a.stroke,"font-size":10*z,
      "font-family":"Arial, sans-serif","text-anchor":"middle"}).textContent = text;
  };

  App.dimensionCanvas = (ctx,a,scale,visible) => {
    const {lines,center,text,w,h} = App.dimensionGeometry(a);
    ctx.save();
    ctx.scale(scale,scale);
    ctx.translate(-visible.x,-visible.y);
    ctx.strokeStyle=a.stroke;
    ctx.lineWidth=1;
    ctx.beginPath();
    for (const [p,q] of lines) { ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y); }
    ctx.stroke();
    ctx.fillStyle="white";
    ctx.fillRect(center.x-w/2,center.y-h/2,w,h);
    ctx.fillStyle=a.stroke;
    ctx.font="10px Arial";
    ctx.textAlign="center";
    ctx.fillText(text,center.x,center.y+3.5);
    ctx.restore();
  };

  App.adaptDimensions = (page,copies) => {
    for (const a of copies) if (a.dimension) a.dimension={...a.dimension,scale:pageScale(page)};
  };

  App.rotatePageDimensions = (page,delta) => {
    const turns=((delta/90)%4+4)%4;
    for (const a of page.annotations || []) {
      if (!a.dimension) continue;
      let height=page.height;
      for (let i=0;i<turns;i++) {
        [a.x1,a.y1]=[height-a.y1,a.x1];
        [a.x2,a.y2]=[height-a.y2,a.x2];
        height=i%2 ? page.height : page.width;
        const d=a.dimension;
        if (d.mode==="horizontal") a.dimension={...d,mode:"vertical"};
        if (d.mode==="vertical") a.dimension={...d,mode:"horizontal",offset:-d.offset};
      }
    }
  };

  App.exportDimension = (page,a,box,font) => {
    const {lines,center,text,w,h} = App.dimensionGeometry(a);
    const {r,g,b} = App.hexToRgb01(a.stroke);
    const color = App.libs.rgb(r,g,b);
    // Convert display coordinates to the unrotated PDF crop box.
    const angle=(page.getRotation().angle+360)%360;
    const rotate=App.libs.degrees(angle);
    const pdf = ({x,y}) => {
      if (angle===90) return point(box.x+y,box.y+x);
      if (angle===180) return point(box.x+box.width-x,box.y+y);
      if (angle===270) return point(box.x+box.width-y,box.y+box.height-x);
      return point(box.x+x,box.y+box.height-y);
    };
    for (const [p,q] of lines) page.drawLine({start:pdf(p),end:pdf(q),color,thickness:1});
    page.drawRectangle({...pdf(point(center.x-w/2,center.y+h/2)),width:w,height:h,rotate,color:App.libs.rgb(1,1,1)});
    const origin=pdf(point(center.x-font.widthOfTextAtSize(text,10)/2,center.y+3.5));
    page.drawText(text,{...origin,rotate,size:10,font,color});
  };

  App.hitDimension = (p,a,tolerance) => {
    const {lines,center,w,h} = App.dimensionGeometry(a);
    return (Math.abs(p.x-center.x)<=w/2 && Math.abs(p.y-center.y)<=h/2) ||
      lines.some(([b,c])=>App.distancePointToSegment(p.x,p.y,b.x,b.y,c.x,c.y)<=tolerance);
  };

  const el = key => document.getElementById("measure"+key);
  const number = raw => Number(String(raw).trim().replace(",","."));
  const selection = () => App.selectedAnnotations().find(a => a.dimension);
  const defaults = () => App.state.measureDefaults ||= {mode:"smart",unit:"mm",digits:1,color:"#d71920"};
  const clear = () => {
    App.state.firstPoint=null;
    App.state.quickMeasure=null;
    App.clearLivePreview();
  };
  function update() {
    App.renderOverlay();
    App.syncMeasurePanel(selection());
  }
  function changed() {
    App.markPageDirty();
    App.queueThumbRender?.(App.state.selectedPageIndex,30);
    update();
  }

  App.refreshMeasureValue = a => {
    const label=App.dimensionGeometry(a).text;
    if (el("Value").textContent!==label) el("Value").textContent=label;
  };
  App.syncMeasurePanel = a => {
    const page = App.getCurrentPage();
    el("SnapBadge").hidden=true;
    const d = a?.dimension || defaults();
    const busy = App.state.calibrating;
    const start = App.state.firstPoint;
    const quick = App.state.quickMeasure;
    const result = a?.dimension ? a : quick?.pageId===page?.id ? quick : null;
    const locked = !!a?.locked;
    const set = (key,value) => {
      if (document.activeElement !== el(key)) el(key).value=value;
    };
    set("Scale",String(+pageScale(page).toPrecision(10)).replace(".",","));
    const round=["radius","diameter"].includes(d.mode);
    const special=round || d.mode==="angle" || d.mode==="polygon";
    set("Mode",round || d.mode==="angle" ? "smart" : d.mode);
    el("Snap").checked=!App.state.measureSnapOff;
    el("SnapRow").hidden=!!a;
    el("Swap").hidden=!round;
    el("Swap").disabled=locked;
    el("Swap").textContent=d.mode==="radius"?"Mostra diametro Ø":"Mostra raggio R";
    el("Finish").hidden=!start?.polygon;
    el("Finish").disabled=!(start?.polygon?.length>=3);
    set("Unit",d.unit);
    set("Digits",d.digits);
    set("Color",a?.stroke || defaults().color);
    set("Offset",labelNumber((d.offset||0)*mm,2));
    el("OffsetRow").hidden = !a || special || d.mode==="area";
    el("Mode").querySelector('[value="quick"]').disabled=!!a;
    for (const key of ["Mode","Unit","Digits","Color","Offset"]) el(key).disabled=locked||busy;
    el("Mode").disabled=locked || busy || (!!a && special);
    el("Mode").querySelector('[value="polygon"]').disabled=!!a;
    el("Unit").disabled=locked || busy || d.mode==="angle";
    el("Scale").disabled=!page||busy;
    el("Calibrate").disabled=!page;
    el("Calibrate").textContent=busy?"Annulla calibrazione":"Calibra su distanza nota";
    el("Value").textContent=result ? App.dimensionGeometry(result).text : "—";
    el("Help").textContent=busy?"Indica gli estremi di una distanza nota sulla pagina." :
      start?.circle?"Posiziona il richiamo con un clic. Potrai alternare raggio e diametro." :
      start?.angle?"Angolo riconosciuto. Clicca per posizionare l’arco." :
      d.mode==="polygon" && !a?"Indica i vertici in ordine. Invio chiude il poligono, Backspace elimina l’ultimo vertice." :
      a && special?"La misura è calcolata sui punti scelti." :
      start?.segment && !start.end?"Scegli un altro segmento per l’angolo o un punto per la lunghezza." :
      !a && !start && d.mode==="smart"?"Clicca un cerchio, un arco, due segmenti per l’angolo o due punti per la distanza." :
      a?"Trascina gli estremi per aggiornare la misura." :
      start?.end?"Terzo clic per posizionare la quota." :
      d.mode==="area"?"Indica due angoli opposti del rettangolo." :
      d.mode==="quick"?"Due clic per misurare senza aggiungere una quota." :
      "Indica due estremi, poi posiziona la quota. Shift vincola a 45°.";
  };

  function setScale(page,scale) {
    if (!Number.isFinite(scale) || scale<=0 || scale>1e8) {
      App.showToast("Inserisci una scala positiva valida.","warning");
      return update();
    }
    if (scale===pageScale(page)) return update();
    App.pushHistory("scala della pagina",{pageOnly:true});
    page.measureScale=scale;
    for (const a of page.annotations) if (a.dimension) a.dimension={...a.dimension,scale};
    clear();
    changed();
  }

  App.measurePreview = (start,cursor,shift) => {
    const page = App.getCurrentPage();
    if (!page || start.pageId!==page.id) return null;
    const d = defaults();
    const end = start.end || App.applyShapeConstraint("line",start,cursor,shift);
    const a = {type:"line",id:"__live_preview__",x1:start.x,y1:start.y,x2:end.x,y2:end.y,
      stroke:d.color,strokeWidth:1,lineOpacity:1,startMarker:"none",endMarker:"none",
      dimension:{mode:App.state.calibrating?"quick":d.mode,scale:pageScale(page),unit:d.unit,digits:d.digits,offset:0}};
    if (start.circle || start.angle || start.polygon) {
      const result=App.advancedPreview(a,start,cursor);
      if (result) App.refreshMeasureValue(result);
      return result;
    }
    if (a.dimension.mode==="smart") a.dimension.mode="aligned";
    if (start.end) {
      const {n} = axes(a);
      a.dimension.offset=(cursor.x-start.x)*n.x+(cursor.y-start.y)*n.y;
    }
    App.refreshMeasureValue(a);
    return a;
  };

  App.insertMeasurement = async (page,cursor,event) => {
    const state=App.state;
    const start=state.firstPoint;
    const placing=start?.angle || start?.end || start?.circle;
    const hit=App.measureSnap?.(page,cursor,placing || event?.altKey) || {point:cursor};
    cursor=hit.point;
    if (!state.calibrating && App.smartMeasureClick?.(page,hit,defaults().mode)) return;
    if (!start || start.pageId!==page.id) {
      clear();
      state.firstPoint={...cursor,pageId:page.id};
      state.livePreviewPoint=cursor;
      return update();
    }
    const a=App.measurePreview(start,cursor,!!event?.shiftKey);
    const {mode,unit}=a.dimension;
    const {value}=App.dimensionGeometry(a);
    if (value<1e-10) return App.setStatus("Scegli un secondo punto diverso.");
    if (state.calibrating) {
      clear();
      state.calibrating=false;
      update();
      const raw=await App.showCustomPrompt("Distanza reale ("+unit+")", "", {
        title:"Calibra pagina",message:"Inserisci la distanza reale tra i due punti.",confirmText:"Applica scala"});
      if (raw!==null && App.getCurrentPage()===page) setScale(page,number(raw)*pageScale(page)/value);
      return;
    }
    if (mode==="quick") {
      clear();
      state.quickMeasure={...a,pageId:page.id};
      App.setStatus("Distanza misurata · "+App.dimensionGeometry(a).text);
      return update();
    }
    if (!start.end && mode!=="area") {
      start.end=point(a.x2,a.y2);
      state.livePreviewPoint=cursor;
      return update();
    }
    App.commitMeasurement(page,a);
  };
  App.commitMeasurement = (page,a) => {
    const state=App.state;
    el("SnapBadge").hidden=true;
    App.pushHistory("inserimento quota",{pageOnly:true});
    a.id=App.uid();
    if (state.activeGroupId) a.groupId=state.activeGroupId;
    page.annotations.push(a);
    state.selectedAnnId=a.id;
    state.selectedAnnIds=[a.id];
    clear();
    if (App.getSetting?.("keepToolActive")) {
      state.selectedAnnId=null;
      state.selectedAnnIds=[];
    }
    App.switchToSelectKeepSelection();
    changed();
    App.setStatus("Quota inserita · "+App.dimensionGeometry(a).text);
  };

  el("Snap").onchange=()=>{ App.state.measureSnapOff=!el("Snap").checked; el("SnapBadge").hidden=true; };
  el("Finish").onclick=()=>App.finishMeasurePolygon();
  el("Swap").onclick=()=>{
    const a=selection();
    if (!a || a.locked) return;
    App.pushHistory("raggio o diametro",{pageOnly:true});
    a.dimension={...a.dimension,mode:a.dimension.mode==="diameter"?"radius":"diameter"};
    changed();
  };
  el("Calibrate").onclick=()=>{
    const active=!App.state.calibrating;
    App.setTool("measure");
    App.state.calibrating=active;
    update();
  };
  el("Scale").onchange=()=>{
    const page=App.getCurrentPage();
    if (page) setScale(page,number(el("Scale").value));
    el("Scale").value=String(+pageScale(page).toPrecision(10)).replace(".",",");
  };
  for (const key of ["Mode","Unit","Digits","Color","Offset"]) {
    el(key).onchange=()=>{
      const a=selection();
      const raw=el(key).value;
      const name=key.toLowerCase();
      const value=key==="Offset"?number(raw)/mm:key==="Digits"?Number(raw):raw;
      if (key==="Offset" && (!Number.isFinite(value)||Math.abs(value)>1e6)) return update();
      if (a?.locked) return;
      if (a) {
        App.pushHistory("proprietà quota",{pageOnly:true});
        if (key==="Color") a.stroke=value;
        else a.dimension={...a.dimension,[name]:value};
        changed();
      } else {
        defaults()[name]=value;
        if (key==="Mode") clear();
        if (App.state.quickMeasure) App.state.quickMeasure.dimension[name]=value;
        update();
      }
    };
  }
  for (const key of ["Scale","Offset"]) {
    el(key).onkeydown=e=>{
      if (e.key==="Enter") { e.preventDefault(); e.target.blur(); }
    };
  }
})(window.PDFStudio);
