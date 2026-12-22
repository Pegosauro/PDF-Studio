/* Snap in displayed page coordinates. The native index already accounts for
   transforms, page rotation and crop. Never use a bounding box as a circle. */
(function (App) {
  const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
  const cross=(a,b)=>a.x*b.y-a.y*b.x;
  const dot=(a,b)=>a.x*b.x+a.y*b.y;
  const at=(a,u,t)=>({x:a.x+u.x*t,y:a.y+u.y*t});
  const len=v=>Math.hypot(v.x,v.y);
  const dist=(a,b)=>len(sub(a,b));
  const nearest=(p,a,b)=>{
    const u=sub(b,a);
    return at(a,u,Math.min(1,Math.max(0,dot(sub(p,a),u)/(dot(u,u)||1))));
  };
  App.measureIntersection=(l,r,extend=false)=>{
    const u=sub(l.b,l.a), v=sub(r.b,r.a), delta=sub(r.a,l.a);
    const det=cross(u,v);
    if (Math.abs(det)<=1e-8*len(u)*len(v)) return null;
    const t=cross(delta,v)/det, s=cross(delta,u)/det;
    if (!extend && (t<0||t>1||s<0||s>1)) return null;
    return at(l.a,u,t);
  };

  // Circumcentre from three well-separated samples, validated against every
  // sample, including the direction of travel. Reject ellipses and flat runs.
  App.fitMeasureCircle=points=>{
    if (points.length<9) return null;
    const a=points[0];
    let b=a;
    for (const p of points) if (dist(a,p)>dist(a,b)) b=p;
    const u=sub(b,a);
    let v={x:0,y:0};
    for (const p of points) if (Math.abs(cross(u,sub(p,a)))>Math.abs(cross(u,v))) v=sub(p,a);
    const det=2*cross(u,v);
    if (Math.abs(det)<.04*dot(u,u) || !det) return null;
    const center={x:a.x+(dot(u,u)*v.y-dot(v,v)*u.y)/det,
      y:a.y+(u.x*dot(v,v)-v.x*dot(u,u))/det};
    const radius=dist(center,a);
    if (!Number.isFinite(radius) || radius<.05) return null;
    let sweep=0,prev;
    for (const p of points) {
      const w=sub(p,center);
      if (Math.abs(len(w)-radius)>radius*.0015) return null;
      if (prev) {
        const angle=Math.atan2(cross(prev,w),dot(prev,w));
        if (Math.abs(angle)>.42 || angle*sweep < -1e-7) return null;
        sweep+=angle;
      }
      prev=w;
    }
    if (Math.abs(sweep)<.26 || Math.abs(sweep)>2*Math.PI+.002) return null;
    return {center,radius,closed:dist(a,points.at(-1))<radius*.002};
  };
  const cached=new WeakMap();
  function paths(entry,page) {
    if (cached.has(entry)) return cached.get(entry);
    const o=entry.object;
    const runs=[];
    const append=(points,curves=[])=>{
      const circle=curves.length || points.length>=25 ? App.fitMeasureCircle(points) : null;
      if (circle || !curves.length) { runs.push({points,circle}); return; }
      let last=0;
      for (const i of curves) {
        if (i>last) runs.push({points:points.slice(last,i+1)});
        const part=points.slice(i,i+17);
        runs.push({points:part,circle:App.fitMeasureCircle(part),curve:true});
        last=i+16;
      }
      if (last<points.length-1) runs.push({points:points.slice(last)});
    };
    if (entry.stroke) append(entry.stroke.points,o.curveStarts);
    else if (o.measurePaths) {
      const m=App.multiplyPdfMatrices(page.nativePdfViewportTransform,App.getNativePdfObjectTransform(o));
      for (const run of o.measurePaths) {
        const points=[];
        for (let i=0;i<run.points.length;i+=2) points.push(App.transformPdfPoint(m,run.points[i],run.points[i+1]));
        append(points,run.curves);
      }
    }
    cached.set(entry,runs);
    return runs;
  }

  App.prepareMeasureSnap=async page=>{
    if (!page || page.blank || !page.sourceBytes) return;
    try { await App.prepareNativePdfObjectsForPage(page,{silent:true}); }
    catch { if (App.getCurrentPage()===page) App.setStatus("Aggancio PDF non disponibile. Puoi misurare manualmente."); }
  };

  App.measureSnap=(page,p,free=false)=>{
    if (free || App.state.measureSnapOff) return {point:p};
    const tol=9/App.state.zoom;
    let best=null,edge=null;
    const near=[];
    function offer(point,label,extra={}) {
      const distance=dist(p,point);
      if (distance<=tol && (!best || distance<best.distance-1e-6)) best={point,label,distance,...extra};
    }
    function circle(c,points) {
      const v=sub(p,c.center);
      offer(c.center,"Centro");
      if (!c.closed) {
        offer(points[0],"Estremo");offer(points.at(-1),"Estremo");
        if (!points.some((b,i)=>i && dist(nearest(p,points[i-1],b),p)<=tol)) return;
      }
      const distance=Math.abs(len(v)-c.radius);
      if (len(v) && distance<=tol && (!edge||distance<edge.distance)) {
        edge={distance,point:at(c.center,v,c.radius/len(v)),circle:c,label:c.closed?"Cerchio · Ø":"Arco · R"};
      }
    }
    function path(points) {
      for (let i=1;i<points.length;i++) {
        const a=points[i-1],b=points[i];
        if (dist(a,b)<1e-6) continue;
        const point=nearest(p,a,b),distance=dist(point,p);
        if (distance>tol) continue;
        const segment={a,b};
        offer(a,"Estremo");offer(b,"Estremo");
        near.push({segment,distance});
        if (!edge || distance<edge.distance) edge={point,segment,distance,label:"Segmento"};
      }
    }
    const rect={x:p.x-tol,y:p.y-tol,w:2*tol,h:2*tol};
    for (const entry of App.queryNativePdfObjectSpatialIndex?.(page,rect)||[]) {
      if (entry.object.kind!=="vector") continue;
      for (const run of paths(entry,page)) {
        if (run.circle) circle(run.circle,run.points);
        else if (!run.curve) path(run.points);
        else { offer(run.points[0],"Estremo");offer(run.points.at(-1),"Estremo"); }
      }
    }
    for (const a of page.annotations) {
      if (a.dimension) continue;
      if (a.type==="ellipse" && Math.abs(a.w-a.h)<.001 && a.w>0) {
        circle({center:{x:a.x+a.w/2,y:a.y+a.h/2},radius:a.w/2,closed:true});
      } else if (["line","arrow","rect"].includes(a.type)) {
        const pts=App.getAnnotationVisualCorners(a);
        if (a.type==="rect") pts.push(pts[0]);
        path(pts);
      }
    }
    near.sort((a,b)=>a.distance-b.distance);
    for (let i=0;i<Math.min(near.length,32);i++) for(let j=0;j<i;j++) {
      const hit=App.measureIntersection(near[i].segment,near[j].segment);
      if (hit) offer(hit,"Intersezione");
    }
    return best || edge || {point:p};
  };

  App.showMeasureSnap=event=>{
    const badge=document.getElementById("measureSnapBadge");
    if (App.state.tool!=="measure" || !App.isEventInsideStagePage(event) || App.state.drag) {
      badge.hidden=true;return;
    }
    const page=App.getCurrentPage();
    if (!page) return;
    const hit=App.measureSnap(page,App.screenToPdfPoint(event),event.altKey);
    const start=App.state.firstPoint;
    const guide=start?.end || start?.circle || start?.angle;
    badge.hidden=!hit.label || !!guide;
    if (badge.hidden) return;
    const box=App.els.stage.getBoundingClientRect(), visible=App.getVisibleRect();
    badge.style.left=box.left+(hit.point.x-visible.x)*App.state.zoom+"px";
    badge.style.top=box.top+(hit.point.y-visible.y)*App.state.zoom+"px";
    badge.textContent=hit.label;
  };
})(window.PDFStudio);
