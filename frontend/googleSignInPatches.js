'use strict';
// Keeps the Google / Firebase sign-in client code inside the build pipeline, so `npm run build:frontend` never wipes it.
// The client code itself is a readable file (frontend/googleSignIn.client.js) instead of one escaped string.
const fs = require('fs');
const path = require('path');
module.exports = [{
  name: 'login: Google / Firebase sign-in client code',
  find: "$('#vx-gbtn').onclick=function(){show('vx-country')};   /* UI only: no Google OAuth is wired in the supplied files */",
  replace: fs.readFileSync(path.join(__dirname, 'googleSignIn.client.js'), 'utf8').replace(/\s+$/, '')
}];
