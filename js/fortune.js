import { pickFortuneAnswer } from "./features/fortuneAnswers.js";
const container = document.getElementById("fortuneScene");
const form = document.getElementById("fortuneForm");
const button = document.getElementById("fortuneAsk");
const answer = document.getElementById("fortuneAnswer");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let busy = false, timer, impulse = 0, animateScene = () => {};

form.addEventListener("submit", event => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  button.disabled = true;
  answer.classList.add("is-thinking");
  answer.textContent = "…";
  impulse = 1;
  animateScene();
  timer = setTimeout(() => {
    answer.textContent = pickFortuneAnswer();
    answer.classList.remove("is-thinking");
    busy = false;
    button.disabled = false;
  }, reduced.matches ? 100 : 1600);
});

async function createScene() {
  const THREE = await import("../vendor/three/three.module.min.js");
  const renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x0b0d0f, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 50);
  camera.position.set(0, .1, 7.5);
  scene.add(new THREE.HemisphereLight(0xe4efff, 0x27342d, 2.4));
  const light = new THREE.DirectionalLight(0xffdfaa, 4);
  light.position.set(-3,4,5);
  scene.add(light);
  const rim = new THREE.DirectionalLight(0x69c4bb, 3);
  rim.position.set(4,-1,-2);
  scene.add(rim);
  const geometry = new THREE.IcosahedronGeometry(1.65, 0);
  const palette = [0x731635,0x263e3a,0x27343f,0x3c2430,0x1d282c];
  const colors = [];
  for (let i=0;i<geometry.attributes.position.count;i++) {
    const color = new THREE.Color(palette[Math.floor(i/3)%palette.length]);
    colors.push(color.r,color.g,color.b);
  }
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  const material = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.32, metalness:.65, flatShading:true });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry,material));
  const edges = new THREE.EdgesGeometry(geometry);
  const edgeMaterial = new THREE.LineBasicMaterial({ color:0xd9ba7b, transparent:true, opacity:.65 });
  group.add(new THREE.LineSegments(edges,edgeMaterial));
  scene.add(group);
  const canvas = renderer.domElement;
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label","Многогранный шар судьбы");
  container.append(canvas);
  let frame=0, last=0, visible=true, disposed=false, drag=null;
  const draw = time => {
    frame=0;
    const dt=Math.min(.05,Math.max(0,(time-last)/1000));
    last=time;
    if (!reduced.matches && !drag) {
      group.rotation.y += dt*(.28+impulse*7);
      group.rotation.x += dt*(.11+impulse*3);
      impulse=Math.max(0,impulse-dt*.65);
    }
    renderer.render(scene,camera);
    if (visible && !document.hidden && !reduced.matches && !disposed) frame=requestAnimationFrame(draw);
  };
  const start = () => { if (!frame && !disposed && visible && !document.hidden) { last=performance.now(); frame=requestAnimationFrame(draw); } };
  animateScene=start;
  const resize = () => {
    const {width,height}=container.getBoundingClientRect();
    camera.aspect=width/Math.max(1,height);
    camera.position.z=camera.aspect<1 ? 8.5 : 7.5;
    camera.updateProjectionMatrix();
    renderer.setSize(width,height,false);
    start();
  };
  const observer=new ResizeObserver(resize);
  observer.observe(container);
  const visibility=new IntersectionObserver(entries => {
    visible=entries[0].isIntersecting;
    if (!visible) { cancelAnimationFrame(frame); frame=0; } else start();
  });
  visibility.observe(container);
  const onVisibility=()=>{ if (document.hidden) { cancelAnimationFrame(frame); frame=0; } else start(); };
  document.addEventListener("visibilitychange",onVisibility);
  reduced.addEventListener("change",start);
  canvas.addEventListener("pointerdown",event=>{drag={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);});
  canvas.addEventListener("pointermove",event=>{
    if (!drag || drag.id!==event.pointerId) return;
    group.rotation.y+=(event.clientX-drag.x)*.012;
    group.rotation.x+=(event.clientY-drag.y)*.012;
    drag.x=event.clientX;drag.y=event.clientY;start();
  });
  const end=()=>{drag=null;};
  canvas.addEventListener("pointerup",end);canvas.addEventListener("pointercancel",end);
  canvas.addEventListener("webglcontextlost",event=>{event.preventDefault();cancelAnimationFrame(frame);frame=0;});
  canvas.addEventListener("webglcontextrestored",start);
  resize();
  window.addEventListener("pagehide",event=>{
    if (event.persisted) { cancelAnimationFrame(frame); frame=0; return; }
    disposed=true;cancelAnimationFrame(frame);clearTimeout(timer);
    observer.disconnect();visibility.disconnect();
    document.removeEventListener("visibilitychange",onVisibility);
    reduced.removeEventListener("change",start);
    geometry.dispose();edges.dispose();material.dispose();edgeMaterial.dispose();renderer.dispose();
  });
  window.addEventListener("pageshow",start);
}
createScene().catch(() => {
  const notice=document.createElement("p");
  notice.textContent="3D недоступно в этом браузере";
  notice.style.cssText="position:absolute;inset:45% 0 auto;text-align:center;color:#b6bcc2";
  container.append(notice);
});
