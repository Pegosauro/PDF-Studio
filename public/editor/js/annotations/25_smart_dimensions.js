(function (App) {
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const polar=(p,t,r)=>({x:p.x+r*Math.cos(t),y:p.y+r*Math.sin(t)});
  const bearing=(p,q)=>Math.atan2(q.y-p.y,q.x-p.x);
  const difference=t=>Math.atan2(Math.sin(t),Math.cos(t));
  const xy=p=>({x:p.x,y:p.y});
  const first=a=>({x:a.x1,y:a.y1});
  const second=a=>({x:a.x2,y:a.y2});
  const arrow=(lines,tip,t)=>{
    for (const side of [-.32,.32]) lines.push([tip,polar(tip,t+side,6)]);
  };

  App.measureAngle=(one,two)=>{
    const vertex=App.measureIntersection(one.segment,two.segment,true);
    if (!vertex || ![one,two].every(hit=>dist(hit.point,vertex)>.001)) return null;
    const direction=bearing(vertex,one.point);
    const sweep=difference(bearing(vertex,two.point)-direction);
    if (Math.abs(Math.sin(sweep))<.001) return null;
    return {vertex,direction,sweep};
  };

  App.simpleMeasurePolygon=pts=>{
    if (pts.length<3) return false;
    const edges=pts.map((a,i)=>({a,b:pts[(i+1)%pts.length]}));
    let area=0;
    for (const [i,e] of edges.entries()) {
      if (dist(e.a,e.b)<1e-6) return false;
      area+=e.a.x*e.b.y-e.b.x*e.a.y;
      for (let j=i+2;j<edges.length;j++) {
        if (!i && j===edges.length-1) continue;
        const f=edges[j];
        if (App.measureIntersection(e,f) ||
            App.distancePointToSegment(f.a.x,f.a.y,e.a.x,e.a.y,e.b.x,e.b.y)<1e-6 ||
            App.distancePointToSegment(e.a.x,e.a.y,f.a.x,f.a.y,f.b.x,f.b.y)<1e-6) return false;
      }
    }
    return Math.abs(area)>1e-6;
  };

  // Store vertices relative to the first edge, so clipboard offsets, page
  // rotation and group transformations operate on the existing two handles.
  App.measurePolygonData=pts=>{
    const a=pts[0], b=pts[1];
    const x=b.x-a.x,y=b.y-a.y,k=x*x+y*y || 1;
    return pts.map(p=>[((p.x-a.x)*x+(p.y-a.y)*y)/k,((p.y-a.y)*x-(p.x-a.x)*y)/k]);
  };
  App.smartGeometry=(a,factor,unit,format)=>{
    const d=a.dimension,p=first(a),q=second(a),lines=[];
    const angle=bearing(p,q),radius=dist(p,q);
    let center,text,value;
    if (d.mode==="polygon") {
      const dx=q.x-p.x,dy=q.y-p.y;
      const pts=d.vertices.map(([x,y])=>({x:p.x+dx*x-dy*y,y:p.y+dy*x+dx*y}));
      let sum=0,length=0,cx=0,cy=0;
      for (const [i,b] of pts.entries()) {
        const c=pts[(i+1)%pts.length];
        const cross=b.x*c.y-c.x*b.y;
        sum+=cross; length+=dist(b,c);
        cx+=(b.x+c.x)*cross; cy+=(b.y+c.y)*cross;
        lines.push([b,c]);
      }
      value=Math.abs(sum)*factor*factor/2;
      center=Math.abs(sum)>1e-6?{x:cx/(3*sum),y:cy/(3*sum)}:q;
      text="A "+format(value)+" "+unit+"²   ·   P "+format(length*factor)+" "+unit;
    } else if (d.mode==="angle") {
      value=Math.abs(d.sweep)*180/Math.PI;
      text=format(value)+"°";
      const r=Math.max(10,radius),end=angle+d.sweep;
      lines.push([p,polar(p,angle,r+4)],[p,polar(p,end,r+4)]);
      const steps=Math.max(8,Math.ceil(Math.abs(d.sweep)*24));
      for(let i=0;i<steps;i++) lines.push([polar(p,angle+d.sweep*i/steps,r),polar(p,angle+d.sweep*(i+1)/steps,r)]);
      const turn=Math.sign(d.sweep)*Math.PI/2;
      arrow(lines,polar(p,angle,r),angle+turn);
      arrow(lines,polar(p,end,r),end-turn);
      center=polar(p,angle+d.sweep/2,r+14);
    } else {
      const diameter=d.mode==="diameter";
      value=radius*factor*(diameter?2:1);
      text=(diameter?"Ø ":"R ")+format(value)+" "+unit;
      const opposite=polar(p,angle,-radius);
      lines.push([diameter?opposite:p,q]);
      arrow(lines,q,angle+Math.PI);
      if (diameter) arrow(lines,opposite,angle);
      const elbow=polar(q,angle+d.leader,Math.max(10,d.reach));
      const sign=Math.cos(angle+d.leader)>=0?1:-1;
      const end={x:elbow.x+sign*9,y:elbow.y};
      lines.push([q,elbow],[elbow,end]);
      center={x:end.x+sign*(text.length*2.85+3),y:end.y};
    }
    return {lines,center,text,value,w:text.length*5.7+6,h:14};
  };

  App.advancedPreview=(a,start,cursor)=>{
    const d=a.dimension;
    if (start.circle) {
      const c=start.circle.center;
      Object.assign(a,{x1:c.x,y1:c.y,x2:start.x,y2:start.y});
      d.mode=start.circle.closed?"diameter":"radius";
      d.leader=bearing(start,cursor)-bearing(c,start);
      d.reach=dist(start,cursor);
    } else if (start.angle) {
      const {vertex,direction,sweep}=start.angle;
      const q=polar(vertex,direction,Math.max(10,dist(vertex,cursor)));
      Object.assign(a,{x1:vertex.x,y1:vertex.y,x2:q.x,y2:q.y});
      Object.assign(d,{mode:"angle",sweep});
    } else if (start.polygon) {
      const pts=[...start.polygon];
      if (dist(cursor,pts.at(-1))>.001 && dist(cursor,start)>.001) pts.push(xy(cursor));
      if (pts.length<2) return null;
      a.x2=pts[1].x;a.y2=pts[1].y;
      d.mode="polygon";
      d.vertices=App.measurePolygonData(pts);
    } else return null;
    return a;
  };

  App.smartMeasureClick=(page,hit,mode)=>{
    const state=App.state, p=hit.point;
    let s=state.firstPoint;
    if (s?.pageId!==page.id) s=null;
    const pending=()=>{
      state.firstPoint=s;
      state.livePreviewPoint=xy(p);
      state.quickMeasure=null;
      App.renderOverlay();App.syncMeasurePanel(null);
      return true;
    };
    if (mode==="polygon") {
      if (!s) {
        s={...p,pageId:page.id,polygon:[xy(p)]};
        return pending();
      }
      const points=s.polygon;
      if (points.length>=3 && dist(s,p)<9/state.zoom) {
        App.finishMeasurePolygon();return true;
      }
      if (dist(points.at(-1),p)>.01 && dist(s,p)>.01) points.push(xy(p));
      return pending();
    }
    if (mode!=="smart") return false;
    if (!s) {
      s={...p,pageId:page.id,circle:hit.circle,segment:hit.segment};
      return pending();
    }
    if (s.angle || s.circle) {
      App.commitMeasurement(page,App.measurePreview(s,p,false));
      return true;
    }
    if (!s.end && s.segment && hit.segment) {
      const angle=App.measureAngle({point:s,segment:s.segment},hit);
      if (angle) { s.angle=angle; return pending(); }
    }
    return false;
  };
  App.finishMeasurePolygon=()=>{
    const s=App.state.firstPoint, page=App.getCurrentPage();
    if (!s?.polygon || s.pageId!==page?.id) return;
    if (!App.simpleMeasurePolygon(s.polygon)) {
      App.showToast("Servono almeno tre vertici e un contorno senza incroci.","warning");return;
    }
    App.commitMeasurement(page,App.measurePreview(s,s,false));
  };
})(window.PDFStudio);
