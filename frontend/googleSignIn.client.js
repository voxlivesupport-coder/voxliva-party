var googleBusy=false;
var firebaseConfig=null;
var firebaseSdkPromise=null;
function ensureFirebaseSdk(){
  if(window.firebase&&firebase.apps&&firebase.apps.length)return Promise.resolve();
  if(firebaseSdkPromise)return firebaseSdkPromise;
  function load(src){return new Promise(function(resolve,reject){var tag=document.createElement('script');tag.src=src;tag.onload=resolve;tag.onerror=function(){reject(new Error('Could not load Firebase SDK'))};document.head.appendChild(tag)})}
  firebaseSdkPromise=fetch('/api/config/firebase',{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error('Firebase configuration unavailable');return r.json()}).then(function(data){
    if(!data||data.enabled!==true||!data.config)throw new Error('Google sign-in is not configured for this deployment');
    firebaseConfig=data.config;
    return load('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
  }).then(function(){return load('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js')}).then(function(){
    if(!firebase.apps.length)firebase.initializeApp(firebaseConfig);
    return firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
  }).catch(function(e){firebaseSdkPromise=null;throw e});
  return firebaseSdkPromise;
}
/* Preload the Firebase SDK while the login screen is showing. Mobile browsers only allow a popup that opens inside the tap's user-gesture;
   if the SDK were downloaded AFTER the tap, a slow network would make the browser block the Google popup. */
try{var c=window.Capacitor;var nativeApp=!!(c&&typeof c.isNativePlatform==='function'&&c.isNativePlatform());if(!nativeApp&&window.VoxApi&&!VoxApi.hasSession())ensureFirebaseSdk().catch(function(){})}catch(e){}
function googleErrText(err){
  var c=err&&err.code;
  if(c==='auth/unauthorized-domain')return 'This website address is not allowed for Google sign-in. Open the app at http://localhost:3000 or at your HTTPS domain, and add that domain to Firebase Authorized domains.';
  if(c==='auth/popup-blocked')return 'The Google window was blocked. Allow pop-ups for this site and tap Continue with Google again.';
  if(c==='auth/network-request-failed')return 'No connection to Google. Check your internet and try again.';
  if(c==='auth/popup-closed-by-user'||c==='auth/cancelled-popup-request'||c==='auth/user-cancelled')return '';
  if(c==='auth/operation-not-supported-in-this-environment')return 'Google sign-in is not supported in this browser. Open VoxLiva in Chrome.';
  return (err&&err.message)||'Google Sign-In failed. Please try again.';
}
function vxGoogleLabel(){return '<span class="vx-gc-gw"><svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9c4.4-4.1 6.9-10.2 6.9-17.6z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg></span>Choose Google account'}
function vxGoogleCard(open){var c=$('#vx-gcard');if(c)c.classList.toggle('vx-gc-on',!!open);var e=$('#vx-gerr');if(e)e.textContent=''}
function vxGoogleErr(m){var e=$('#vx-gerr');if(e)e.textContent=m||''}
function startGoogleLogin(){
  if(googleBusy)return;
  googleBusy=true;var btn=$('#vx-gpick');btn.disabled=true;btn.textContent='Opening Google…';vxGoogleErr('');
  var cap=window.Capacitor;var native=!!(cap&&typeof cap.isNativePlatform==='function'&&cap.isNativePlatform());
  var loginFlow;
  if(native){
    var nativeAuth=cap.Plugins&&cap.Plugins.FirebaseAuthentication;
    if(!nativeAuth||typeof nativeAuth.signInWithGoogle!=='function')loginFlow=Promise.reject(new Error('Native Google Sign-In is not installed in this Android build'));
    else loginFlow=nativeAuth.signInWithGoogle().then(function(result){
      var token=result&&result.credential&&result.credential.idToken;
      var user=result&&result.user||{};
      var tokenPromise=typeof nativeAuth.getIdToken==='function'?nativeAuth.getIdToken().then(function(x){return (x&&x.token)||token}):Promise.resolve(token);
      return tokenPromise.then(function(idToken){
        if(!idToken)throw new Error('Google did not return a Firebase ID token');
        return VoxApi.firebaseLogin(idToken,{displayName:user.displayName||'VoxLiva User',countryName:country});
      });
    });
  }else loginFlow=ensureFirebaseSdk().then(function(){
    var provider=new firebase.auth.GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
    return firebase.auth().signInWithPopup(provider);
  }).then(function(result){
    if(!result||!result.user)throw new Error('Google account was not returned');
    return result.user.getIdToken(true).then(function(token){
      return VoxApi.firebaseLogin(token,{displayName:result.user.displayName||'VoxLiva User',countryName:country});
    });
  });
  loginFlow.then(function(profile){
    window.PP=profile;try{window.ppSave()}catch(e){}
    vxGoogleCard(false);var modal=document.getElementById('id-create-modal');if(modal)modal.classList.remove('show');
    root.classList.add('vx-off');document.body.classList.remove('vx-onb');
    if(window.renderAll)window.renderAll();
    /* Everything that started before the login (live socket, home lists, frames, inbox) ran without a session. Restart the page so it all starts signed in.
       Only when the session was really stored, otherwise a reload would drop back to the login screen. */
    if(VoxApi.hasSession()){try{sessionStorage.setItem('vox_open_popular','1')}catch(e){}location.reload()}
    else{if(window.show)window.show('home');var t=document.querySelectorAll('#tabs button');if(t[1])t[1].click()}
  }).catch(function(err){
    console.error('[VoxLiva Google Sign-In]',err);
    var msg=googleErrText(err);
    if(msg){vxGoogleErr(msg);toast(msg)}
    /* Unverified email: send Firebase's verification mail to that address, so its owner can verify and sign in again. */
    var u=!native&&err&&err.code==='google_account_required'&&window.firebase&&firebase.apps.length&&firebase.auth().currentUser;
    if(u&&!u.emailVerified&&u.sendEmailVerification)u.sendEmailVerification().then(function(){var m='We sent a verification link to your email. Open it, then tap Choose Google account again.';vxGoogleErr(m);toast(m)}).catch(function(){vxGoogleErr('Your email is not verified. Verify it, or use another Google account.')});
  }).then(function(){googleBusy=false;btn.disabled=false;btn.innerHTML=vxGoogleLabel()});
}


(function(){var b=$('#vx-gpick');if(b)b.innerHTML=vxGoogleLabel();
  $('#vx-gbtn').onclick=function(){if(!googleBusy)vxGoogleCard(true)};
  if(b)b.onclick=startGoogleLogin;
  var x=$('#vx-gclose');if(x)x.onclick=function(){if(!googleBusy)vxGoogleCard(false)};
  var card=$('#vx-gcard');if(card)card.addEventListener('click',function(e){if(e.target===card&&!googleBusy)vxGoogleCard(false)});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!googleBusy)vxGoogleCard(false)});
})();
