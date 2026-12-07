# Har release ke baad 10 minute ka check (Windows 10/11 laptop)

CI saare tests GitHub ki Windows Server machines par chalata hai. Yeh cheezein sirf aap ke asli laptop par pata chalti hain.
Har point ke aage **✅ / ❌ / chhoda** likhein. ❌ par screenshot aur Diagnostics → lifecycle report bhej dein.

Pehle: app ka version number note karein (update card par ya Settings mein).

## 1. Update (2 min)
1. 2 profiles start kar ke rakhein. Settings → Updates kholein. Naya version mila ho to download **khud shuru** ho jana chahiye (MB, speed aur "min baqi" dikhe). Download kitne MB ka hua, note karein.
2. Download ke beech WiFi 30 second band kar ke wapas on karein. Download **zero se nahi**, wahin se chalna chahiye ("retrying" dikhe phir aage badhe).
3. "Kya naya hai" ki list dikhe.
4. **Install and restart** dabayein. Dialog mein likha ho ke 2 profiles chal rahi hain. App band ho kar naye version mein khule.
5. Upar "AZWAH updated from … to …" aur **Start them again** button aaye. Dabane par dono profiles dobara khul jayein.
6. Saari profiles, proxies aur folders wahi hain.
7. Settings → Updates mein "Previous version" hissa dikhe (wapas jane ka button ya wajah ke wapas jana kyun mumkin nahi). Button dabana zaroori nahi.

## 2. Profile start / stop (2 min)
1. 2 purani profiles start karein. Dono alag windows mein khulein, taskbar par **alag icons** hon, aur title mein profile ka naam ho.
2. Ek profile mein pehle se logged-in site (jaise Shopify admin) kholein. Login bacha hua ho.
3. Dono Stop karein. Status "Stopped" ho, "error" nahi.

## 3. Internet band test (2 min)
1. Ek proxy wali profile start karein.
2. WiFi band karein, 1 minute intezar karein. **Browser khula rehna chahiye.** Pages load na hon, yeh theek hai.
3. WiFi wapas on karein, page reload karein. Page chal jaye.

## 4. Shopify aur speed (2 min)
1. Shopify admin mein Orders, Products aur Settings kholein, aur thoda scroll karein.
2. Koi "Aw, Snap!" na aaye. Aaye to app mein alert aana chahiye; alert ka screenshot lein.
3. Speed theek lagi? (tez / theek / slow)

## 5. Memory (1 min)
1. Profile settings mein **Memory Saver** on hai ya nahi (nayi profiles mein khud on hota hai).
2. 3–4 profiles aur kai tabs khol kar 10 minute background mein chhod dein. Purane tabs par click karne par woh dobara load hon, aur laptop slow na ho.

## 6. Proxy speed (1 min)
1. Proxies page par **Test** dabayein. Profile table mein proxy ke saath `ms` dikhe. 1200 ms se upar badge peela hota hai.

## 7. Rotating proxy test (1 min)
1. Agar koi rotating proxy hai (IP khud badalta rehta hai), us wali profile start karein.
2. 3–4 minute khula chhod dein. **Browser khula rehna chahiye** — baar baar band/restart nahi hona chahiye. (Sirf mulk ya timezone badalne par hi restart hota hai.)
3. Location badge IP badalta rahe to theek hai; browser band na ho.

---
Result is format mein bhejein: `version, Windows 10/11, RAM, 1✅ 2✅ 3❌ ...` aur ❌ wale points ki details.
