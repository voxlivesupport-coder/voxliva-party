'use strict';
// Animated GIFs: the original photo pickers redraw every picture on a <canvas> and re-encode it as JPEG, which flattens a GIF to one still frame.
// A GIF is now passed through untouched (the server already checks its signature and size). Max 8 MB, same as the server cap.
const GIF_LIMIT = 8 * 1024 * 1024;
module.exports = [
  { name: 'gif: shared picker (room picture / theme / badge) keeps an animated GIF',
    find: "inp.onchange=function(){var f=inp.files[0];if(!f)return;var r=new FileReader();",
    replace: "inp.onchange=function(){var f=inp.files[0];if(!f)return;if(f.type==='image/gif'){if(f.size>" + GIF_LIMIT + "){toast('That GIF is too large (max 8 MB)');return}var gr=new FileReader();gr.onload=function(){cb(gr.result)};gr.readAsDataURL(f);return}var r=new FileReader();" },
  { name: 'gif: sign-up photo keeps an animated GIF',
    find: "  rd.onload=function(){var im=new Image();\n    im.onerror=function(){setErr('Could not open that photo.')};",
    replace: "  rd.onload=function(){if(f.type==='image/gif'){if(f.size>" + GIF_LIMIT + "){setErr('That GIF is too large (max 8 MB).');return}photoData=rd.result;var gp=$('#vx-avimg');gp.src=photoData;gp.className='vx-photo';setErr('');return}var im=new Image();\n    im.onerror=function(){setErr('Could not open that photo.')};" }
];
