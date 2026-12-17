import {describe, expect, it} from 'vitest'
import {checkGlb, modelBrief} from './model-preview'

function glb(overrides:Record<string,unknown>={}) {
  const json=JSON.stringify({
    asset:{version:'2.0'},buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteLength:36}],
    accessors:[{componentType:5126,type:'VEC3',count:3,bufferView:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],
    ...overrides
  })
  const bytes=new TextEncoder().encode(json.padEnd(Math.ceil(json.length/4)*4))
  const data=new ArrayBuffer(28+bytes.length+36)
  new Uint32Array(data,0,5).set([0x46546c67,2,data.byteLength,bytes.length,0x4e4f534a])
  new Uint8Array(data,20).set(bytes)
  new Uint32Array(data,20+bytes.length,2).set([36,0x004e4942])
  return data
}

describe('local model preview',()=>{
  it('accepts a self-contained triangle',()=>expect(()=>checkGlb(glb())).not.toThrow())
  it('rejects incomplete chunks',()=>expect(()=>checkGlb(glb().slice(0,-1))).toThrow())
  it.each([
    {images:[{uri:'https://example.org/a.png'}]},
    {buffers:[{uri:'other.bin',byteLength:36}]},
    {images:[{mimeType:'image/svg+xml',bufferView:0}]},
    {nodes:[{children:[1]},{children:[0]}]},
    {extensionsUsed:['KHR_draco_mesh_compression']},
    {accessors:[{count:9000000}]},
    {asset:{version:'1.0'}}
  ])('refuses unsupported data %j',options=>expect(()=>checkGlb(glb(options))).toThrow())
  it('describes the user view and keeps animation optional',()=>{
    expect(modelBrief(45,130,false)).toContain('45°, zoom 130 %')
    expect(modelBrief(45,130,false)).not.toContain('animationsklipp')
    expect(modelBrief(45,130,true)).toContain('animationsklipp')
  })
})
