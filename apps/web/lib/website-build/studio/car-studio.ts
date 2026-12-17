import {Reflector} from 'three/examples/jsm/objects/Reflector.js'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'

// Car Concept by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, CC BY 4.0.
// Source and processing notes in public/studio/CarConcept.txt.
export async function carModel(manager:T.LoadingManager,signal:AbortSignal) {
  const response=await fetch('/studio/CarConcept.glb',{signal})
  if (!response.ok) throw Error('Car asset')
  const data=await response.arrayBuffer()
  signal.throwIfAborted()
  const asset=await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(data,'')
  const root=asset.scene
  const wrapper=new T.Group()
  wrapper.add(root)
  wrapper.rotation.y=56*Math.PI/180
  const names:Record<string,string>={
    'Paint 1 Carmine':'Kaross','Paint 2 Carmine':'Kontrastlack',Glass:'Glas',Mechanical:'Mekanik',Hardware:'Beslag',Mirror:'Speglar',
    'Interior 1':'Kupé','Interior 2':'Paneler','Panel Sides':'Sidopaneler',Floormat:'Golvmattor',
    Dashboard:'Instrumentpanel',Signallight:'Blinkers',Headlight:'Strålkastare',Brakelight:'Bakljus',License:'Skylt',
    Rim1:'Fälgar',Rim2:'Fälgdetaljer',
    Tireside:'Däcksida',Tiretread:'Slitbana',Brake:'Bromsok',Disc:'Bromsskivor', 'Interior 3 Carmine':'Klädsel'
  }
  const done=new Set<T.MeshStandardMaterial>()
  root.traverse(node=>{
    if (!(node instanceof T.Mesh)) return
    for(const m of [node.material].flat()) {
      if (!(m instanceof T.MeshStandardMaterial) || done.has(m)) continue
      done.add(m)
      m.name=names[m.name]??m.name
      if(m.name==='Kaross'){
        m.color.set(0x940d14)
        m.metalness=.68
        m.roughness=.215
        m.normalScale.setScalar(.045)
      }
      if(m.name==='Glas' && m instanceof T.MeshPhysicalMaterial){
        m.transmission=0
        m.transparent=true
        m.opacity=.63
        m.depthWrite=false
        m.color.set(0x101923)
        m.roughness=.095
        m.side=T.FrontSide
      }
    }
  })
  return wrapper
}

export function lightbox(){
  const studio=new T.Scene()
  studio.background=new T.Color(.024,.029,.041)
  function panel(x:number,y:number,z:number,w:number,h:number,intensity:number,color=0xffffff){
    const material=new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(intensity),side:T.DoubleSide})
    const strip=new T.Mesh(new T.PlaneGeometry(w,h),material)
    strip.position.set(x,y,z)
    strip.lookAt(0,0,0)
    studio.add(strip)
  }
  panel(-3,4,0,11,1.3,6)
  panel(3,3,-2,9,.56,4.2,0xffeee0)
  panel(0,3,-5,13,1.4,6,0xc3deff)
  panel(0,5,0,4,4,.86)
  panel(-5,1,1,.46,3,4)
  panel(5,.9,1,1.7,2,2.1)
  panel(0,1.8,5,9,.39,1.85)
  panel(0,-4,0,14,14,.14)
  return studio
}


const sweep=`
uniform float evening;
vec3 cyclorama(vec3 ray) {
  vec3 right=normalize(vec3(cameraPosition.z,0.,-cameraPosition.x));
  float x=dot(ray,right),y=ray.y;
  float key=exp(-pow(abs(1.95*x+.45),2.)-pow(abs(3.5*y+.4),2.));
  float edge=exp(-pow(abs(4.*x-1.42),2.)-pow(abs(6.*y+.66),2.));
  vec3 day=vec3(.043,.052,.065)+key*vec3(.53,.56,.59)+edge*vec3(.12,.115,.1);
  vec3 dusk=vec3(.006,.009,.021)+key*vec3(.068,.102,.164)+edge*vec3(.34,.107,.041);
  return mix(day,dusk,evening)*(.42+.58*smoothstep(-.21,.13,-y));
}
float noiseAt(vec2 xy){return fract(sin(dot(xy,vec2(12.9898,78.233)))*43758.5453);}
`

export function carFloor(root:T.Group,scene:T.Scene){
  const evening={value:0}
  const wall=new T.Mesh(new T.SphereGeometry(44,32,16),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{evening},
    vertexShader:`
    varying vec3 world;
    void main(){
      world=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`,
    fragmentShader:sweep+`
    varying vec3 world;
    void main(){
      vec3 color=cyclorama(normalize(world-cameraPosition));
      gl_FragColor=vec4(color*(.986+.028*noiseAt(gl_FragCoord.xy)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  wall.renderOrder=-5
  scene.add(wall)
  const mirror=new Reflector(new T.PlaneGeometry(90,90),{
    textureWidth:512,textureHeight:384,multisample:0,
    shader:{
      uniforms:{textureMatrix:{value:null},tDiffuse:{value:null},color:{value:null},evening},
      vertexShader:`
      uniform mat4 textureMatrix;
      varying vec4 projected;
      varying vec2 ground;
      varying vec3 world;
      void main(){
        ground=position.xy;
        projected=textureMatrix*vec4(position,1.);
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      fragmentShader:sweep+`
      uniform sampler2D tDiffuse;
      varying vec4 projected;
      varying vec3 world;
      varying vec2 ground;
      void main(){
        vec3 ray=normalize(world-cameraPosition);
        vec2 p=ground+vec2(0.,.085);
        float r=length(p);
        vec2 q=abs(p);
        float tire=length((q-vec2(.975,1.4))*vec2(1.,.82));
        float block=length(max(q-vec2(.71,1.71),vec2(0.)));
        float shade=.04+.96*smoothstep(0.,.66,block);
        shade*=.032+.968*smoothstep(.15,.43,tire);
        float grit=noiseAt(floor(world.xz*1300.));
        vec2 uv=projected.xy/projected.w;
        vec2 blur=vec2(.002,.007)*(.23+.77*smoothstep(.16,1.35,tire));
        uv+=(grit-.5)*blur*.7;
        vec3 reflected=vec3(0.);
        for(int i=-2;i<=2;i++)
          reflected+=texture2D(tDiffuse,uv+float(i)*blur).rgb*.2;
        vec3 light=mix(vec3(.222,.234,.25),vec3(.043,.051,.07),evening);
        light*=.6+.5*exp(-.15*r*r);
        float beams=smoothstep(2.15,2.5,-p.y)*(1.-smoothstep(2.65,4.6,-p.y));
        light+=evening*vec3(.087,.113,.154)*beams*exp(-pow(abs(q.x-.74)*2.5,2.));
        vec3 floorColor=mix(light,reflected,.16+evening*.10)*shade;
        floorColor*=.94+grit*.12;
        vec3 col=mix(floorColor,cyclorama(ray),smoothstep(3.2,12.,r));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
    }
  })
  mirror.rotation.x=-Math.PI/2
  mirror.position.y=.001
  root.add(mirror)
  const mat=mirror.material as T.ShaderMaterial
  mat.uniforms.evening=evening
  return {evening,dispose:()=>mirror.getRenderTarget().dispose()}
}
