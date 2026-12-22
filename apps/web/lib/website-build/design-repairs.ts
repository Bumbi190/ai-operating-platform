// Compiled once, before the artifact is hashed. Exports and preview use identical fixes.
export const designRepairs = `<style id="__atlas_responsive">
body :is(h1,h2,h3,p,li,label,button,a){overflow-wrap:anywhere}
body :is(img,input,textarea,select){max-inline-size:100%}
body :is(button,a,input,select,textarea):focus-visible{outline:3px solid currentColor;outline-offset:3px}
@media(max-width:600px){
 body :is(main,section,article,header,footer,nav,form,figure){max-width:100%;min-width:0}
 body p{font-size:max(14px,1em)}
 body button{min-width:44px}
 body nav a[href]{min-inline-size:44px;min-block-size:44px;line-height:max(44px,1.3em)}
 body nav,body nav ul{flex-wrap:wrap}
 body :is(button,select,textarea,input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=color])){min-height:44px}
 body :is(input,textarea,select){font-size:max(16px,1em)}
 body :is(h1,h2,h3,p,li,label,button,a){hyphens:auto}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important;animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}
</style>
<style id="__atlas_speed">
@media(max-width:600px){
 body,body :is(header,section,main,footer,article,div){background-attachment:scroll!important}
}
@media(min-width:601px){
 body :is(section,article,main,header,footer){background-attachment:scroll!important}
}
</style>`
