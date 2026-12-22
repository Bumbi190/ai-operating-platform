// These sources run inside the sandbox and in the offline export. No project data is interpolated into JS.
export const common = String.raw`const host=document.currentScript.previousElementSibling
const root=host.attachShadow({mode:'closed'})
root.append(host.querySelector('template').content)
const $=id=>root.getElementById(id)
const lightDevice=navigator.hardwareConcurrency<=2||navigator.deviceMemory<=2||navigator.connection?.saveData
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const ease=x=>{const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t)}
const story=$('story'),stage=$('stage')
let pending=false
function requestDraw(){
  if(!pending){ pending=true;requestAnimationFrame(paint) }
}
function paint(now){
  pending=false
  const box=story.getBoundingClientRect()
  if(box.bottom<=0||box.top>=innerHeight)return
  const w=stage.clientWidth,h=stage.clientHeight
  if(!w||!h)return
  const progress=reduced.matches?1:Math.min(1,Math.max(0,-box.top/Math.max(1,box.height-h)))
  draw(progress,w,h,w<700 && h>w*.78,now)
}`

export const drive =
  String.raw`function makeCar(canvas,img,dirty,flat){
  function coupeMesh() {
    const top = [[570, 482], [576, 473], [599, 446], [608, 411], [619, 385], [634, 365], [656, 347], [679, 336], [712, 328], [761, 322], [800, 320], [892, 321], [958, 324], [993, 316], [999, 305], [1010, 296], [1032, 290], [1128, 204], [1142, 198], [1170, 191], [1215, 183], [1270, 176], [1340, 170], [1392, 170], [1448, 177], [1504, 189], [1558, 207], [1612, 234], [1657, 266], [1691, 300], [1721, 338], [1761, 350], [1806, 370], [1830, 387], [1843, 404], [1851, 436], [1867, 451]];
    const base = [[570, 524], [580, 579], [573, 596], [581, 603], [608, 609], [678, 615], [695, 625], [715, 632], [804, 632], [822, 622], [1157, 622], [1175, 638], [1195, 648], [1288, 651], [1318, 648], [1343, 634], [1364, 605], [1537, 588], [1648, 581], [1667, 606], [1691, 617], [1772, 619], [1794, 613], [1811, 593], [1829, 553], [1852, 537], [1861, 509], [1867, 470]].sort((a, b) => a[0] - b[0]);
    const outline=new Path2D()
    for(const [x,y] of [...top,...base.slice().reverse()])outline.lineTo(x,y)
    outline.closePath()
    canvas.carOutline=outline
    const shell = [[570, 78, 78, 78], [686, 33, 146, 127], [846, 60, 234, 203], [985, 20, 278, 249], [1100, -118, 294, 250], [1250, -145, 206, 191], [1400, -182, 128, 119], [1550, -222, 22, 20], [1720, -275, -105, -106], [1867, -281, -281, -281]];
    const sample = (list, x, col = 1) => {
      let i = 1;
      while (i < list.length - 1 && x > list[i][0]) i++;
      const a = list[i - 1], b = list[i];
      return a[col] + (b[col] - a[col]) * (x - a[0]) / (b[0] - a[0]);
    };
    const v = [], idx = [];
    const add = (x, y, z, kind = 0, ox = 0, oy = 0) => v.push(x, y, z, kind, ox, oy);
    const zAt = (x, t) => {
      const a = sample(shell, x, 1), b = sample(shell, x, 2), c = sample(shell, x, 3);
      return t < 0.58 ? a + (b - a) * Math.sin(t / 0.58 * Math.PI * 0.5) : b + (c - b) * Math.pow((t - 0.58) / 0.42, 2);
    };
    const xs = [...new Set([...top, ...base, ...shell].map((a) => a[0]).concat(Array.from({ length: 64 }, (_, i) => 580 + i * 20)))].sort((a, b) => a - b);
    const steps = 16;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], a = sample(top, x), b = sample(base, x);
      for (let j = 0; j <= steps; j++) {
        const t = j / steps, q2 = i * (steps + 1) + j;
        add(x, a + (b - a) * t, zAt(x, t));
        if (i && j) idx.push(q2 - steps - 2, q2 - 1, q2, q2 - steps - 2, q2, q2 - steps - 1);
      }
    }
    const shellCount = idx.length;
    for (const [x, y, rx, ry, z] of [[1296, 514, 69, 111, 181], [1777, 508, 41, 88, -144]]) {
      const q2 = v.length / 6;
      add(x, y, z, 1, 0, 0);
      for (let k = 0; k <= 96; k++) {
        const a = 2 * Math.PI * k / 96;
        add(x, y, z + 6, 1, rx * Math.cos(a), ry * Math.sin(a));
        if (k) idx.push(q2, q2 + k, q2 + k + 1);
      }
    }
    const carCount = idx.length;
    const q = v.length / 6;
    for (const [x, y] of [[260, 569], [2110, 569], [260, 900], [2110, 900]]) add(x, y, 0, 2);
    idx.push(q, q + 1, q + 3, q, q + 2, q + 3);
    return { vertices: new Float32Array(v), indices: new Uint16Array(idx), shellCount, carCount, outline };
  }
  function createRenderer(canvas, photo2) {
    const context = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: "low-power" });
    if (!context) return null;
    const gl = context;
    const program = gl.createProgram();
    function compile(type, src) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? "shader");
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    compile(gl.VERTEX_SHADER, ` +
  '`' +
  String.raw`
  attribute vec3 pos;attribute float mode;attribute vec2 offset;
  uniform vec2 screen,center;
  uniform float scale,yaw,roll,travel,aspect;
  varying vec2 uv; varying float part;
  void main(){
    vec2 p=pos.xy;
    uv=p+offset;part=mode;
    if(mode==1.){
      // Rotate in each wheel's local plane before projecting its ellipse.
      vec2 radii=pos.x<1500.?vec2(69.,111.):vec2(41.,88.);
      vec2 face=offset/radii;
      float c=cos(roll),s=sin(roll);
      vec2 w=vec2(c*face.x+s*face.y,-s*face.x+c*face.y);
      p+=radii*w;
    }
    if(mode>2.5)p=vec2(1220.,410.)+(p-vec2(971.,404.5))*vec2(1.,aspect);
    const float focal=2420.;
    float z=pos.z;
    vec2 at=(p-vec2(1220.,410.))*(1.-z/focal);
    float c=cos(yaw),s=sin(yaw);
    vec3 cam=vec3(c*at.x+s*z,at.y,-s*at.x+c*z);
    float depth=1.-cam.z/focal;
    vec2 projected=cam.xy/depth;
    projected.y+=travel*clamp((1220.-p.x)/600.,-1.,1.);
    vec2 clip=(center+scale*projected)/screen*2.-1.;
    gl_Position=vec4(clip.x,-clip.y,0.,1.);
  }` +
  '`' +
  String.raw`);
    compile(gl.FRAGMENT_SHADER, ` +
  '`' +
  String.raw`
  precision highp float;uniform sampler2D body;
  uniform float phase,weight,divide; uniform sampler2D dirt;
  varying vec2 uv;varying float part;
  float gauss(vec2 d){return exp(-dot(d,d));}
  void main(){
    if(part>2.5){gl_FragColor=texture2D(body,uv/vec2(1942.,809.));gl_FragColor.a*=weight;}else if(part>1.5){
      vec2 g=uv;
      float floorY=642.-max(g.x-1296.,0.)*.057;
      float h=g.y-floorY;
      float core=.98*gauss((g-vec2(1180.,621.))/vec2(659.,48.));
      float a=gauss(vec2((g.x-1288.)/117.,h/13.));
      float b=gauss(vec2((g.x-1750.)/88.,h/11.));
      float glow=max(h,0.);
      float stripe=sin(g.y*1.72)+sin(g.y*2.08)*.65+sin(g.y*.49);
      float head=gauss(vec2((g.x-959.+glow*.52+stripe*19.)/141.,glow/145.))
                +gauss(vec2((g.x-575.+glow*.52+stripe*15.)/70.,glow/119.));
      float light=head*smoothstep(0.,29.,h)*(.45+.114*stripe);
      // A broken reflection at the tyre contact plane. Ripples get wider
      // towards the camera, with increasing falloff away from the floor.
      float rise=glow*.94;
      vec2 reflected=vec2(g.x+stripe*(3.+glow*.043),floorY-rise+4.*sin(g.y*.219));
      vec2 uvFloor=reflected/vec2(1942.,809.);
      vec3 mirror=mix(texture2D(body,uvFloor).rgb,texture2D(dirt,uvFloor).rgb,1.-smoothstep(divide-1.,divide+1.,reflected.x));
      float mirrorA=smoothstep(562.,637.,g.x)*(1.-smoothstep(1785.,1866.,g.x))*smoothstep(0.,24.,h)*(1.-smoothstep(42.,229.,h));
      float fade=1.-smoothstep(154.,249.,h);
      light*=fade;
      mirrorA*=.34+.055*stripe;
      gl_FragColor=vec4(vec3(.71,.81,1.)*light*1.55+mirror*mirrorA*1.8,min(1.,core+a+b+light+mirrorA)*weight);
    }else{
      vec2 st=uv/vec2(1942.,809.);
      vec3 color=mix(texture2D(body,st).rgb,texture2D(dirt,st).rgb,1.-smoothstep(divide-1.,divide+1.,uv.x));
      color*=vec3(1.-.038*phase,1.,1.+.055*phase);
      float side=uv.x+uv.y*.39-410.-phase*2050.;
      float glint=exp(-side*side/10500.)*sin(phase*3.141593);
      color+=glint*vec3(.11,.15,.22)*smoothstep(.055,.34,color.b);
      gl_FragColor=vec4(color,weight);
    }
  }` +
  '`' +
  String.raw`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? "program");
    gl.useProgram(program);
    const mesh = coupeMesh();
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    for (const [key, n, at] of [["pos", 3, 0], ["mode", 1, 12], ["offset", 2, 16]]) {
      const i = gl.getAttribLocation(program, key);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 24, at);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const coord of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, coord, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo2);
    gl.uniform1i(gl.getUniformLocation(program,'body'),0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,dirty);
    gl.uniform1i(gl.getUniformLocation(program,'dirt'),1);
    if (gl.getError() !== gl.NO_ERROR) return null;
    const u = {};
    for (const k of ["aspect", "screen", "center", "scale", "yaw", "roll", "travel", "phase", "weight", "divide"]) u[k] = gl.getUniformLocation(program, k);
    return ({ w, h, x, y, scale, phase, weight, divide }) => {
      const ratio = Math.min(lightDevice?1:w<700?1.35:1.65, devicePixelRatio, Math.sqrt(235e4 / (w * h)));
      const cw = Math.round(w * ratio), ch = Math.round(h * ratio);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        gl.viewport(0, 0, cw, ch);
      }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(u.screen, w, h);
      gl.uniform2f(u.center, x, y);
      gl.uniform1f(u.scale, scale);
      const arc = Math.sin(phase * Math.PI);
      gl.uniform1f(u.phase, phase);
      gl.uniform1f(u.weight, weight);gl.uniform1f(u.divide,divide);
      gl.uniform1f(u.aspect, photo2.naturalHeight * 1942 / (photo2.naturalWidth * 809));
      gl.uniform1f(u.yaw, -.104 * arc);
      gl.uniform1f(u.travel, 12 * arc + 3 * Math.sin(phase * 4 * Math.PI) * arc);
      gl.uniform1f(u.roll, -phase * Math.PI * 2);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length - mesh.carCount, gl.UNSIGNED_SHORT, mesh.carCount * 2);
      gl.drawElements(gl.TRIANGLES, mesh.carCount, gl.UNSIGNED_SHORT, 0);
    };
  }
let draw
try{draw=createRenderer(canvas,img)}catch{draw=null}
canvas.hidden=!draw
flat.hidden=!!draw
if(draw)return draw
return fallbackDriver(flat,img,dirty,coupeMesh().outline)
}
function fallbackDriver(flat,img,dirty,outline){
 const c=flat.getContext('2d')
 return ({w,h,x,y,scale,phase,divide})=>{
  const ratio=Math.min(lightDevice?1:w<700?1.35:1.7,devicePixelRatio,Math.sqrt(2350000/(w*h)))
  if(flat.width!==Math.round(w*ratio)||flat.height!==Math.round(h*ratio)){
   flat.width=Math.round(w*ratio);flat.height=Math.round(h*ratio)
  }
  c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h)
  c.save();c.translate(x,y);c.scale(scale,scale);c.rotate(-.015*Math.sin(Math.PI*phase));c.translate(-1220,-410)
  c.clip(outline);c.drawImage(img,0,0,1942,809)
  if(phase>0&&phase<1){
   for(const [cx,cy,rx,ry] of [[1296,514,69,111],[1777,508,41,88]]){
    c.save();c.translate(cx,cy);c.scale(rx/ry,1);c.beginPath();c.arc(0,0,ry,0,Math.PI*2);c.clip()
    c.rotate(-phase*Math.PI*2);c.scale(ry/rx,1);c.drawImage(img,-cx,-cy,1942,809);c.restore()
   }
  }
  if(divide>570){c.beginPath();c.rect(0,0,divide,809);c.clip();c.drawImage(dirty,0,0,1942,809)}
  c.restore()
 }
}
const mesh=$('mesh'),flat=$('flat'),dirty=$('before'),clean=$('after'),split=$('split')
let render
mesh.addEventListener('webglcontextlost',event=>{
  event.preventDefault()
  render=fallbackDriver(flat,clean,dirty,mesh.carOutline)
  flat.hidden=false;mesh.hidden=true;requestDraw()
})
mesh.addEventListener('webglcontextrestored',()=>{render=null;requestDraw()})
split.oninput=requestDraw
function draw(t,w,h,small) {
  if(!clean.naturalWidth||!dirty.naturalWidth)return
  if(!render)render=makeCar(mesh,clean,dirty,flat)
  const d=ease(t/.78),arc=Math.sin(d*Math.PI),shift=ease((t-.05)/.67)
  const size=(small?Math.min(w*(.84+.07*d),1.04*h):Math.min(w*(.561+.047*d),1.08*h))*(1+arc*(small?.08:.18))
  const x=w*((small?.53-.04*d:.679-.337*d)-.025*arc)
  const y=h*((small?.585+.05*d:.49+.06*d)+arc*.055)
  const scale=size/1297
  $('garage').style.transform='translateY('+(-100*shift)+'%)'
  $('garage').style.opacity=1-ease((t-.17)/.38)
  $('bay').style.transform='translateY('+(100-100*shift)+'%)'
  $('bay').style.opacity=ease((t-.21)/.39)
  $('copy').style.opacity=1-ease(t/.24)
  $('end').style.opacity=ease((t-.66)/.16)
  $('shadow').style.cssText='width:'+size+'px;height:'+size*.094+'px;left:'+x+'px;top:'+(y+scale*219)+'px'
  const arrival=ease((t-.76)/.1),pct=arrival*Number(split.value)/100
  render({w,h,x,y,scale,phase:d,weight:1,divide:565+1310*pct})
  $('compare').hidden=arrival===0
  $('compare').style.cssText='left:'+(x-655*scale)+'px;top:'+(y-276*scale)+'px;width:'+(1310*scale)+'px;height:'+546*scale+'px;opacity:'+arrival
  split.disabled=arrival<.999
  split.setAttribute('aria-valuetext',split.value+' procent före polering')
  $('seam').style.left=pct*100+'%'
  $('cue').textContent=arrival<1?'Skrolla för att köra ↓':'Dra för att jämföra ↔'
}`

