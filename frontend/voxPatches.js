'use strict';
// Daily reward pays DIAMONDS through the server; diamond icons replace coins; invite screen diamond icons.
const DG = "function dgDia(){if(typeof DIA==='undefined')return;document.querySelectorAll('#dg .dd .it b').forEach(function(b){if(!b.querySelector('img'))b.innerHTML='<img class=\"dia\" alt=\"Diamond\" src=\"'+DIA+'\" style=\"height:42px;width:100%;max-width:48px;object-fit:contain;vertical-align:middle\">'})}\n";module.exports = [
  { name: 'daily reward: diamond icons instead of coins',
    find: "function paint(){var signed=PP?PP.signed:0;",
    replace: DG + "function paint(){dgDia();var signed=PP?PP.signed:0;" },
  { name: 'daily reward: opening the dialog reads the real sign-in state from the server',
    find: "document.getElementById('fab').onclick=function(){paint();dr.classList.add('show')};",
    replace: "document.getElementById('fab').onclick=function(){paint();dr.classList.add('show');VoxApi.checkinState().then(function(s){if(!PP)return;PP.signed=s.streak;PP.lastSign=(!s.canClaim&&s.streak<7)?today():'';paint()}).catch(function(){})};" },
  { name: 'daily reward: claim through the server and receive DIAMONDS',
    find: "var g=rw[PP.signed];PP.signed++;PP.lastSign=today();if(g){PP.beans+=g;addRecord('Daily reward','+'+num(g)+' Beans')}ppSave();renderAll();paint();toast(g?'Signed in! +'+num(g)+' Beans':'Signed in!')};",
    replace: "btn.disabled=true;VoxApi.checkin().then(function(r){PP=r.p;PP.signed=r.streak;PP.lastSign=today();ppSave();renderAll();paint();toast(r.reward?'Signed in! +'+num(r.reward)+' Diamonds':'Signed in!')}).catch(function(err){paint();toast(VoxApi.errText(err))})};" },
  { name: 'invite: diamond icon on each reward record',
    find: "+num(r.amt)+'</b></div>';",
    replace: "+num(r.amt)+(typeof DIA!=='undefined'?' <img alt=\"Diamond\" src=\"'+DIA+'\" style=\"height:26px;width:auto;vertical-align:middle\">':'')+'</b></div>';" },
  { name: 'invite: diamond icons on the invite button and header (added by script; markup untouched)',
    find: "document.querySelectorAll('#v-inv img.dia').forEach(function(i){if(typeof DIA!=='undefined')i.src=DIA;});",
    replace: "(function(){var b=$('iv-share'),c=document.querySelector('#v-inv .iv-chest');if(b&&!b.querySelector('img')){b.insertAdjacentHTML('afterbegin','<img class=\"iv-d dia\" alt=\"Diamond\" style=\"height:38px;width:auto;vertical-align:middle;margin-right:10px\">')}if(c&&!c.querySelector('img')){c.innerHTML='<img class=\"iv-d dia\" alt=\"Diamond\" style=\"height:150px;width:auto\">'}})();document.querySelectorAll('#v-inv img.dia').forEach(function(i){if(typeof DIA!=='undefined')i.src=DIA;});" }
];
