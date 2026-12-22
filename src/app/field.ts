// Project a breathing surface as luminous rings. No external assets or model calls.
export function animateField(canvas:HTMLCanvasElement, paused:boolean){
  const ctx=canvas.getContext("2d");
  if(!ctx)return;
  const c=ctx, pi=Math.PI, tau=pi*2;
  let frame=0, last=-100, visible=true, pointer=0, tilt=0, time=0;
  const aim=(e:PointerEvent)=>{pointer=e.offsetX/canvas.clientWidth-.5};
  const clear=()=>{pointer=0};
  function draw(){
    const w=canvas.width,h=canvas.height, r=Math.min(w*.31,h*.36);
    const t=time, phase=t*.55, lean=-.42+tilt*.38+.13*Math.sin(t*.4);
    c.clearRect(0,0,w,h);
    c.save(); c.translate(w*.5,h*.5); c.rotate(lean);
    c.globalCompositeOperation="lighter";
    const g=c.createLinearGradient(-r,-r,r,r);
    g.addColorStop(0,"#57faff");g.addColorStop(.36,"#30a0ff");g.addColorStop(.66,"#744cff");g.addColorStop(1,"#f5a4ff");
    c.strokeStyle=g; c.fillStyle=g;
    for(let j=0;j<155;j++){
      const a=j*2.39996+t*.027, d=r*(1.16+(j*71%131)/94);
      const s=(j%8===0?.009:.004)*r;
      c.globalAlpha=.26+.21*Math.sin(j+t);
      c.beginPath();c.arc(Math.cos(a)*d,Math.sin(a)*d*.78,s,0,tau);c.fill();
    }
    for(let j=0;j<3;j++){
      c.globalAlpha=.32;c.lineWidth=r*.002;
      const angle=.22+j*.29+Math.sin(t*.27)*.2;
      c.beginPath();c.ellipse(0,0,r*(1.4+j*.14),r*(.35+.09*j),angle,0,tau);c.stroke();
      const a=t*(.38+j*.08)+2.3*j;
      c.save();c.rotate(angle);
      c.shadowColor="#74fffa";c.shadowBlur=10;c.globalAlpha=1;
      c.beginPath();c.arc(Math.cos(a)*r*(1.4+j*.14),Math.sin(a)*r*(.35+.09*j),r*.019,0,tau);c.fill();c.restore();
    }
    for(let j=0;j<=78;j++){
      const lat=(j/78-.5)*pi, y=Math.sin(lat), k=Math.cos(lat);
      c.globalAlpha=.36+.46*Math.pow(Math.cos(lat*4-phase),4);
      c.lineWidth=r*.006;
      c.setLineDash(j%4?[r*.006,r*.021]:[]);
      c.lineDashOffset=-r*t*.018;
      c.beginPath();
      for(let i=0;i<=144;i++){
        const a=i*tau/144;
        const u=k*Math.cos(a),v=k*Math.sin(a);
        const wave=.14*Math.sin(a*3+lat*5+phase)+.085*Math.cos(2*a-2*lat-t*.8);
        const radius=1+wave*k;
        const x=u*radius, z=v*radius;
        const b=y+.22*k*Math.sin(2*a+lat*3+phase);
        const p=1+.09*z;
        c.lineTo(x*r*p,(b*.92+z*.39)*r*p);
      }
      c.closePath();c.stroke();
    }
    c.restore();
  }
  function tick(now:number){
    if(now-last>=33){time+=Math.min(50,now-last)*.001;last=now;tilt+=(pointer-tilt)*.08;draw()}
    if(visible&&!paused&&!document.hidden)frame=requestAnimationFrame(tick);
  }
  function restart(){
    cancelAnimationFrame(frame);
    if(visible&&!document.hidden){draw();if(!paused)frame=requestAnimationFrame(tick)}
  }
  const resize=new ResizeObserver(()=>{
    const ratio=Math.min(devicePixelRatio,2);
    canvas.width=Math.max(1,canvas.clientWidth*ratio);canvas.height=Math.max(1,canvas.clientHeight*ratio);restart();
  });
  const watch=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;restart()});
  resize.observe(canvas);watch.observe(canvas);
  canvas.addEventListener("pointermove",aim);canvas.addEventListener("pointerleave",clear);
  document.addEventListener("visibilitychange",restart);
  return ()=>{cancelAnimationFrame(frame);resize.disconnect();watch.disconnect();
    canvas.removeEventListener("pointermove",aim);canvas.removeEventListener("pointerleave",clear);
    document.removeEventListener("visibilitychange",restart)};
}
