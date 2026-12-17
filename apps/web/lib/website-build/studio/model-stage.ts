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

export async function createStage(canvas: HTMLCanvasElement, file: File | null, signal: AbortSignal) {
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
  const root = gltf?.scene ?? sample()
  const scene = new T.Scene()
  const pivot = new T.Group()
  let renderer:T.WebGLRenderer | undefined
  let environment:T.WebGLRenderTarget | undefined
  let observer:ResizeObserver | undefined
  const dispose = () => {
    observer?.disconnect()
    disposeObjects(gltf?.scenes ?? [root])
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
      camera.position.set(0,.35,3.8/Math.min(1,camera.aspect))
      camera.lookAt(0,0,0)
      camera.updateProjectionMatrix()
      pivot.rotation.y=turn*Math.PI/180
      if (clip && mixer) mixer.setTime(clip.duration*turn/360)
      renderer.render(scene,camera)
    }
    observer=new ResizeObserver(()=>render())
    observer.observe(canvas)
    render()
    return {render,dispose,animated:!!clip}
  } catch (error) {
    dispose()
    throw error
  }
}
