'use strict';
// App icon / installable web-app metadata: browser tab, "Add to Home screen" and the Android launcher all use the VoxLiva cat icon.
module.exports = [
  { name: 'app icon: favicon + manifest + apple-touch-icon + theme colour',
    find: '<title>VoxLiva</title>',
    replace: '<title>VoxLiva</title><link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png"/><link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png"/><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"/><link rel="manifest" href="/manifest.webmanifest"/><meta name="theme-color" content="#060A3C"/><meta name="mobile-web-app-capable" content="yes"/>' }
];
