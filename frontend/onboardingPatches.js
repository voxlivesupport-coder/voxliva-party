'use strict';
// Onboarding: no Country screen and no Birthday field. The country is detected automatically (device time zone / language, default India).
module.exports = [
  { name: 'onboarding: remove the Birthday field',
    find: "  <label class=\"vx-f\" for=\"vx-bd\">Birthday</label>\n  <input class=\"vx-in\" id=\"vx-bd\" type=\"date\" value=\"1996-01-01\">\n",
    replace: '' },
  { name: 'onboarding: no birthday validation (age gate removed by the owner)',
    find: "  var bv=$('#vx-bd').value;\n  if(!bv||!/^\\d{4}-\\d{2}-\\d{2}$/.test(bv))return {m:'Please enter your birthday.',f:'#vx-bd'};\n  var d=new Date(bv+'T00:00:00');\n  if(isNaN(d.getTime())||d.getFullYear()<1900)return {m:'Please enter a valid birthday.',f:'#vx-bd'};\n  var now=new Date();if(d>now)return {m:'Birthday cannot be in the future.',f:'#vx-bd'};\n  var age=now.getFullYear()-d.getFullYear();var md=now.getMonth()-d.getMonth();if(md<0||(md===0&&now.getDate()<d.getDate()))age--;\n  if(age<13)return {m:'You must be at least 13 to use VoxLiva.',f:'#vx-bd'};",
    replace: "  var bv='';" },
  { name: 'onboarding: do not send a birthday',
    find: 'birthday:v.birthday,gender:gender,country:country,photoData:photoData',
    replace: 'gender:gender,country:country,photoData:photoData' },
  { name: 'onboarding: auto country',
    find: 'var country=null,gender=null,photoData=null,busy=false,created=null;',
    replace: "function vxAutoCountry(){var code='IN';try{var tz=(Intl.DateTimeFormat().resolvedOptions().timeZone||'');var T={'Asia/Dhaka':'BD','Asia/Kolkata':'IN','Asia/Calcutta':'IN','Asia/Karachi':'PK','Asia/Riyadh':'SA','Asia/Dubai':'AE','Asia/Qatar':'QA','Asia/Kuwait':'KW','Asia/Muscat':'OM','Africa/Tunis':'TN','Africa/Djibouti':'DJ','Asia/Tehran':'IR','Asia/Jakarta':'ID','Asia/Manila':'PH','Asia/Kuala_Lumpur':'MY','Asia/Ho_Chi_Minh':'VN','Asia/Bangkok':'TH','Europe/London':'GB','Europe/Madrid':'ES','Europe/Berlin':'DE'};if(T[tz])code=T[tz];else if(/^America\\//.test(tz))code='US';else{var m=String(navigator.language||'').match(/[-_]([A-Za-z]{2})$/);if(m)code=m[1].toUpperCase()}}catch(e){}\n  for(var i=0;i<C.length;i++){var f=C[i][0],cp=Array.from(f).map(function(ch){return ch.codePointAt(0)-127462+65});if(cp.length===2&&String.fromCharCode(cp[0],cp[1])===code)return C[i][1]}return 'India'}\nvar country=vxAutoCountry(),gender=null,photoData=null,busy=false,created=null;" },
  { name: 'onboarding: skip the Country screen (forward -> profile, back -> login)',
    find: "function show(id,fromPop){all('.vx-screen')",
    replace: "function show(id,fromPop){if(id==='vx-country')id=(cur==='vx-profile')?'vx-login':'vx-profile';all('.vx-screen')" },
];
