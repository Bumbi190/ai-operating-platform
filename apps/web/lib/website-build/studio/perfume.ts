import * as T from 'three'

// Studio panels in world space. The bottle rotates independently of the light.
const panels=`
uniform float night;
float band(float x,float center,float width,float edge){
  return 1.-smoothstep(width,width+edge,abs(x-center));
}
vec3 studio(vec3 d){
  float a=atan(d.x,d.z);
  float h=d.y;
  vec3 warm=mix(vec3(1.,.86,.68),vec3(1.,.50,.19),night);
  vec3 soft=mix(vec3(1.,.96,.89),vec3(.39,.57,.95),night);
  vec3 c=vec3(.012)+soft*.05*(1.+h);
  c+=soft*band(a,-1.62,.21,.08)*band(h,.24,.63,.1)*7.;
  c+=soft*band(a,-1.13,.027,.02)*band(h,.32,.5,.3)*4.;
  c+=warm*band(a,1.93,.063,.03)*band(h,.18,.58,.15)*11.;
  c+=warm*band(a,1.61,.14,.12)*band(h,.2,.6,.25)*2.;
  c+=soft*smoothstep(.72,.91,h)*3.;
  c+=warm*smoothstep(2.42,2.95,abs(a))*2.2;
  c+=warm*smoothstep(.35,.8,-h)*.55;
  return c;
}
`
const vertex=`
varying vec3 localPos,worldPos,worldNormal;
void main(){
  localPos=position;
  worldPos=(modelMatrix*vec4(position,1.)).xyz;
  worldNormal=normalize(mat3(modelMatrix)*normal);
  gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);
}`