export const coffee = String.raw`// The base photo and canvas share one camera and a common 1816 × 866 image plane.
function espresso(canvas, photo) {
 const ctx=canvas.getContext('2d',{alpha:true}), PI=Math.PI,TAU=2*PI
 const {sin,cos,sqrt,pow}=Math
 const sat=x=>Math.min(1,Math.max(0,x)),smooth=x=>sat(x)**2*(3-2*sat(x))
 const cx=1348,left=1060,top=155
 let seed=21771,foam=null,seconds=0,level=0
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 function tile(w,h){
  const node=document.createElement('canvas');node.width=w;node.height=h;return node
 }
 function oval(x,y,rx,ry,c,fill=true){
  ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,TAU)
  if(fill){ctx.fillStyle=c;ctx.fill()}else{ctx.strokeStyle=c;ctx.stroke()}
 }
 function gradient(x,y,u,v,...stops){
  const g=ctx.createLinearGradient(x,y,u,v)
  for(const [a,c] of stops)g.addColorStop(a,c)
  return g
 }
 // Seeded, multiscale colour variation and oil droplets in the crema.
 function makeCrema(){
  const m=tile(760,240),p=m.getContext('2d'),img=p.createImageData(m.width,m.height)
  const lut=Float32Array.from({length:65536},()=>random())
  function noise(x,y){
   const i=Math.floor(x),j=Math.floor(y),a=smooth(x-i),b=smooth(y-j)
   function dot(u,v){return lut[(u&255)+256*(v&255)]}
   return (1-b)*(dot(i,j)*(1-a)+dot(i+1,j)*a)+b*(dot(i,j+1)*(1-a)+dot(i+1,j+1)*a)
  }
  for(let y=0;y<240;y++)for(let x=0;x<760;x++){
   const k=(y*760+x)*4,u=x/380-1,v=y/120-1,r=sqrt(u*u+v*v)
   const w=.43*noise(4*u,4*v)+.28*noise(u*8,v*8)+.19*noise(32*u,32*v)+.10*random()
   const ed=smooth((r-.7)*3.3),grain=(random()-.5)*22
   const shades=.30+.42*u-.17*v+.22*sin(8*v+3*u+6*w)+.68*w-.44*ed
   const a=20*noise(x/90,y/60)+10*sin(7*u+v)-8
   img.data[k]=152+shades*98+grain+a
   img.data[k+1]=60+shades*85+grain+a
   img.data[k+2]=13+shades*54+grain*.58+a
   img.data[k+3]=255
  }
  p.putImageData(img,0,0)
  for(let n=0;n<2900;n++){
   const ang=random()*TAU,r=n<1700?.997-.10*random()**3:sqrt(random()),x=380+380*cos(ang)*r,y=120+120*sin(ang)*r
   const size=.32+3.3*random()**6
   p.fillStyle='rgba(87,31,5,'+(.18+random()*.6)+')'
   p.beginPath();p.ellipse(x,y,size,size*.53,0,0,TAU);p.fill()
   p.strokeStyle='#ffde967d';p.lineWidth=.85;p.beginPath();p.ellipse(x,y,size,size*.63,0,.03,2.4);p.stroke()
  }
  return m
 }
 function surface(x,y,rx,ry){
  ctx.save();ctx.translate(x,y)
  ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,TAU);ctx.clip()
  ctx.drawImage(foam,-rx,-ry,2*rx,2*ry)
  const shine=gradient(-rx,0,rx,0,[0,'#1c070093'],[.25,'#4e170037'],[.53,'#ffb15622'],[.77,'#fff1c060'],[1,'#76390e33'])
  ctx.fillStyle=shine;ctx.fillRect(-rx,-ry,rx*2,ry*2)
  ctx.lineWidth=1.6;oval(0,0,rx-.6,ry-.4,'#ffe9b695',false)
  ctx.restore()
 }
 // Radius as a function of height, with a rounded bottom and tapered walls.
 const radius=y=>190-.087*(y-426)-51*pow(sat((y-587)/72),2.65)
 function body(y,rx,ry,volume){
  ctx.save();ctx.beginPath()
  ctx.moveTo(cx-rx,y)
  for(let t=y;t<658;t+=1.2)ctx.lineTo(cx-radius(t),t)
  ctx.bezierCurveTo(cx-96,695,cx+92,695,cx+radius(658),658)
  for(let t=658;t>y;t-=1.2)ctx.lineTo(cx+radius(t),t)
  ctx.lineTo(cx+rx,y);ctx.closePath();ctx.clip()
  ctx.fillStyle=gradient(cx-rx,0,cx+rx,0,[0,'#7a330c'],[.025,'#421605'],[.09,'#230b04'],[.23,'#271006'],[.47,'#160804'],[.62,'#190805'],[.86,'#240e06'],[.96,'#3e1505'],[1,'#8e3b0d'])
  ctx.fillRect(1120,400,460,310)
  const thickness=5+level*16
  // A freshly pulled shot is clearer along the edge and darker in the middle.
  for(let a=0;a<37;a++){
   const s=a/36
   const h=ry+thickness+(1-s)*Math.min(78,690-y)*.94
   ctx.globalAlpha=.001+.007*s
   oval(cx,y,rx+1,h,'#cc661b')
  }
  ctx.globalAlpha=1
  const rim=gradient(cx-rx,y,cx+rx,y,[0,'#692403'],[.07,'#b56320'],[.36,'#9a4914'],[.67,'#d58b39'],[.92,'#edae5a'],[1,'#af5a1a'])
  ctx.beginPath();ctx.moveTo(cx-rx,y)
  for(let i=0;i<=200;i++){
   const u=i*.01-1
   ctx.lineTo(cx+rx*u,y+ry*sqrt(Math.max(0,1-u*u))+thickness+1.6*sin(u*9+level*9)+.5*sin(50*u))
  }
  ctx.lineTo(cx+rx,y);ctx.closePath();ctx.fillStyle=rim;ctx.fill()
  ctx.globalAlpha=.48
  for(let n=0;n<370;n++){
   const q=specks[n],k=sqrt(1-q.u*q.u)
   oval(cx+rx*q.u,y+ry*k+q.v*(thickness-2)+1,q.a,q.a*.8,n%4?'#5c2405':'#ffd083')
  }
  ctx.globalAlpha=.88*smooth(volume*16)
  ctx.fillStyle=gradient(0,594,0,685,[0,'#1b080000'],[.7,'#170500b8'],[1,'#140400'])
  ctx.fillRect(1140,594,410,96)
  // The coffee is opaque. Paint a narrow reflection from the curved glass
  // instead of sampling the empty vessel and saucer through the coffee.
  ctx.globalAlpha=1
  const glint=gradient(0,y+ry,0,685,[0,'#ffe8c119'],[.35,'#ffd9a10e'],[1,'#ffb28500'])
  ctx.fillStyle=glint;ctx.fill(new Path2D('M1216 430 Q1225 572 1251 650 L1295 660 Q1268 519 1273 430 Z M1406 428 L1462 435 Q1457 550 1427 645 L1380 664 Z'))
  ctx.lineWidth=1.5;ctx.strokeStyle='#ffdcab30'
  ctx.stroke(new Path2D('M1227 464 Q1238 578 1253 609 M1500 451 Q1496 535 1479 592'))
  ctx.restore()
 }
 const specks=Array.from({length:370},()=>({u:random()*2-1,v:random(),a:.24+random()**3*1.05}))
 function impact(x,y,t,k,i){
  ctx.save();ctx.translate(x,y);ctx.scale(k,k*.29)
  const g=ctx.createRadialGradient(0,0,1,0,0,54)
  for(const [a,col] of [[0,'#230900'],[.23,'#471101'],[.37,'#833003'],[.56,'#b35711ad'],[.87,'#e89e4a36'],[1,'#ffb96100']])g.addColorStop(a,col)
  oval(0,0,55,55,g)
  for(let n=0;n<4;n++){
   const h=(t*.99+n/4+.13*i)%1
   ctx.globalAlpha=1-h;ctx.lineWidth=1.2
   ctx.strokeStyle='#ffe9bfb0';ctx.beginPath();ctx.arc(0,0,16+h*51,.2,2.2);ctx.stroke()
   ctx.strokeStyle='#953a06a3';ctx.beginPath();ctx.arc(0,0,17+h*51,2,5.63);ctx.stroke()
  }
  ctx.globalAlpha=1;oval(0,0,13,13,'#451301');oval(9,7,3,2,'#fff3b8')
  ctx.restore()
 }
 function pour(x,i,y,t){
  const start=237+i*.5,dy=y-start
  const startTime=.008+i*.006,fall=sat((level-startTime)/.064),stop=sat((level-.932-i*.006)/.055)
  if(fall<=0||stop>=1)return
  const endY=start+dy*fall**2,beginY=start+dy*stop**2
  const weight=smooth(.06+fall*2.9)*(1-stop*.73)
  if(fall>=1&&weight>.1)impact(x,y,t,weight,i)
  function offset(l){return .56*sin(17*l-8*t+i*3)*l+.33*sin(41*l-12*t)*l+(i?-.9:.9)*l}
  function r(l){return weight*(5.2+5.9*Math.exp(-l*17)+.45*sin(15*l-12*t)+.18*cos(22*t-31*l)+3.5*Math.exp(-45*(1-l)))}
  ctx.save();ctx.beginPath()
  for(let side of [-1,1])for(let n=0;n<=50;n++){
   const py=beginY+(endY-beginY)*(side===-1?n/50:1-n/50),l=(py-start)/dy
   ctx.lineTo(x+offset(l)+side*r(l),py)
  }
  ctx.closePath();ctx.clip()
  const w=Math.max(.2,5.9*weight)
  ctx.fillStyle=gradient(x-w,0,x+w,0,[0,'#421300'],[.18,'#763003'],[.41,'#ad5206'],[.67,'#d97d18'],[.83,'#ffd174'],[1,'#a04503'])
  ctx.fillRect(x-16,start-2,32,dy+5)
  ctx.fillStyle=gradient(0,start,0,start+dy,[0,'#160600cf'],[.14,'#74240055'],[.49,'#ffb73f09'],[.87,'#ffa83522'],[1,'#59200379'])
  ctx.fillRect(x-16,start-2,32,dy+5)
  for(let j=0;j<8;j++){
   const l=((t*1.56+j/8+i*.4)%1)**1.43
   ctx.fillStyle='#ffca752e';ctx.fillRect(x+offset(l)-1,start+dy*l,1.3,dy*.075)
  }
  ctx.restore()
  if(fall<1)oval(x,endY,Math.max(1,weight*6),weight*8,'#b56410')
 }
 function mist(t){
  if(level<.20||reduced.matches)return
  ctx.save();ctx.globalCompositeOperation='screen'
  for(let j=0;j<3;j++)for(let n=0;n<48;n++){
   const u=(n/48+t*.23+.32*j)%1
   const x=1392+j*26+u*(74+44*sin(9*u-t*1.2+j)) + 10*cos(u*21+t+j)
   const y=434-278*u+13*sin(3*u+t)
   const r=5+u*29
   const g=ctx.createRadialGradient(x,y,0,x,y,r)
   g.addColorStop(0,'rgba(250,220,195,'+(.028*sin(PI*u)*smooth((level-.20)/.68))+')');g.addColorStop(1,'#ffdbb600')
   ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r)
  }
  ctx.restore()
 }
 function paint(value,time){
  if(!ctx||!photo.naturalWidth)return
  seconds=time;level=value;ctx.setTransform(1.5,0,0,1.5,-left*1.5,-top*1.5);ctx.clearRect(left,top,650,600)
  if(level<=0)return
  foam??=makeCrema()
  // Compensate for the larger volume near the lip.
  const volume=sat((level-.074)/.915),height=1-(1-volume)**1.18
  const y=656-211*height,rx=radius(y),ry=22+8*height
  if(volume>0){
   ctx.save();ctx.globalAlpha=smooth(volume*45)
   body(y,rx,ry,volume);surface(cx,y,rx,ry);ctx.restore()
  }
  const timePhase=reduced.matches?value*7:time
  pour(1261,0,y+1,timePhase);pour(1438,1,y+1,timePhase+.19)
  // The near lip occludes the streams. Its curved lower edge follows the glass.
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(1349,425,203,41,0,0,PI)
  ctx.ellipse(1349,425,196,28,0,PI,0,true)
  ctx.closePath();ctx.clip()
  ctx.drawImage(photo,1138,418,422,56,1138,418,422,56)
  ctx.restore()
  mist(timePhase)
 }
 return {draw:paint}
}
const cup=espresso($('liquid'),$('brew'))
let steamTimer
function draw(t,w,h,small,now){
  const area=small?h*.7:h
  const factor=Math.max(w/1816,area/866)
  const left=Math.max(w-1816*factor,Math.min(0,w*(small?.49:.73)-1348*factor))
  $('plate').style.transform='translate('+left+'px,'+(h-area+(area-factor*866)*.44)+'px) scale('+factor+')'
  cup.draw(t,now/1000)
  $('cue').textContent=t<.02?'Skrolla för att fylla koppen ↓':t>=1?'Nybryggt':'Brygger · '+Math.round(t*100)+' %'
  clearTimeout(steamTimer)
  // Scroll events still redraw at screen refresh. Limit idle steam to ~24 fps.
  if(t>0 && !reduced.matches && !document.hidden)steamTimer=setTimeout(requestDraw,lightDevice?96:32)
}`

export const product = String.raw`const frames=Array.from($('frames').children),dial=$('turn')
let origin=0,start=0
dial.oninput=requestDraw
const product=$('frames')
product.onpointerdown=e=>{
  product.setPointerCapture(e.pointerId)
  origin=e.clientX;start=Number(dial.value)
}
product.onpointermove=e=>{
  if(!product.hasPointerCapture(e.pointerId))return
  dial.value=String(start+(e.clientX-origin)/product.clientWidth*frames.length)
  requestDraw()
}
function draw(){
  frames.forEach((frame,i)=>frame.hidden=i!==Number(dial.value))
}`

export const start = String.raw`addEventListener('scroll',requestDraw,{passive:true})
addEventListener('resize',requestDraw)
document.addEventListener('visibilitychange',requestDraw)
reduced.addEventListener('change',requestDraw)
root.addEventListener('load',requestDraw,true)
new ResizeObserver(requestDraw).observe(stage)
requestDraw()`
