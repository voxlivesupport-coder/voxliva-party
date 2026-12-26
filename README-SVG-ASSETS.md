# VoxLiva — Dynamic SVG Frame & Gift Management

## কীভাবে ব্যবহার করবেন (Admin)
1. Admin Panel খুলুন (`/admin.html`) → **Management → Frame Management** (ফ্রেম) অথবা **Gift Management → SVG Gifts** (গিফট)।
2. `.svg` ফাইল বাছুন (সর্বোচ্চ 500 KB; ফ্রেম প্রায় বর্গাকার হতে হবে)। নাম ফাইলের নাম থেকে আসে (`Golden_Fire_Swirl.svg` → "Golden Fire Swirl"), বদলানো যায়।
3. Diamond Price দিন (ফ্রেমে Duration দিন, ফাঁকা = Permanent) → **Publish**।
4. ফ্রেম সঙ্গে সঙ্গে Frame Shop-এ আসে; গিফট Gift Box-এ আসে। Active/Inactive, Price, Rename, Delete যেকোনো সময় বদলানো যায়। সোর্স কোড বদলাতে হয় না।
5. **Send frame to a user**: User ID (৮ সংখ্যা) + ফ্রেম + Duration + Note → Send। Revoke বাটনে ফ্রেম তুলে নেওয়া যায়। প্রতিটির History আছে এবং ইউজার in-app notice পায়।

## Installation
কোনো নতুন প্যাকেজ লাগে না।
```
npm install
npm run migrate        # 016_dynamic_svg_assets.sql সহ সব migration (শুধু নতুন যোগ হয়, পুরোনো ডেটা মোছে না)
npm run build          # syntax check + frontend build + UI verify
npm start
```
Termux-এ আগের মতোই `START-VOXLIVA-TERMUX.sh` চলবে।

## নিয়ম (Business rules, server-এ প্রয়োগ করা)
- Admin API: `/api/admin/frames*`, `/api/admin/svg-gifts*`, `/api/admin/frame-assign|revoke`, `/api/admin/asset-assignments` — সবকটিতে server-side `requireAuth + requireAdmin`।
- দাম ও মেয়াদ সবসময় DB থেকে পড়া হয়; client-এর পাঠানো দাম বিশ্বাস করা হয় না।
- Frame কেনা: wallet row-lock + idempotency key → double click / concurrent request-এ একবারই Diamond কাটে। Permanent frame দ্বিতীয়বার কেনা যায় না; timed frame আবার কিনলে মেয়াদ বাড়ে (Renew)।
- Inactive/archived frame বা gift সাধারণ ইউজার দেখে না বা কিনতে পারে না। তবে মালিক ইতিমধ্যে কেনা inactive ফ্রেম পরতে ও My Items-এ দেখতে পারে।
- Delete: কেউ ব্যবহার করে থাকলে (মালিকানা, কেনার/পাঠানোর ইতিহাস, assignment) soft delete — ইতিহাস অক্ষত। অব্যবহৃত হলে hard delete (asset সহ)।
- Gift দাম বদলালে শুধু পরের send-এ নতুন দাম; পুরোনো transaction-এর `diamonds_spent` বদলায় না।
- Gift send ও Diamond কাটা একই DB transaction-এ (বিদ্যমান wallet সিস্টেম)।
- Duplicate assign নীতি: চলমান timed frame-এ আবার assign করলে মেয়াদ বাড়ে; permanent frame আগে থেকে থাকলে 409 `already_owned`।
- SVG নিরাপত্তা: Content-Type + `.svg` extension + XML parse + size limit; `<script>`, `on*` handler, `javascript:`, external URL/resource, `foreignObject` ইত্যাদি **reject**; বাকিটা sanitize করে re-serialize। SVG ফাইল DB-তে (sanitized content) থাকে, তাই asset ও record আলাদা হয়ে orphan হয় না। Original filename, random storage name ও asset ID আলাদা; একই নামে আপলোডে আগেরটি overwrite হয় না। `/assets/svg/:name` CSP `default-src 'none'` + `nosniff` দিয়ে serve হয়।

## Termux-এ আপনি যা চালাবেন (sandbox-এ চালানো যায়নি)
```
VOX_TEST_DATABASE_URL=postgres://<user>@localhost:5432/voxliva_test npm run test:svg-integration
npm run test:integration       # বিদ্যমান PG integration
npm test                       # unit tests (sandbox-এ 358/358 পাস)
```
হাতে-দেখার চেকলিস্ট: ১) Admin-এ SVG ফ্রেম আপলোড → Shop-এ আসে? ২) কিনুন → Diamond কমে, My Items-এ আসে, Equip করলে রুমের seat-এ দেখায়? ৩) Admin থেকে User ID দিয়ে ফ্রেম পাঠান → ইউজারের কাছে notice আসে? ৪) SVG গিফট আপলোড → Gift Box-এ দেখায়, পাঠালে সবার ফোনে animation চলে, Diamond কাটে? ৫) `<script>` যুক্ত SVG আপলোড → reject।
