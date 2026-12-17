import {coupe} from './coupe'
import {finishes,shots,interpolate,type Pose} from './showroom'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {checkGlb, maxModelBytes} from './model-preview'

function sample() {
  const bottle = new T.Group()
  function part(top:number, bottom:number, height:number, y:number, color:number, metalness:number) {
    const mesh = new T.Mesh(new T.CylinderGeometry(top,bottom,height,48),
      new T.MeshStandardMaterial({color,metalness,roughness:.23}))
    mesh.position.y = y
    bottle.add(mesh)
    return mesh
  }
  part(.69,.69,1.42,0,0x854020,.35)
  part(.64,.69,.08,.75,0xb36a31,.4)
  part(.25,.25,.14,.86,0xd3a460,.9)
  part(.39,.39,.45,1.155,0x222020,.4)
  part(.7,.7,.045,-.69,0xe4be80,.85)
  const label = new T.Mesh(new T.CylinderGeometry(.695,.695,.76,32,1,true,-.93,1.86),
    new T.MeshStandardMaterial({color:0xffe7bc,roughness:.7}))
  bottle.add(label)
  const mark = new T.Mesh(new T.TorusGeometry(.14,.016,8,36),new T.MeshStandardMaterial({color:0x5c3015}))
  mark.position.z=.704
  bottle.add(mark)
  const names=['Flaska','Axel','Hals','Kork','Bas','Etikett','Emblem']
  bottle.children.forEach((obj,i)=>{if(obj instanceof T.Mesh) obj.material.name=names[i]})
  return bottle
}

function disposeObjects(roots:T.Object3D[]) {
  const resources = new Set<T.Texture | T.Material | T.BufferGeometry>()
  for (const root of roots) root.traverse(obj => {
    if (!(obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points)) return
    resources.add(obj.geometry)
    if (obj instanceof T.SkinnedMesh) obj.skeleton?.dispose()
    for (const material of [obj.material].flat()) {
      resources.add(material)
      for (const item of Object.values(material)) if (item instanceof T.Texture) resources.add(item)
    }
  })
  for (const item of resources) {
    if (item instanceof T.Texture && item.image instanceof ImageBitmap) item.image.close()
    item.dispose()
  }
}

