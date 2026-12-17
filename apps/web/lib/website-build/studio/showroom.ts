export const finishes = [
  {name:'Original',color:'',roughness:0,metalness:0},
  {name:'Koppar',color:'#ca582d',roughness:.22,metalness:.63},
  {name:'Pärlvit',color:'#f5efdd',roughness:.25,metalness:.32},
  {name:'Havsblå',color:'#196ab9',roughness:.16,metalness:.56},
  {name:'Grafit',color:'#383b42',roughness:.72,metalness:.35},
  {name:'Krom',color:'#d2dae0',roughness:.12,metalness:1},
] as const

export const shots = [
  {name:'Översikt',yaw:0,pitch:9,distance:1},
  {name:'Profil',yaw:-34,pitch:3,distance:.94},
  {name:'Ovanifrån',yaw:12,pitch:63,distance:1},
  {name:'Bakifrån',yaw:-152,pitch:7,distance:.9},
  {name:'Detalj',yaw:32,pitch:14,distance:.68},
] as const
export type Pose={yaw:number; pitch:number; distance:number}

export function interpolate(from:Pose,to:Pose,fraction:number):Pose {
  const x=Math.min(1,Math.max(0,fraction))
  const t=x*x*x*(x*(6*x-15)+10)
  const delta=to.yaw-from.yaw
  return {
    yaw:from.yaw+(delta-360*Math.round(delta/360))*t,
    pitch:from.pitch+(to.pitch-from.pitch)*t,
    distance:from.distance+(to.distance-from.distance)*t+.055*Math.sin(Math.PI*t)
  }
}

export function lookBrief(shot:number,looks:number[]) {
  const overrides=looks.flatMap((id,i)=>id ? [`yta ${i+1} i visaren: ${finishes[id].name} ${finishes[id].color}, metallgrad ${finishes[id].metalness}, råhet ${finishes[id].roughness}`] : [])
  return [`Kameravy ${shots[shot].name}, mjuka övergångar mellan vyer. Hoppa direkt vid minskad rörelse.`,...overrides].join('\n')
}
