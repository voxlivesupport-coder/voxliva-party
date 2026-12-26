'use strict';
// Home: the old "Gift & Get!" emoji banner is replaced by the Voxliva 2027 banner image (public/assets/home/home-banner.webp).
const OLD = '<div class="bn"><span class="pp">🤵</span><span class="pp">💰</span><span class="tt2">Gift &amp; Get!</span><div class="bd"><i></i><i></i><i></i><i class="l"></i><i></i><i></i><i></i><i></i></div></div>';
const NEW = `<style id="hx-banner-css">
#hp .hx-banner{position:relative;margin:12px 14px 13px;border-radius:17px;overflow:hidden;aspect-ratio:2172/724;background:#1a0a33;box-shadow:0 7px 20px rgba(90,30,160,.35);
  opacity:0;animation:hxBnIn .6s cubic-bezier(.2,.9,.3,1.1) forwards,hxBnGlow 3.2s ease-in-out 1s infinite}
#hp .hx-banner img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;user-select:none;-webkit-user-drag:none;animation:hxBnZoom 9s ease-in-out infinite}
#hp .hx-banner .hx-shine{position:absolute;top:-20%;bottom:-20%;left:-50%;width:35%;pointer-events:none;background:linear-gradient(100deg,transparent,rgba(255,255,255,.4),transparent);transform:skewX(-18deg);animation:hxBnShine 5s ease-in-out 1.5s infinite}
@keyframes hxBnIn{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}
@keyframes hxBnZoom{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}
@keyframes hxBnShine{0%,60%{left:-50%}100%{left:130%}}
@keyframes hxBnGlow{0%,100%{box-shadow:0 7px 20px rgba(90,30,160,.3)}50%{box-shadow:0 7px 26px rgba(255,190,40,.55)}}
@media (prefers-reduced-motion:reduce){#hp .hx-banner,#hp .hx-banner *{animation:none!important}#hp .hx-banner{opacity:1}}
</style><div class="hx-banner" role="img" aria-label="Voxliva 2027"><img src="/assets/home/home-banner.webp" alt="Voxliva 2027" draggable="false" decoding="async"><i class="hx-shine"></i></div>`;
module.exports = [{ name: 'home: Voxliva 2027 banner image replaces the Gift & Get banner', find: OLD, replace: NEW }];