// Analytic optical path for this round bottle only. Trace the inner cylinder
// and liquid level, then apply Beer-Lambert absorption to the wet segment.
const glass=`
varying vec3 localPos,worldPos,worldNormal;
uniform vec3 tint;
`+panels+`
void main(){
  vec3 n=normalize(worldNormal);
  vec3 eye=normalize(worldPos-cameraPosition);
  vec3 p=worldPos*(length(localPos.xz)/max(.00001,length(worldPos.xz)));
  p.y=localPos.y;
  vec3 ray=refract(eye,n,1./1.515);
  float fres=.042+.958*pow(1.-clamp(-dot(eye,n),0.,1.),5.);
  float a=max(.00001,dot(ray.xz,ray.xz));
  float b=dot(p.xz,ray.xz);
  float det=b*b-a*(dot(p.xz,p.xz)-.694*.694);
  float delta=sqrt(max(0.,det));
  float dy=abs(ray.y)<.00001?.00001:ray.y;
  float floorHit=(.185-p.y)/dy;
  float roofHit=(1.505-p.y)/dy;
  float enter=max(0.,max((-b-delta)/a,min(floorHit,roofHit)));
  float leave=min((-b+delta)/a,max(floorHit,roofHit));
  float level=(1.317-p.y)/dy;
  float wet=max(0.,dy>0.?min(leave,level)-enter:leave-max(enter,level));
  vec3 rear=p+ray*leave;
  vec3 backNormal=normalize(vec3(rear.x,0.,rear.z)+vec3(.00001));
  if(abs(leave-floorHit)<.001) backNormal=vec3(0.,-1.,0.);
  if(abs(leave-roofHit)<.001) backNormal=vec3(0.,1.,0.);
  vec3 outRay=refract(ray,-backNormal,1.45);
  vec3 bounce=reflect(ray,backNormal);
  bool tir=dot(outRay,outRay)<.01;
  vec3 back=studio(tir?bounce:outRay);
  float angle=atan(localPos.x,localPos.z);
  float flute=sin(angle*56.);
  float base=1.-smoothstep(.186,.224,p.y);
  float edge=smoothstep(.68,.94,length(cross(eye,n)));
  float body=step(enter,leave)*step(0.,det);
  vec3 gold=mix(vec3(1.,.86,.61),vec3(.8,.35,.13),night);
  float across=dot(p.xz,normalize(vec2(-eye.z,eye.x)+.0001))/.784;
  float u=clamp(p.y/1.53,0.,1.);
  float light=(.4+.88*smoothstep(-.85,.45,across))*(.36+.84*pow(1.-u,2.));
  light*=1.-.88*smoothstep(.57,.98,abs(across));
  light+=.34*band(across,.46,.015,.25)*(1.-smoothstep(.1,.85,u));
  vec3 through=mix(back*.6,gold*light+back*.042,body*(1.-edge)*.87);
  through*=exp(-tint*wet);
  through*=1.-.65*band(p.y+ray.y*enter,1.31,.003,.085)*body;
  through+=gold*.23*band(rear.y,.215,.002,.09)*body*exp(-tint*wet);
  through*=1.-.54*band(across,-.68,.016,.06);
  float line=min(abs(p.y+enter*ray.y-1.317),abs(rear.y-1.317));
  through*=1.-.72*band(line,0.,.002,.009)*body;
  through+=gold*.5*band(line,.009,.001,.006)*body;

  float tube=length(p.xz+ray.xz*clamp(-b/a,0.,max(.0,leave)));
  through*=1.-.22*band(tube,.011,.002,.004)*body*smoothstep(.23,.27,p.y);
  through+=gold*.17*band(tube,.015,.001,.004)*body*smoothstep(.23,.27,p.y);
  through*=1.-.52*band(u,.937,.015,.05);
  through*=1.-.55*band(p.y,.209,.003,.026)*body;
  // Ground and strip lights reflected through the cut-crystal heel.
  float ridge=p.y+.021*across*across+.005*flute;
  float prisms=.13+.87*pow(.5+.5*flute,3.);
  vec3 heel=gold*(.065+.17*prisms+.5*across*across);
  heel+=gold*band(ridge,.119,.012,.057)*(.12+1.6*prisms);
  heel+=vec3(1.,.97,.91)*band(ridge,.036,.005,.014)*1.6;
  heel*=1.-.86*band(ridge,.067,.002,.011);
  heel+=gold*band(ridge,.166,.003,.009)*2.;
  heel*=smoothstep(.002,.026,p.y);
  through=mix(through,heel,base);
  vec3 refl=studio(reflect(eye,n));
  vec3 col=mix(through,refl,fres);
  col+=gold*.1*band(p.y,.056,.003,.012)*(.55+.45*flute);
  col*=1.-.44*smoothstep(1.47,1.60,p.y);
  col*=.97+.045*fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.99,78.23)))*4375.5);
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

function inscription(){
  const canvas=document.createElement('canvas')
  canvas.width=1536
  canvas.height=1024
  const c=canvas.getContext('2d')!
  c.fillStyle='#161512'
  c.fillRect(0,0,1536,1024)
  c.strokeStyle='#c9a772'
  c.lineWidth=5
  c.strokeRect(29,29,1478,966)
  c.lineWidth=2
  c.strokeRect(43,43,1450,938)
  c.textAlign='center'
  c.fillStyle='#f8e3b8'
  c.font='54px sans-serif'
  c.fillText('M A I S O N    O M N I R A',768,222)
  c.font='194px Georgia, serif'
  c.fillText('A M B R E',768,521)
  c.fillRect(698,618,140,4)
  c.font='52px sans-serif'
  c.fillText('E A U   D E   P A R F U M',768,769)
  c.font='40px Georgia, serif'
  c.fillText('50 ML   /   1.7 FL. OZ.',768,868)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  return map
}

export function perfume(){
  const root=new T.Group()
  const night={value:0}
  const crystal=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:glass,
    uniforms:{night,tint:{value:new T.Vector3(.48,1.97,4.6)}}})
  function turn(profile:number[][],material:T.Material,grooves=0,depth=0){
    const geometry=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),grooves?grooves*8:128)
    if(grooves){
      const attr=geometry.getAttribute('position')
      for(let i=0;i<attr.count;i++){
        const y=attr.getY(i)
        const weight=material===crystal?1-T.MathUtils.smoothstep(y,.21,.35):1
        const dr=weight*depth*Math.cos(Math.floor(i/profile.length)*Math.PI/4)
        const angle=Math.atan2(attr.getX(i),attr.getZ(i))
        attr.setXYZ(i,attr.getX(i)+Math.sin(angle)*dr,y,attr.getZ(i)+Math.cos(angle)*dr)
      }
      geometry.computeVertexNormals()
    }
    root.add(new T.Mesh(geometry,material))
  }
  turn([[0,0],[.65,0],[.71,.008],[.747,.021],[.77,.044],[.781,.073],[.784,.12],[.784,.21],[.784,.28],[.784,.36],[.784,1.40],[.782,1.458],[.775,1.49],[.752,1.526],[.713,1.552],[.63,1.568],[.30,1.59],[.26,1.608],[.247,1.652],[0,1.652]],crystal,56,.004)
  const brass=new T.MeshStandardMaterial({name:'Mässing',color:0xc38c46,metalness:.98,roughness:.17})
  const ebony=new T.MeshPhysicalMaterial({name:'Kork',color:0x090806,metalness:.26,roughness:.41,clearcoat:.4})
  turn([[0,1.60],[.257,1.60],[.272,1.614],[.272,1.64],[.252,1.65],[.247,1.682],[.247,1.758],[.262,1.77],[0,1.77]],brass)
  turn([[0,1.765],[.347,1.765],[.366,1.78],[.366,1.807],[0,1.807]],brass)
  turn([[0,1.807],[.361,1.807],[.371,1.823],[.371,2.285],[.364,2.302],[.341,2.312],[0,2.312]],ebony,80,.0026)
  turn([[.315,2.311],[.31,2.316],[.3,2.316],[.295,2.311]],brass)
  const seal=new T.Shape()
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8, r=i%2 ? .052 : i%4 ? .128 : .205
    if(i===0) seal.moveTo(r,0)
    else seal.lineTo(Math.cos(a)*r,Math.sin(a)*r)
  }
  seal.closePath()
  const crest=new T.Mesh(new T.ShapeGeometry(seal),brass)
  crest.rotation.x=-Math.PI/2
  crest.position.y=2.317
  root.add(crest)
  const label=new T.MeshStandardMaterial({name:'Etikett',map:inscription(),roughness:.54,metalness:.14})
  const plate=new T.Mesh(new T.CylinderGeometry(.788,.788,.691,96,1,true,-.66,1.32),label)
  plate.position.y=.822
  root.add(plate)
  return {root,night}
}

export function atelier(night:{value:number},baseY:number,radius:number) {
  // A continuous studio sweep with a projected soft shadow and transmitted light.
  const mat=new T.ShaderMaterial({
    uniforms:{night,baseY:{value:baseY},radius:{value:radius}},
    side:T.BackSide,depthWrite:false,vertexShader:vertex,
    fragmentShader:`
    varying vec3 worldPos;
    uniform float night,baseY,radius;
    float hash(vec2 p){return fract(sin(dot(p,vec2(17.91,67.17)))*41923.14);}
    void main(){
      vec3 d=normalize(worldPos-cameraPosition);
      vec3 right=normalize(vec3(cameraPosition.z,0.,-cameraPosition.x));
      vec3 fwd=normalize(vec3(cameraPosition.x,0.,cameraPosition.z));
      float x=dot(d,right);
      float y=d.y;
      float sun=x*1.35-y*.76;
      float glow=exp(-pow(abs((sun+.10)*3.1),2.));
      vec3 wall=mix(vec3(.067,.041,.032),vec3(.70,.47,.29),glow);
      wall+=vec3(.43,.34,.25)*smoothstep(-.19,.44,-y);
      float t=(baseY-cameraPosition.y)/min(-.0001,y);
      vec3 hit=cameraPosition+t*d;
      vec2 p=vec2(dot(hit,right),dot(hit,fwd))/radius;
      float r=length(p);
      float beam=p.x-.65*p.y;
      float penumbra=.2+.8*smoothstep(-3.,-1.,beam)*(1.-smoothstep(.6,3.,beam));
      vec3 floorColor=vec3(.74,.52,.345)*penumbra;
      float shadowDistance=length(vec2((p.x-.96)*.46,(p.y-.34*p.x)*.97));
      floorColor*=1.-.72*(1.-smoothstep(.30,1.25,shadowDistance));
      floorColor*=.12+.88*smoothstep(.88,1.23,r);
      float pool=length(vec2((p.x-.9)*.74,p.y-.5*p.x));
      float caustic=exp(-pow(abs(pool-.64)*6.,2.))+.4*exp(-pool*pool*2.);
      floorColor+=vec3(1.,.40,.065)*caustic*smoothstep(.5,1.25,p.x)*(.75+.25*cos(47.*atan(p.x,p.y)));
      floorColor*=1.+.11*(hash(floor(p*160.))-.5);
      float mask=(1.-smoothstep(2.,11.,r))*step(y,0.);
      vec3 color=mix(wall,floorColor,mask);
      color*=mix(vec3(1.),vec3(.16,.095,.1),night);
      color+=night*vec3(.24,.065,.016)*glow;
      color*=.96+.08*hash(gl_FragCoord.xy);
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  })
  const background=new T.Mesh(new T.SphereGeometry(32,32,16),mat)
  background.renderOrder=-10
  return background
}