export async function createStage(canvas: HTMLCanvasElement, file: File | null, signal: AbortSignal, demo:'car'|'bottle'='bottle') {
  const manager = new T.LoadingManager()
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:')) throw Error('External resource')
    return url
  })
  async function load(model:File) {
    if (model.size > maxModelBytes) throw Error('Size')
    const data = await model.arrayBuffer()
    signal.throwIfAborted()
    checkGlb(data)
    return new GLTFLoader(manager).parseAsync(data,'')
  }
  const gltf = file ? await load(file) : null
  const car=!file && demo==='car'
  const root = gltf?.scene ?? (car ? coupe() : sample())
  const materials=new Set<T.MeshStandardMaterial>()
  root.traverse(obj=>{
    if(obj instanceof T.Mesh) for(const m of [obj.material].flat()) {
      if(m instanceof T.MeshStandardMaterial) materials.add(m)
    }
  })
  const slots=[...materials].map((m,i)=>({
    m,name:m.name.trim().slice(0,40)||('Material '+(i+1)),
    color:m.color.clone(),metalness:m.metalness,roughness:m.roughness,map:m.map,metalnessMap:m.metalnessMap,roughnessMap:m.roughnessMap
  }))
  let frame=0
  let pose:Pose=shots[0]
  const scene = new T.Scene()
  const pivot = new T.Group()
  let renderer:T.WebGLRenderer | undefined
  let environment:T.WebGLRenderTarget | undefined
  let observer:ResizeObserver | undefined
  const dispose = () => {
    cancelAnimationFrame(frame)
    for (const slot of slots) {
      slot.m.map=slot.map
      slot.m.roughnessMap=slot.roughnessMap
      slot.m.metalnessMap=slot.metalnessMap
    }
    observer?.disconnect()
    disposeObjects([...new Set([scene,...(gltf?.scenes ?? [root])])])
    environment?.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
  }
  try {
    signal.throwIfAborted()
    root.traverse(obj => { if (obj instanceof T.Light) obj.visible=false })
    const bounds = new T.Box3().setFromObject(root).getBoundingSphere(new T.Sphere())
    if (!Number.isFinite(bounds.radius) || bounds.radius <= 0) throw Error('Empty')
    const centered = new T.Group()
    centered.add(root)
    centered.position.copy(bounds.center).negate()
    pivot.add(centered)
    pivot.scale.setScalar(1/bounds.radius)
    scene.add(pivot)
    const clip = gltf?.animations[0]
    const mixer = clip ? new T.AnimationMixer(root) : null
    if (clip && mixer) mixer.clipAction(clip).play()
    const camera = new T.PerspectiveCamera(36,1,.01,100)
    renderer = new T.WebGLRenderer({canvas,alpha:true,antialias:true})
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.75))
    renderer.toneMapping=T.ACESFilmicToneMapping
    const room = new RoomEnvironment()
    const pmrem = new T.PMREMGenerator(renderer)
    try { environment=pmrem.fromScene(room,.04) }
    finally { room.dispose(); pmrem.dispose() }
    scene.environment=environment.texture
    scene.add(new T.HemisphereLight(0xfffaf0,0xaecaf0,1.1))
    const key=new T.DirectionalLight(0xffeed9,1.7)
    key.position.set(3,5,4)
    scene.add(key)
    const rim=new T.DirectionalLight(0xbdeeff,2.1)
    rim.position.set(-4,3,-2)
    scene.add(rim)
    scene.updateMatrixWorld(true)
    const shadowCanvas=document.createElement('canvas')
    shadowCanvas.width=shadowCanvas.height=128
    const ctx=shadowCanvas.getContext('2d')
    if(ctx) {
      const fade=ctx.createRadialGradient(64,64,0,64,64,64)
      fade.addColorStop(0,'rgba(0,4,10,.88)')
      fade.addColorStop(.52,'rgba(0,4,10,.55)')
      fade.addColorStop(1,'rgba(0,4,10,0)')
      ctx.fillStyle=fade
      ctx.fillRect(0,0,128,128)
      const floor=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
        transparent:true,depthWrite:false,map:new T.CanvasTexture(shadowCanvas)
      }))
      floor.rotation.x=-Math.PI/2
      floor.position.y=new T.Box3().setFromObject(root).min.y-.005
      floor.scale.set(car?2.22:1.55,car?1.2:1.55,1)
      const mount=new T.Group()
      mount.rotation.y=car?root.rotation.y:0
      mount.add(floor)
      pivot.add(mount)
      mount.scale.setScalar(bounds.radius)
    }
    let rotation=0, magnification=100, width=0, height=0
    function render(turn=rotation,zoom=magnification) {
      if (!renderer || signal.aborted || !canvas.clientHeight || !canvas.clientWidth) return
      rotation=turn
      magnification=zoom
      const w=canvas.clientWidth,h=canvas.clientHeight
      if (width!==w || height!==h) {
        width=w
        height=h
        renderer.setSize(w,h,false)
      }
      camera.aspect=w/h
      camera.zoom=zoom/100
      const radius=car ? Math.max(1.88+.77*T.MathUtils.smoothstep(pose.pitch,15,63),2.99/camera.aspect) : 3.8/Math.min(1,camera.aspect)
      camera.position.setFromSphericalCoords(radius*pose.distance,
        T.MathUtils.degToRad(90-pose.pitch),T.MathUtils.degToRad(pose.yaw))
      camera.lookAt(0,0,0)
      camera.updateProjectionMatrix()
      pivot.rotation.y=turn*Math.PI/180
      if (clip && mixer) mixer.setTime(clip.duration*turn/360)
      renderer.render(scene,camera)
    }
    observer=new ResizeObserver(()=>render())
    observer.observe(canvas)
    render()
    function changeMaterial(index:number,finish:number) {
      const slot=slots[index], option=finishes[finish]
      if(!slot || !option || signal.aborted) return
      const {m}=slot
      if(option.color) m.color.set(option.color)
      else m.color.copy(slot.color)
      m.metalness=finish ? option.metalness : slot.metalness
      m.roughness=finish ? option.roughness : slot.roughness
      m.map=finish ? null : slot.map
      m.roughnessMap=finish ? null : slot.roughnessMap
      m.metalnessMap=finish ? null : slot.metalnessMap
      m.needsUpdate=true
      render()
    }
    function light(night:boolean) {
      scene.environmentIntensity=night ? .36 : 1
      key.intensity=night ? 1 : 1.7
      key.color.set(night ? 0x9acaef : 0xffeed9)
      rim.color.set(night ? 0xff9a5c : 0xbdeeff)
      rim.intensity=night ? 5 : 2.1
      render()
    }
    function move(index:number,immediate=false) {
      const target=shots[index]
      if(!target || signal.aborted) return
      cancelAnimationFrame(frame)
      const start=performance.now(),from=pose
      function draw(now:number) {
        if(signal.aborted) return
        const progress=immediate || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : (now-start)/1250
        pose=progress>=1 ? target : interpolate(from,target,progress)
        render()
        if(progress<1) frame=requestAnimationFrame(draw)
      }
      draw(start)
    }
    return {render,dispose,light,animated:!!clip,move,changeMaterial,slots:slots.map(s=>s.name)}
  } catch (error) {
    dispose()
    throw error
  }
}
