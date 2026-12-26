'use strict';
// The only login in the UI is Google. This stands in for the Firebase web SDK so browser tests can sign in without the network.
module.exports = (name) => `(function(){function A(){return{signInWithPopup:async function(){return{user:{displayName:${JSON.stringify(name)},getIdToken:async function(){return'test-id-token'}}}}}}
A.GoogleAuthProvider=function(){this.setCustomParameters=function(){}};window.firebase={apps:[1],auth:A};})();`;
