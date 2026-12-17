import fonts from './studio-fonts-v1.json'

// Keep binary data out of immutable plans, model requests and feedback history.
// The compiler expands only this versioned, bundled pair, once on the home page.
const faces = [
  '@font-face{font-family:StudioSans;src:url(data:font/woff;base64,'+fonts.sans+') format("woff");font-display:swap}',
  '@font-face{font-family:StudioItalic;font-style:italic;src:url(data:font/woff;base64,'+fonts.italic+') format("woff");font-display:swap}',
  '/*'+fonts.license.replaceAll('*/','* /').replaceAll('<',' ' )+'*/',
].join('')
export function studioFonts(css:string, key:string) {
  return (key==='home'||key==='index') && css.includes('--studio-type:v1') ? faces : ''
}
export function compactStudioFonts(html:string) {
  return html.replace(faces,'')
}
