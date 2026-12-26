'use strict';
// Room themes are the owner-supplied pictures only; the old colour themes are removed.
const BLOCK = "var THEMES={\n voxliva:{n:'VoxLiva',bg:'url(/assets/themes/voxliva.webp) center/cover no-repeat',castle:false},\n moon:{n:'Moon Palace',bg:'url(/assets/themes/moon.webp) center/cover no-repeat',castle:false},\n crown:{n:'Royal Crown',bg:'url(/assets/themes/crown.webp) center/cover no-repeat',castle:false},\n dragon:{n:'Dragon Fire',bg:'url(/assets/themes/dragon.webp) center/cover no-repeat',castle:false},\n crystal:{n:'Crystal Sea',bg:'url(/assets/themes/crystal.webp) center/cover no-repeat',castle:false},\n phoenix:{n:'Golden Phoenix',bg:'url(/assets/themes/phoenix.webp) center/cover no-repeat',castle:false},\n pink:{n:'Pink Queen',bg:'url(/assets/themes/pink.webp) center/cover no-repeat',castle:false},\n swan:{n:'Swan Love',bg:'url(/assets/themes/swan.webp) center/cover no-repeat',castle:false},\n party:{n:'Party Night',bg:'url(/assets/themes/party.webp) center/cover no-repeat',castle:false}\n};";
module.exports = (html) => {
  const edit = (re, to) => { if ((html.match(re) || []).length < 1) throw new Error('theme patch did not match ' + re); html = html.replace(re, () => to); };
  edit(/var THEMES=\{\n[\s\S]*?\n\};/, BLOCK);
  edit(/theme:'castle'/, "theme:'voxliva'");
  edit(/S\.theme\|\|'castle',bg=\$\('#bg'\)/, "S.theme||'voxliva',bg=$('#bg')");
  edit(/th=THEMES\[t\]\|\|THEMES\.castle/, 'th=THEMES[t]||THEMES.voxliva');
  edit(/deco\.style\.visibility=isImg\?'hidden':'';/, "deco.style.visibility='hidden';");
  return html;
};
