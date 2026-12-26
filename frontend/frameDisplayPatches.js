'use strict';
// Golden Fire Swirl display: profile avatar and shop preview use the shared real-SVGA module (public/js/vox-frame.js).
// The old code pointed the parent's SVGA player at a <canvas> living in the room iframe (wrong document; a canvas is not a valid
// SVGA container), so the shop preview could not animate; the profile painter also leaked one player per open.
module.exports = [
  { name: "profile: avatar frame comes from the server profile via the shared SVGA module",
    find: "var f=profile&&profile.frame;if(f&&f.frameId==='golden_fire_swirl'&&window.SVGA){var wrap=document.createElement('div');wrap.className='vx-svga-frame';var canvas=document.createElement('canvas');canvas.id='vxProfileSvga'+Date.now();canvas.width=320;canvas.height=320;wrap.appendChild(canvas);avEl.appendChild(wrap);try{var player=new SVGA.Player('#'+canvas.id),parser=new SVGA.Parser('#'+canvas.id);window.__vxProfileFramePlayers=window.__vxProfileFramePlayers||[];window.__vxProfileFramePlayers.push(player);parser.load('/assets/golden_fire_swirl_frame.svga',function(item){player.setVideoItem(item);player.startAnimation();});}catch(e){console.warn('SVGA frame could not start',e);}}",
    replace: "var f=profile&&profile.frame;avEl.removeAttribute('data-vx-frame');if(window.VoxFrame)window.VoxFrame.schedule();" },
  { name: "shop preview: mount is a div handled by VoxFrame.mount (open tag)",
    find: "return '@@LT@@canvas id=",
    replace: "return '@@LT@@div data-vx-mount=golden_fire_swirl id=" },
  { name: "shop preview: mount is a div handled by VoxFrame.mount (close tag)",
    find: "></canvas>';}",
    replace: "></div>';}" }
];
