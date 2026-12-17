/** Only enum values and visitor copy cross the model / renderer boundary. */
const choices = {
  logo: ['auto','wordmark','monogram','seal'],
  type: ['auto','contrast','modern','classic'],
  frame: ['auto','cut','arch','soft','square'],
  surface: ['auto','glass','solid'],
  motion: ['auto','reveal','jump','travel','fill','none'],
  media: ['auto','typography','coffee','atelier','stone','bay','scent','vehicle'],
  model: ['auto','concept-car','none'],
} as const
const limits = {headline:88, intro:210, action:32}
export type Composition = {
  [K in keyof typeof choices]?: (typeof choices)[K][number]
} & Partial<Record<keyof typeof limits,string>>
export const COMPOSITION_SCHEMA = {
  type:'object', additionalProperties:false,
  description:'Compose original public copy and design elements for the current client. Media are fictional illustrations. Never use another client’s identity.',
  properties:{
    ...Object.fromEntries(Object.entries(choices).map(([k,values])=>[k,{type:'string',enum:values}])),
    ...Object.fromEntries(Object.entries(limits).map(([k,maxLength])=>[k,{type:'string',minLength:1,maxLength}])),
  }
}

export function parseComposition(input:unknown):Composition {
  const invalid=():never=>{throw Error('INVALID_COMPOSITION')}
  if(!input || typeof input!=='object' || Array.isArray(input))return invalid()
  const record=input as Record<string,unknown>
  if(!Object.keys(record).length||Object.keys(record).some(k=>!Object.hasOwn(choices,k)&&!Object.hasOwn(limits,k)))return invalid()
  const result:Record<string,string>={}
  for(const [key,allowed] of Object.entries(choices)){
    if(!Object.hasOwn(record,key))continue
    const value=record[key]
    if(typeof value!=='string'||!(allowed as readonly string[]).includes(value))return invalid()
    result[key]=value
  }
  for(const [key,max] of Object.entries(limits)){
    if(!Object.hasOwn(record,key))continue
    const value=record[key]
    if(typeof value!=='string'||!value.trim()||value.length>max||/[<>]|https?:|atlas-asset:|data:|[\x00-\x1f]/i.test(value))return invalid()
    result[key]=value.trim()
  }
  return result
}
