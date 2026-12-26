'use strict';
// Same thresholds as the client's ppLvCalc (level comes from total diamonds gifted).
const T = [0, 0];
(() => { const S = [1000000,1200000,1500000,1800000,2000000,2500000,2800000,3200000,4000000]; let c = 0; for (let n = 1; n < 100; n++) { c += (n <= 9 ? S[n-1] : 4000000 + (n-9)*500000) * 5; T[n+1] = c; } })();
const levelOfGifted = (g) => { for (let n = 100; n >= 1; n--) if (Number(g) >= T[n]) return n; return 1; };
// Adds level/gifted/received to a card when the row carries user_stats; otherwise keeps the stored level.
const levelFields = (u) => u.gifted == null ? { level: u.level } : { level: levelOfGifted(u.gifted), gifted: Number(u.gifted), received: Number(u.received) || 0 };
module.exports = { levelOfGifted, levelFields };
