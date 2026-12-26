# Old PingPong parts NOT carried over (and why)

| Old path | Reason |
|---|---|
| server.js (monolith, JSON persistence) | replaced by new modular Postgres-first server |
| agency*.js, hostSalary.js, payoutWithdrawal.js, rechargeWithdrawApproval.js | agency/payout business not in VoxLiva HTML |
| diamondSeller*.js, merchantCenter.js, payments/, wallet/rechargeService.js | merchant/payment gateway flows not in VoxLiva UI (recharge UI absent); may add later |
| ai/, ai-customer-service/, whatsapp/ | not in VoxLiva scope (customer service entry handled as inbox only) |
| games/classicSlotServer.js, luckyFruitServer.js, fruitWheel* | VoxLiva has no slot/fruit game |
| admin/, *Approval.js, controlCenter.js, rbac.js (partly) | old admin pages unrelated; minimal admin API written fresh |
| monitoring/ (grafana/prometheus), docker-compose, nginx.conf.example, ecosystem.config.js | not needed for Railway/Termux |
| android/, play-store-assets/, build-android-release.sh | native Android wrapper unrelated |
| public/ (old app.js, css, images, i18n, rankings) | replaced by VoxLiva HTML; its own assets are embedded |
| *.md update notes (≈40 files) | historical |
| perf/ JSON write queue, mobileMigration.js, scripts/*robin*, sfu-*-verify | JSON-era / unrelated tooling |
| friendshipCp.js, svip.js, vipApproval.js, badges.js, idLevel.js | logic reviewed later: only the rules VoxLiva UI needs will be re-implemented in SQL |
