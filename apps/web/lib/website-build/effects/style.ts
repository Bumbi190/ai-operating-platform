export const style = String.raw`
:host{all:initial;display:block}
*{box-sizing:border-box} [hidden]{display:none!important}
#story{height:245vh;height:245svh;background:#100b07;color:#fff8ee;font:16px/1.45 Arial,sans-serif;letter-spacing:normal;text-align:left;overflow-wrap:anywhere}
#stage{position:sticky;top:0;height:100vh;height:100svh;overflow:hidden;isolation:isolate}
#stage>*{position:absolute}
#copy,#end{top:46%;left:6%;width:36%;transform:translateY(-50%);z-index:3;pointer-events:none;text-shadow:0 2px 20px #0009}
#end{left:68%;width:28%;opacity:0}
small,#cue,#compare span{font:bold clamp(10px,1vw,15px)/1.5 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase}
small{color:#ebc895}h2,strong{display:block;font:normal min(6vw,11vh)/1.04 Georgia,serif;letter-spacing:-.05em;margin:.22em 0}
p{font-size:clamp(14px,1.35vw,22px);max-width:28em;margin:.8em 0 0}
#cue{left:6%;bottom:6%;text-shadow:0 1px 5px #000}
#stage:before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#090402f5,transparent 70%),linear-gradient(transparent 65%,#060302b0)}
#plate,#rock,#garage,#bay{z-index:-2;top:0;left:0;width:100%;height:100%;object-fit:cover}
#plate{width:1816px;height:866px;transform-origin:0 0}#liquid{position:absolute;left:1060px;top:155px;width:650px;height:600px}
#story.product{height:auto}#frames{width:45%;height:74%;top:10%;left:49%;cursor:ew-resize;touch-action:pan-y;user-select:none}
#frames img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 13px 10px #180800b0)}
#turn{width:32%;left:55.5%;bottom:6%;accent-color:#ffe8c8;cursor:ew-resize}
#story.drive{background:radial-gradient(ellipse at 50% 70%,#404f60,#1d2834 28%,#090f16 70%);color:white}
.drive #stage:before{background:linear-gradient(90deg,#04080da6,transparent 53%,#06101a6e),linear-gradient(transparent 70%,#04080dcc)}
.drive h2,.drive strong{font:600 min(5.4vw,10vh)/1.02 Arial,sans-serif;letter-spacing:-.055em}
.drive small{color:#bcdafa}
#garage{object-position:69% 50%}#bay{object-position:34% 50%;opacity:0}
#mesh,#flat{inset:0;width:100%;height:100%;pointer-events:none}
#shadow{transform:translate(-50%,-50%) rotate(-1.6deg);background:radial-gradient(closest-side,#000 20%,#010307ce 61%,transparent);filter:blur(4px)}
#compare span{position:absolute;top:-10%;left:6%;text-shadow:0 2px 6px black}
#compare span+span{left:auto;right:6%}
#seam{position:absolute;height:100%;width:2px;background:#fff}
#seam:after{content:'↔';position:absolute;top:50%;transform:translate(-50%,-50%);border:1px solid #fff9;border-radius:50%;background:#070e19e6;text-align:center;font:22px/42px Arial;width:42px}
#compare:focus-within{outline:2px solid white;outline-offset:6px}
#split{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;touch-action:pan-y;cursor:ew-resize}
@media(max-width:699px) and (max-aspect-ratio: 1.28){
 #plate{mask-image:linear-gradient(transparent,#000 14%)}
 #copy,#end{top:5%;left:6%;width:88%;transform:none}
 #stage:before,.drive #stage:before{background:linear-gradient(#050608 0%,#050608eb 16%,transparent 50%,transparent 80%,#040508cd)}
 h2,strong,.drive h2,.drive strong{font-size:min(9vw,6.7vh)}
 #frames{top:32%;left:14%;width:72%;height:56%}#turn{left:14%;width:72%}
 #cue{bottom:4%}p{margin-top:.35em}
}
@media(prefers-reduced-motion:reduce){#story{height:auto!important}}
@media(max-height:480px){small,#cue{font-size:10px}p{font-size:12px}#copy h2,#end strong{font-size:min(5vw,7.8vh)}}
`
