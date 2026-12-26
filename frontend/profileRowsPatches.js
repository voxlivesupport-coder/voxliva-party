'use strict';
// Profile page rows (Vehicle / Frame / Medal / Gift) are drawn from the server by public/js/vox-follow.js once it has data;
// the page's own local paint() must then not wipe them.
module.exports = [
  { name: 'profile rows: local paint() steps aside when server data is loaded',
    find: "function paint(){var q=function(i){return document.getElementById(i)};if(!q('piVeh'))return;",
    replace: "function paint(){var q=function(i){return document.getElementById(i)};if(!q('piVeh'))return;if(window.VoxProfileRows&&window.VoxProfileRows.live()){window.VoxProfileRows.render();return}" }
];
