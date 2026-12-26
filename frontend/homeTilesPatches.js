'use strict';
// Home screen: the Ranking / Family / CP-Friend quick cards now use the supplied artwork (public/assets/home/*.webp)
// with CSS-only animation (pop-in, float, shine sweep, glow, sparkle). data-go / data-toast behaviour is unchanged.
const OLD = '<div class="tl"><div class="t1" data-go="rank">Ranking<em>🥇</em></div><div class="t2" data-toast="Family">Family<em>🛡️</em></div><div class="t3" data-go="cp">CP / Friend<em>💞</em></div></div>';
const CSS = `<style id="hx-tiles-css">
#hp .tl>.hx-tile{height:auto;min-height:0;aspect-ratio:1506/1045;padding:0;border-radius:16px;overflow:hidden;position:relative;cursor:pointer;-webkit-tap-highlight-color:transparent;
  background:transparent;box-shadow:0 6px 16px rgba(60,30,120,.22);transform:translateZ(0);will-change:transform;
  opacity:0;animation:hxIn .6s cubic-bezier(.2,.9,.3,1.2) forwards,hxFloat 3.6s ease-in-out infinite;transition:transform .15s ease,filter .15s ease}
#hp .tl>.hx-rank{animation-delay:.05s,.7s}
#hp .tl>.hx-family{animation-delay:.18s,1.1s}
#hp .tl>.hx-cp{animation-delay:.31s,1.5s}
#hp .tl>.hx-cp{background:linear-gradient(135deg,#ffe0f0,#f3c4ff)}
#hp .tl>.hx-tile img{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;user-select:none;-webkit-user-drag:none}
#hp .tl>.hx-rank img,#hp .tl>.hx-family img{object-fit:cover}
#hp .tl>.hx-cp img{object-fit:contain;padding:2px 3px;box-sizing:border-box;animation:hxBeat 2.4s ease-in-out infinite}
#hp .tl>.hx-tile:active{transform:scale(.94);filter:brightness(1.08)}
#hp .tl>.hx-tile .hx-shine{position:absolute;top:-20%;bottom:-20%;left:-60%;width:45%;pointer-events:none;
  background:linear-gradient(100deg,transparent,rgba(255,255,255,.55),transparent);transform:skewX(-18deg);animation:hxShine 4.2s ease-in-out infinite}
#hp .tl>.hx-rank .hx-shine{animation-delay:1.2s}
#hp .tl>.hx-family .hx-shine{animation-delay:2.1s}
#hp .tl>.hx-cp .hx-shine{animation-delay:3s}
#hp .tl>.hx-tile .hx-sp{position:absolute;width:9px;height:9px;pointer-events:none;opacity:0;
  background:radial-gradient(circle,#fff 0 28%,rgba(255,255,255,0) 62%);animation:hxTwinkle 2.6s ease-in-out infinite}
#hp .tl>.hx-tile .hx-sp.a{left:12%;top:18%}
#hp .tl>.hx-tile .hx-sp.b{right:10%;top:34%;animation-delay:.9s;width:7px;height:7px}
#hp .tl>.hx-tile .hx-sp.c{left:46%;bottom:14%;animation-delay:1.7s;width:6px;height:6px}
#hp .tl>.hx-rank{animation-name:hxIn,hxFloat,hxGlowGold}
#hp .tl>.hx-rank{animation-duration:.6s,3.6s,2.8s;animation-iteration-count:1,infinite,infinite;animation-fill-mode:forwards,none,none;animation-timing-function:cubic-bezier(.2,.9,.3,1.2),ease-in-out,ease-in-out}
#hp .tl>.hx-family{animation-name:hxIn,hxFloat,hxGlowBlue;animation-duration:.6s,3.9s,3.1s;animation-iteration-count:1,infinite,infinite;animation-fill-mode:forwards,none,none;animation-timing-function:cubic-bezier(.2,.9,.3,1.2),ease-in-out,ease-in-out}
#hp .tl>.hx-cp{animation-name:hxIn,hxFloat,hxGlowPink;animation-duration:.6s,4.2s,2.6s;animation-iteration-count:1,infinite,infinite;animation-fill-mode:forwards,none,none;animation-timing-function:cubic-bezier(.2,.9,.3,1.2),ease-in-out,ease-in-out}
@keyframes hxIn{from{opacity:0;transform:translateY(14px) scale(.82)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes hxFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.5px)}}
@keyframes hxShine{0%,62%{left:-60%}100%{left:130%}}
@keyframes hxTwinkle{0%,100%{opacity:0;transform:scale(.4)}50%{opacity:1;transform:scale(1.25)}}
@keyframes hxBeat{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}
@keyframes hxGlowGold{0%,100%{box-shadow:0 6px 16px rgba(255,190,40,.25)}50%{box-shadow:0 6px 22px rgba(255,190,40,.7)}}
@keyframes hxGlowBlue{0%,100%{box-shadow:0 6px 16px rgba(140,90,255,.25)}50%{box-shadow:0 6px 22px rgba(140,90,255,.7)}}
@keyframes hxGlowPink{0%,100%{box-shadow:0 6px 16px rgba(255,90,170,.22)}50%{box-shadow:0 6px 22px rgba(255,90,170,.6)}}
@media (prefers-reduced-motion:reduce){#hp .tl>.hx-tile,#hp .tl>.hx-tile *{animation:none!important}#hp .tl>.hx-tile{opacity:1}}
</style>`;
const sp = '<i class="hx-sp a"></i><i class="hx-sp b"></i><i class="hx-sp c"></i>';
const tile = (cls, attr, label, img) => `<div class="${cls} hx-tile" ${attr} role="button" aria-label="${label}"><img src="/assets/home/${img}.webp" alt="${label}" draggable="false" decoding="async">${sp}<i class="hx-shine"></i></div>`;
const NEW = CSS + '<div class="tl">'
  + tile('t1 hx-rank', 'data-go="rank"', 'Ranking', 'home-ranking')
  + tile('t2 hx-family', 'data-toast="Family"', 'Family', 'home-family')
  + tile('t3 hx-cp', 'data-go="cp"', 'CP / Friend', 'home-cp')
  + '</div>';
module.exports = [{ name: 'home: Ranking / Family / CP-Friend cards use the supplied artwork + animation', find: OLD, replace: NEW }];
