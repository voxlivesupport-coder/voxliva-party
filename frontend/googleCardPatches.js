'use strict';
// Login: tapping "Continue with Google" opens a VoxLiva "Choose an account" card (cat mascot peeking over a white card, as in the owner's reference).
// The account LIST itself is drawn by Google in its own small secure popup (Firebase signInWithPopup, prompt=select_account): a website/app can never read
// or draw the accounts on a phone, so this card never shows e-mail addresses of its own - it only starts that Google popup.
const CSS = [
  '#vxob .vx-gcard{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;padding:96px 18px 24px;',
  'background:radial-gradient(90% 60% at 20% 10%,rgba(124,58,237,.55),transparent 60%),radial-gradient(80% 60% at 90% 90%,rgba(217,70,239,.38),transparent 60%),rgba(10,6,40,.88);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}',
  '#vxob .vx-gcard.vx-gc-on{display:flex}',
  '#vxob .vx-gc-box{position:relative;width:100%;max-width:360px;background:#fff;color:#202124;border-radius:22px;padding:30px 22px 18px;text-align:center;box-shadow:0 24px 70px rgba(0,0,0,.55)}',
  '#vxob .vx-gc-cat{position:absolute;left:50%;top:-84px;width:150px;height:112px;object-fit:cover;object-position:50% 0;transform:translateX(-50%);pointer-events:none;filter:drop-shadow(0 8px 14px rgba(0,0,0,.35))}',
  '#vxob .vx-gc-g{display:block;margin:34px auto 6px}',
  '#vxob .vx-gc-title{font:700 28px/1.15 var(--vx-head,inherit);margin:6px 0 4px;color:#202124}',
  '#vxob .vx-gc-sub{font-size:17px;color:#202124;margin:0 0 18px}',
  '#vxob .vx-gc-pick{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:54px;border:0;border-radius:999px;background:#1a73e8;color:#fff;font:700 17px/1 inherit;cursor:pointer}',
  '#vxob .vx-gc-pick:disabled{opacity:.7;cursor:default}',
  '#vxob .vx-gc-pick span.vx-gc-gw{display:inline-flex;width:30px;height:30px;border-radius:50%;background:#fff;align-items:center;justify-content:center}',
  '#vxob .vx-gc-cancel{display:block;width:100%;margin-top:10px;padding:13px;border:0;background:transparent;color:#1a73e8;font:600 16px/1 inherit;cursor:pointer}',
  '#vxob .vx-gc-note{font-size:13.5px;line-height:1.5;color:#5f6368;margin:14px 0 0}',
  '#vxob .vx-gc-note a{color:#1a0dab;text-decoration:underline}',
  '#vxob .vx-gc-err{min-height:0;margin:8px 0 0;font-size:14px;color:#d93025}'
].join('\n');

const CARD = [
  '<div class="vx-gcard" id="vx-gcard" role="dialog" aria-modal="true" aria-labelledby="vx-gtitle">',
  '  <div class="vx-gc-box">',
  '    <img class="vx-gc-cat" data-vx-cat src="" alt="">',
  '    <svg class="vx-gc-g" width="44" height="44" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9c4.4-4.1 6.9-10.2 6.9-17.6z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>',
  '    <h2 class="vx-gc-title" id="vx-gtitle">Choose an account</h2>',
  '    <p class="vx-gc-sub">to continue to VoxLiva</p>',
  '    <button type="button" class="vx-gc-pick" id="vx-gpick"></button>',
  '    <p class="vx-gc-err" id="vx-gerr" role="alert"></p>',
  '    <button type="button" class="vx-gc-cancel" id="vx-gclose">Cancel</button>',
  '    <p class="vx-gc-note">Google opens its own secure window with your accounts. VoxLiva only receives your name, email address and profile picture. Before using this app, review its <a href="/privacy-policy.html" target="_blank" rel="noopener">privacy policy</a> and <a href="#login">terms of service</a>.</p>',
  '  </div>',
  '</div>'
].join('\n');

module.exports = [
  { name: 'login: Google account card - styles',
    find: '#vxob .vx-legal a{color:var(--vx-blue)}',
    replace: '#vxob .vx-legal a{color:var(--vx-blue)}\n' + CSS },
  { name: 'login: Google account card - markup',
    find: '<p class="vx-legal">By continuing you agree to the VoxLiva <a href="#login">User Agreement</a>.</p>\n  </div>\n</section>',
    replace: '<p class="vx-legal">By continuing you agree to the VoxLiva <a href="#login">User Agreement</a>.</p>\n  </div>\n' + CARD + '\n</section>' }
];
