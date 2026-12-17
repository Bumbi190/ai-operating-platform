import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// Original concept car. Cross sections run from the tail to the nose.
export function coupe() {
  const car=new T.Group()
  const surface=(name:string,color:number,metalness:number,roughness:number)=>{
    const m=new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide})
    m.name=name
    return m
  }
  const paint=surface('Kaross',0x1f827f,.65,.19)
  const black=surface('Diffusor',0x10131a,.42,.4)
  const glass=surface('Glas',0x0c1822,.72,.1)
  const rubber=surface('Däck',0x121418,.06,.71)
  const alloy=surface('Fälgar',0x9ca5ac,.85,.25)
  const lamp=new T.MeshBasicMaterial({color:0xe9ffff})
  const red=new T.MeshBasicMaterial({color:0xff3120})
  function mesh(geo:T.BufferGeometry,material:T.Material,x=0,y=0,z=0) {
    const node=new T.Mesh(geo,material)
    node.position.set(x,y,z)
    car.add(node)
    return node
  }
  function box(w:number,h:number,d:number,m:T.Material,x:number,y:number,z:number,r=.014) {
    return mesh(new RoundedBoxGeometry(w,h,d,2,r),m,x,y,z)
  }

  function loft(stations:number[][],m:T.Material,body=false) {
    const curves=[1,2,3].map(i=>new T.CatmullRomCurve3(stations.map(s=>new T.Vector3(s[0],s[i],0))))
    const points:number[]=[], indices:number[]=[]
    const n=104, sides=32
    for(let i=0;i<=n;i++) {
      const t=i/n
      const {x,y:width}=curves[0].getPoint(t)
      const bottom=curves[1].getPoint(t).y, top=curves[2].getPoint(t).y
      const arch=Math.sqrt(Math.max(0,.438**2-(Math.abs(x)-1.38)**2))
      for(let j=0;j<sides;j++) {
        const a=j*2*Math.PI/sides
        const round=(v:number)=>Math.sign(v)*Math.pow(Math.abs(v),body ? .47 : .72)
        const z=round(Math.cos(a))
        let y=bottom+(top-bottom)*(.5+.5*round(Math.sin(a)))
        if(body && arch>0 && Math.abs(z)>.66) y=Math.max(y,.39+arch)
        points.push(x,y,z*width)
        const k=i*sides+j,l=i*sides+(j+1)%sides
        if(i) indices.push(k-sides,k,l,l,l-sides,k-sides)
      }
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    mesh(geo,m)
  }
  loft([[-2.29,.01,.46,.54],[-2.25,.78,.31,.79],[-2.07,.95,.21,.9],[-1.43,1.01,.18,.99],[-.65,.96,.16,.9],[.4,.95,.16,.84],[1.36,1,.17,.91],[1.8,.956,.19,.77],[2.18,.86,.21,.57],[2.3,.65,.31,.45],[2.32,.01,.36,.38]],paint,true)
  loft([[-1.8,.03,.87,.89],[-1.32,.65,.84,1.065],[-.72,.762,.81,1.311],[-.05,.785,.8,1.34],[.49,.767,.78,1.16],[1.09,.72,.75,.853],[1.13,.01,.77,.79]],glass)
  function trim(points:number[][],radius:number,m:T.Material) {
    const path=new T.CatmullRomCurve3(points.map(([x,y,z])=>new T.Vector3(x,y,z)))
    mesh(new T.TubeGeometry(path,24,radius,8,false),m)
  }
  box(4.16,.09,1.65,black,0,.17,0)
  box(.08,.106,1.32,black,2.305,.359,0,.04)
  box(.29,.042,1.77,black,2.156,.22,0)
  box(.06,.046,1.59,red,-2.266,.68,0)
  box(.1,.07,1.84,black,-2.19,.88,0)
  for(const s of [-1,1]) {
    const lens=[[2.267,.526,.305*s],[2.25,.533,.552*s],[2.17,.567,.8*s],[2.044,.594,.866*s]]
    trim(lens,.047,black)
    trim(lens.map(([x,y,z])=>[x+.035,y+.021,z+s*.019]),.017,lamp)
    trim([[-1.41,.917,.565*s],[-.76,1.25,.472*s],[-.12,1.295,.462*s],[.44,1.145,.53*s],[.927,.874,.669*s]],.026,paint)
    trim([[-.62,.896,.753*s],[-.54,1.14,.716*s],[-.47,1.29,.463*s]],.027,black)
    trim([[-1.43,.88,.62*s],[-.65,.88,.765*s],[.35,.845,.783*s],[.92,.817,.727*s]],.016,alloy)
    box(1.91,.083,.101,black,0,.193,.933*s)
    box(.23,.079,.13,paint,.54,.945,.966*s,.038)
    box(.17,.043,.19,black,.55,.91,.856*s)
    box(.195,.023,.023,black,-.51,.772,.942*s)
    for(const x of [-1.38,1.38]) {
      const y=.395
      mesh(new T.TorusGeometry(.322,.075,16,56),rubber,x,y,.955*s)
      mesh(new T.CylinderGeometry(.293,.293,.165,48),black,x,y,.916*s).rotation.x=Math.PI/2
      mesh(new T.TorusGeometry(.282,.013,8,48),alloy,x,y,1.008*s)
      for(let i=0;i<10;i++) {
        const a=i*Math.PI/5
        box(.029,.263,.019,alloy,x+.15*Math.sin(a),y+.15*Math.cos(a),1.01*s).rotation.z=-a+.14
      }
      mesh(new T.CylinderGeometry(.063,.063,.029,24),alloy,x,y,1.02*s).rotation.x=Math.PI/2
    }
  }
  car.rotation.y=-34*Math.PI/180
  return car
}
