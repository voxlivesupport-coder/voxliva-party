'use strict';
// v-rank (Honor/Charm/Room x Daily/Weekly/Monthly) now reads real rankings from /api/rankings. JS-only; each find matches exactly once.
module.exports = [
  {
    "name": "rank vars",
    "find": "var tab=0,per=1,mult=",
    "replace": "var RNG='',ME={rank:0,amount:0},rkSeq=0,tab=0,per=1,mult="
  },
  {
    "name": "rank load()",
    "find": "var P=[];\nvar R=['Pooja'",
    "replace": "var P=[];\nfunction rkAv(x){return x.photo&&/^(\\/uploads\\/|https:\\/\\/)/.test(x.photo)?'<img src=\"'+escH(x.photo)+'\" alt=\"\" style=\"width:100%;height:100%;border-radius:50%;object-fit:cover\">':escH(String(x.name||'?').slice(0,1).toUpperCase())}\nfunction load(){var seq=++rkSeq;VoxApi.rankings(['honor','charm','room'][tab],['daily','weekly','monthly'][per]).then(function(r){if(seq!==rkSeq)return;RNG=r.range||'';ME=r.me||{rank:0,amount:0};P=(r.rows||[]).map(function(x){return [escH(x.name),rkAv(x),x.amount,'',x.level]});render()}).catch(function(){if(seq!==rkSeq)return;P=[];RNG='';ME={rank:0,amount:0};render()})}\nvar R=['Pooja'"
  },
  {
    "name": "rank amount format",
    "find": "function f(n){return n>=1?n.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'M':Math.round(n*1000)+'K'}",
    "replace": "function f(n){n=Number(n)||0;return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':String(Math.round(n))}"
  },
  {
    "name": "rank badge",
    "find": "function bgs(p){return '<span class=\"bg\" style=\"--b:'+SC[p[3]]+'\">'+p[3]+'</span><span class=\"lp\" style=\"--c:#c03030\">Lv.'+p[4]+'</span>'}",
    "replace": "function bgs(p){return '<span class=\"lp\" style=\"--c:#c03030\">Lv.'+p[4]+'</span>'}"
  },
  {
    "name": "rank rows from server",
    "find": "var L=P.map(function(p,i){return [tab===2?R[i]:p[0],p[1],p[2]*m*sh,p[3],p[4]]});",
    "replace": "var L=P.map(function(p){return [p[0],p[1],p[2],p[3],p[4]]});"
  },
  {
    "name": "rank period label",
    "find": "document.getElementById('rkd').textContent='Time period '+D;",
    "replace": "document.getElementById('rkd').textContent='Time period '+RNG;"
  },
  {
    "name": "rank empty podium slot",
    "find": "function c(i,cl){var p=L[i];",
    "replace": "function c(i,cl){var p=L[i]||['—','','','',0];"
  },
  {
    "name": "rank me position",
    "find": "<span class=\"nb\" style=\"width:56px;font-size:20px\">—</span>",
    "replace": "<span class=\"nb\" style=\"width:56px;font-size:20px\">'+(ME.rank?ME.rank:'—')+'</span>"
  },
  {
    "name": "rank me amount",
    "find": "<span class=\"am\">0 <i class=\"cn2\"></i></span></div>';\ndocument.getElementById('rkl').innerHTML=h}",
    "replace": "<span class=\"am\">'+f(ME.amount)+' <i class=\"cn2\"></i></span></div>';\ndocument.getElementById('rkl').innerHTML=h}"
  },
  {
    "name": "rank tab click",
    "find": "tab=+b.dataset.k;document.querySelectorAll('#rkt button').forEach(function(x){x.classList.toggle('on',x===b)});render()",
    "replace": "tab=+b.dataset.k;document.querySelectorAll('#rkt button').forEach(function(x){x.classList.toggle('on',x===b)});load()"
  },
  {
    "name": "rank period click",
    "find": "per=+b.dataset.p;document.querySelectorAll('#rkp button').forEach(function(x){x.classList.toggle('on',x===b)});render()",
    "replace": "per=+b.dataset.p;document.querySelectorAll('#rkp button').forEach(function(x){x.classList.toggle('on',x===b)});load()"
  },
  {
    "name": "rank init",
    "find": "window.ppRenderRank=render;render()})();",
    "replace": "window.ppRenderRank=render;render();var _rv=document.getElementById('v-rank'),_rkAt=0;if(window.MutationObserver&&_rv)new MutationObserver(function(){if(_rv.style.display==='block'&&Date.now()-_rkAt>15000){_rkAt=Date.now();load()}}).observe(_rv,{attributes:true,attributeFilter:['style']})})();"
  }
];
