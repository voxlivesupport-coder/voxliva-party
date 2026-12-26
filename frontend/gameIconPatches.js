'use strict';
// Room "Game" sheet: Teen Patti / Lucky777 / Greedy Food Wheel + Party Game (PK, Video/Music, Ludo) + Tools (Music, Store, Effect, Clean Chat) tiles use the supplied artwork
// (public/assets/games/*.webp). GreedyFarm and every other tile are untouched. Click ids (tp/sl/gb) are unchanged.
// NB: inside the room template '<' is stored as @@LT@@ (decoded at runtime), so it is used here too.
module.exports = [
  {
    name: 'game-icons: PGAMES artwork entries',
    find: `['Teen Patti','🃏','#6a2bb0,#2a0f55','tp'],['Lucky777','🎰','#d6382b,#7a1410','sl'],['Greedy Food Wheel','🍗','#f58ab4,#b2325f','gb']`,
    replace: `['Teen Patti','img:/assets/games/3patti.webp','transparent','tp'],['Lucky777','img:/assets/games/lucky777.webp','transparent','sl'],['Greedy Food Wheel','img:/assets/games/fruitbear.webp','transparent','gb']`,
  },
  {
    name: 'game-icons: tile() renders img: entries without the gradient box/shadow',
    find: `px;box-shadow:0 4px 10px rgba(0,0,0,.15)">'+it[1]+'@@LT@@/div>@@LT@@div style="font-size:36px`,
    replace: `px;'+(it[1].indexOf('img:')===0?'box-shadow:none':'box-shadow:0 4px 10px rgba(0,0,0,.15)')+'">'+(it[1].indexOf('img:')===0?'@@LT@@img alt="" draggable="false" src="'+it[1].slice(4)+'" style="width:100%;height:100%;object-fit:contain;pointer-events:none">':it[1])+'@@LT@@/div>@@LT@@div style="font-size:36px`,
  },
  {
    name: 'game-icons: PK',
    find: `['PK','⚔️','#3a8aff,#e0304a','pk']`,
    replace: `['PK','img:/assets/games/pk.webp','transparent','pk']`,
  },
  {
    name: 'game-icons: Video/Music',
    find: `['Video/Music','▶️','#9a3ae0,#4a1a86','vid']`,
    replace: `['Video/Music','img:/assets/games/video.webp','transparent','vid']`,
  },
  {
    name: 'game-icons: Ludo',
    find: `['Ludo','🎲','#f5b21a,#2aa84a','ludo']`,
    replace: `['Ludo','img:/assets/games/ludo.webp','transparent','ludo']`,
  },
  {
    name: 'game-icons: Music',
    find: `['Music','🎵','#e4e1fb','music']`,
    replace: `['Music','img:/assets/games/music.webp','transparent','music']`,
  },
  {
    name: 'game-icons: Store',
    find: `['Store','🏪','#fde4e2','store']`,
    replace: `['Store','img:/assets/games/store.webp','transparent','store']`,
  },
  {
    name: 'game-icons: Effect',
    find: `['Effect','✨','#e0f4e4','fx']`,
    replace: `['Effect','img:/assets/games/effect.webp','transparent','fx']`,
  },
  {
    name: 'game-icons: Clean Chat',
    find: `['Clean Chat','🧹','#e0eefc','clean']`,
    replace: `['Clean Chat','img:/assets/games/clean.webp','transparent','clean']`,
  },
];
