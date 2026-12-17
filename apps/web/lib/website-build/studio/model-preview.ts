export const maxModelBytes = 20 * 1024 * 1024

// Inspect the JSON before GLTFLoader can request or allocate dependent resources.
export function checkGlb(data: ArrayBuffer) {
  const view = new DataView(data)
  const u32 = (offset: number) => view.getUint32(offset, true)
  if (data.byteLength > maxModelBytes || data.byteLength < 32 || u32(0) !== 0x46546c67 ||
      u32(4) !== 2 || u32(8) !== data.byteLength || u32(16) !== 0x4e4f534a) throw Error('GLB')
  const end = 20 + u32(12)
  if (end % 4 || end > 4 * 1024 * 1024 || end + 8 > data.byteLength ||
      u32(end + 4) !== 0x004e4942 || end + 8 + u32(end) !== data.byteLength) throw Error('BIN')
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,end-20)), (key, value) => {
    if (['uri','__proto__','constructor','prototype'].includes(key)) throw Error('External data')
    return value
  })
  if (json.asset?.version !== '2.0' || json.buffers?.length !== 1 ||
       !Number.isSafeInteger(json.buffers[0].byteLength) || json.buffers[0].byteLength <= 0 ||
      Math.ceil(json.buffers[0].byteLength / 4)*4 !== u32(end) ||
      !json.meshes?.length || !json.nodes?.length || json.nodes.length > 4096 || json.meshes.length > 1024 ||
      (json.images?.length ?? 0) > 32 || (json.accessors?.length ?? 0) > 8192) throw Error('Limits')
  // Reject cyclic or shared child trees before scene graph construction.
  const parents = new Map<number, number>()
  for (const [index,node] of json.nodes.entries()) {
    for (const child of node.children ?? []) {
      if (!Number.isInteger(child) || !json.nodes[child] || parents.has(child)) throw Error('Node')
      parents.set(child,index)
    }
  }
  for (let i=0; i<json.nodes.length; i++) {
    let depth=0
    for (let n=i; parents.has(n); n=parents.get(n)!) if (++depth>128) throw Error('Depth')
  }
  for (const image of json.images ?? []) {
    if (!Number.isInteger(image.bufferView) || !['image/png','image/jpeg','image/webp'].includes(image.mimeType)) throw Error('Texture')
  }
  let elements = 0
  for (const accessor of json.accessors ?? []) {
    if (!Number.isSafeInteger(accessor.count) || accessor.count < 1 ||
        (elements += accessor.count) > 8000000 || accessor.sparse) throw Error('Geometry')
  }
  for (const name of json.extensionsUsed ?? []) {
    if (['KHR_draco_mesh_compression','EXT_meshopt_compression','KHR_meshopt_compression','KHR_texture_basisu','EXT_mesh_gpu_instancing'].includes(name)) throw Error('Compression')
  }
}

export function modelBrief(turn: number, zoom: number, animated: boolean) {
  return `Omnira Studio · 3D-modell (GLB)
Utgå från en separat godkänd GLB-fil. Förhandsvisningen bifogar ingen fil.
Startvinkel ${turn}°, zoom ${zoom} %. Koppla scroll till ett helt varv${animated ? ' och modellens första animationsklipp' : ''}. Tillåt manuell rotation. Visa en stillbild vid minskad rörelse eller om WebGL saknas. Behåll läsbar text och fria knappar på mobil.`
}
