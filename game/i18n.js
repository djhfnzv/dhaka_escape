// English / Bangla text for Nishi. English strings are the keys; {name} marks a value.
export let lang = 'bn';
try { lang = localStorage.getItem('nishiLang') || 'bn'; } catch { /* default */ }

const BD = '০১২৩৪৫৬৭৮৯';
export const digits = s => lang === 'bn' ? String(s).replace(/[0-9]/g, d => BD[d]) : String(s);
export const fmtN = n => n.toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US');
export function t(en, vars) {
  let s = (lang === 'bn' && BN[en]) || en;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => vars[k] === undefined ? '' : typeof vars[k] === 'number' ? digits(vars[k]) : vars[k]);
  return s;
}
export const pick = (en, bn) => lang === 'bn' && bn ? bn : en;
export function setLang(l) { lang = l; try { localStorage.setItem('nishiLang', l); } catch { /* ignore */ } applyStatic(); }
export function applyStatic() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-bn]')) {
    if (el.dataset.en === undefined) el.dataset.en = el.innerHTML;
    el.innerHTML = lang === 'bn' ? el.dataset.bn : el.dataset.en;
  }
}

const BN = {
  // loading
  'Downloading the city… {n} MB': 'শহর ডাউনলোড হচ্ছে… {n} MB',
  'Could not load the map: {e}': 'ম্যাপ লোড করা যায়নি: {e}',
  'Laying roads and lakes…': 'রাস্তা আর লেক বসানো হচ্ছে…',
  'Raising 148,000 buildings…': '১,৪৮,০০০ ভবন তোলা হচ্ছে…',
  'Planting trees…': 'গাছ লাগানো হচ্ছে…',
  'Parking cars, CNGs and rickshaws…': 'গাড়ি, সিএনজি আর রিকশা রাখা হচ্ছে…',
  'Stocking 13,000 shops…': '১৩,০০০ দোকান সাজানো হচ্ছে…',
  'Finding survivors…': 'বেঁচে থাকা মানুষদের খোঁজা হচ্ছে…',
  'Drawing the city map…': 'শহরের ম্যাপ আঁকা হচ্ছে…',
  'Waking the city…': 'শহর জেগে উঠছে…',
  'Dhaka is ready: {b} buildings, {v} vehicles, {s} shops.': 'ঢাকা প্রস্তুত: {b}টি ভবন, {v}টি যানবাহন, {s}টি দোকান।',
  'Continue · day {d}, {h}:00': 'চালিয়ে যান · দিন {d}, {h}:০০',
  'Welcome back. Your progress was restored.': 'ফিরে আসায় স্বাগতম। আপনার খেলা আগের জায়গা থেকে চলছে।',
  'Dhaka is silent. Find Rahim Chacha: follow the gold light.': 'ঢাকা নিস্তব্ধ। রহিম চাচাকে খুঁজুন: সোনালি আলোটা অনুসরণ করুন।',
  'Crates mark real shops. Press E beside one. F gets into vehicles.': 'বাক্সগুলো আসল দোকান। পাশে দাঁড়িয়ে E চাপুন। F চাপলে গাড়িতে উঠবেন।',
  // inventory, kinds, vehicles
  'Food': 'খাবার', 'Water': 'পানি', 'Medkit': 'মেডকিট', 'Fuel can': 'জ্বালানির ক্যান', 'Scrap': 'স্ক্র্যাপ', 'Nail bat': 'পেরেক-ব্যাট', 'Cricket bat': 'ক্রিকেট ব্যাট',
  'food stall': 'খাবারের দোকান', 'water point': 'পানির কল', 'pharmacy': 'ফার্মেসি', 'hardware shop': 'হার্ডওয়্যারের দোকান', 'shop': 'দোকান', 'fuel station': 'পেট্রোল পাম্প',
  'White sedan': 'সাদা সেডান', 'Sedan': 'সেডান', 'CNG auto-rickshaw': 'সিএনজি অটোরিকশা', 'Rickshaw': 'রিকশা', 'Bus': 'বাস', 'Leguna': 'লেগুনা', 'Motorcycle': 'মোটরসাইকেল', 'Van-gari': 'ভ্যানগাড়ি', 'You climb on the van-gari. Pedalling uses stamina. H rings the bell.': 'ভ্যানগাড়িতে উঠলেন। প্যাডেল চালাতে দম লাগে। H চাপলে বেল বাজবে।', 'peacock rickshaw': 'ময়ূর রিকশা',
  'food (muri, bread, bananas)': 'খাবার (মুড়ি, পাউরুটি, কলা)', 'a water bottle': 'এক বোতল পানি', 'a medkit': 'একটি মেডকিট', 'scrap': 'স্ক্র্যাপ', 'a fuel can': 'একটি জ্বালানির ক্যান',
  '{n} food': '{n}টি খাবার', '{n} water': '{n} বোতল পানি', '{n} medkit': '{n}টি মেডকিট', '{n} medkits': '{n}টি মেডকিট', '{n} scrap': '{n}টি স্ক্র্যাপ', '{n} fuel can': '{n}টি জ্বালানির ক্যান', '{n} fuel cans': '{n}টি জ্বালানির ক্যান',
  // fire, bat, torch
  'Get out of the vehicle first.': 'আগে গাড়ি থেকে নামুন।',
  'A fire barrel needs {c} scrap. You have {n}.': 'আগুনের ড্রামের জন্য {c}টি স্ক্র্যাপ লাগে। আপনার আছে {n}টি।',
  'Your oldest fire burned out.': 'আপনার সবচেয়ে পুরোনো আগুনটা নিভে গেছে।',
  'No room here.': 'এখানে জায়গা নেই।',
  'Fire barrel lit. Nishi will not come near it.': 'আগুনের ড্রাম জ্বলছে। নিশি এর কাছে আসবে না।',
  'Your bat is already studded with nails.': 'আপনার ব্যাটে আগেই পেরেক লাগানো আছে।',
  'Upgrading the bat needs {c} scrap.': 'ব্যাট উন্নত করতে {c}টি স্ক্র্যাপ লাগে।',
  'Controller connected. Left stick walk, right stick look, RT attack or throttle, B use, X vehicle, Start pause.': 'কন্ট্রোলার যুক্ত হয়েছে। বাম স্টিকে হাঁটা, ডান স্টিকে চারপাশ দেখা, RT আঘাত বা গতি, B ব্যবহার, X গাড়ি, Start বিরতি।',
  'From the dark, someone calls your name: "{n}... {n}..." Do not answer.': 'অন্ধকার থেকে কেউ আপনার নাম ধরে ডাকছে: "{n}... {n}..." সাড়া দেবেন না।',
  'Head tracking: starting the camera and loading the face tracker...': 'হেড ট্র্যাকিং: ক্যামেরা চালু হচ্ছে, মুখ চেনার মডেল লোড হচ্ছে...',
  'Head tracking on. Sit normally and look at the screen for a moment to centre it. J recentres, K turns it off. The picture stays on this computer.': 'হেড ট্র্যাকিং চালু। স্বাভাবিকভাবে বসে কয়েক মুহূর্ত স্ক্রিনের দিকে তাকান, মাঝখান ঠিক হয়ে যাবে। J চাপলে আবার মাঝখানে আসে, K চাপলে বন্ধ। ছবি এই কম্পিউটারেই থাকে।',
  'Head tracking off.': 'হেড ট্র্যাকিং বন্ধ।', 'Head tracking: face found.': 'হেড ট্র্যাকিং: মুখ পাওয়া গেছে।',
  'Head tracking: face not found. Check the light and the camera.': 'হেড ট্র্যাকিং: মুখ পাওয়া যাচ্ছে না। আলো আর ক্যামেরা দেখুন।',
  'Head tracking needs camera permission. Allow the camera for this page, then press K again.': 'হেড ট্র্যাকিংয়ের জন্য ক্যামেরার অনুমতি লাগবে। এই পেজের জন্য ক্যামেরা চালু করে আবার K চাপুন।',
  'Head tracking could not start (no camera, or the face tracker failed to load).': 'হেড ট্র্যাকিং চালু হলো না (ক্যামেরা নেই, বা মুখ চেনার মডেল লোড হয়নি)।',
  'Head tracking direction reversed.': 'হেড ট্র্যাকিংয়ের দিক উল্টে দেওয়া হলো।', 'Head tracking recentred.': 'হেড ট্র্যাকিং আবার মাঝখানে আনা হলো।',
  'Head tracking (webcam): off': 'হেড ট্র্যাকিং (ওয়েবক্যাম): বন্ধ', 'Head tracking (webcam): on': 'হেড ট্র্যাকিং (ওয়েবক্যাম): চালু',
  'Music on.': 'সংগীত চালু।', 'Music off.': 'সংগীত বন্ধ।',
  'Controller disconnected.': 'কন্ট্রোলার বিচ্ছিন্ন হয়েছে।',
  'Third-person view.': 'থার্ড পারসন: নিজেকে দেখা যাচ্ছে।', 'First-person view.': 'ফার্স্ট পারসন।',
  'Nail bat ready: hits twice as hard.': 'পেরেক-ব্যাট তৈরি: দ্বিগুণ জোরে লাগে।',
  'Headlights on.': 'হেডলাইট জ্বলল।', 'Headlights off.': 'হেডলাইট নিভল।', 'Torch on.': 'টর্চ জ্বলল।', 'Torch off.': 'টর্চ নিভল।',
  'Minimap zoom: {z}.': 'মিনিম্যাপ জুম: {z}।', 'far': 'দূর', 'normal': 'স্বাভাবিক', 'close': 'কাছে',
  // vehicles
  'No vehicle close enough. Walk right up to one.': 'কাছে কোনো গাড়ি নেই। একদম পাশে গিয়ে দাঁড়ান।',
  'You climb on the rickshaw. Pedalling uses stamina. H rings the bell.': 'আপনি রিকশায় উঠলেন। প্যাডেল চালাতে দম লাগে। H চাপলে বেল বাজবে।',
  '{name}: fuel {f}%. H for the horn, T for headlights, R uses a fuel can.': '{name}: জ্বালানি {f}%। H হর্ন, T হেডলাইট, R দিয়ে জ্বালানির ক্যান।',
  'Slow down before getting out.': 'নামার আগে গতি কমান।',
  'The engine is flooded. Wait for the water to drop, or take a rickshaw.': 'ইঞ্জিনে পানি ঢুকেছে। পানি নামা পর্যন্ত অপেক্ষা করুন, নয়তো রিকশা নিন।',
  'Out of fuel. Use a fuel can (R) or walk.': 'জ্বালানি শেষ। জ্বালানির ক্যান দিন (R), নয়তো হেঁটে যান।',
  'Too deep to drive into the lake.': 'লেকের পানি অনেক গভীর, গাড়ি নামানো যাবে না।',
  'Filled the tank at the fuel station. 100%.': 'পাম্প থেকে ট্যাংক ভরা হলো। ১০০%।',
  'Get out (F) to search shops.': 'দোকান খুঁজতে নামুন (F)।',
  'Stand next to a car or CNG to use a fuel can.': 'জ্বালানির ক্যান দিতে গাড়ি বা সিএনজির পাশে দাঁড়ান।',
  'No fuel cans. Fuel stations (yellow) have them.': 'জ্বালানির ক্যান নেই। পেট্রোল পাম্পে (হলুদ) পাবেন।',
  'Poured in a fuel can: {f}%.': 'এক ক্যান জ্বালানি ঢালা হলো: {f}%।',
  'You run the Nishi down. It bursts into smoke.': 'আপনি নিশিটাকে চাপা দিলেন। সেটা ধোঁয়া হয়ে গেল।',
  // looting, using
  '{where}: found {items}.': '{where}: পাওয়া গেল {items}।',
  '{where}: already picked clean.': '{where}: কেউ আগেই সব নিয়ে গেছে।',
  'You drink the flood water. It tastes of the drains.': 'আপনি জমা পানি খেলেন। ড্রেনের স্বাদ।',
  'You drink lake water. Thirst eases, but your stomach turns.': 'আপনি লেকের পানি খেলেন। তৃষ্ণা মিটল, কিন্তু পেট মোচড় দিচ্ছে।',
  'No food left. Search food stalls (orange).': 'খাবার নেই। খাবারের দোকান খুঁজুন (কমলা)।',
  'No water left. Check water points (blue), or stand in the rain.': 'পানি নেই। পানির কল খুঁজুন (নীল), নয়তো বৃষ্টিতে দাঁড়ান।',
  'No medkits. Pharmacies are pink.': 'মেডকিট নেই। ফার্মেসিগুলো গোলাপি।',
  'The Nishi breaks into smoke.': 'নিশিটা ধোঁয়া হয়ে মিলিয়ে গেল।',
  // Nishi kinds: Chaya (shadow), Petni (wailing spirit), Daanob (brute)
  'The Chaya flickers out.': 'ছায়াটা দপ করে নিভে গেল।',
  'The Petni shrieks and dissolves.': 'পেত্নীটা চিৎকার করে মিলিয়ে গেল।',
  'The Daanob crumbles into ash.': 'দানবটা ছাই হয়ে ভেঙে পড়ল।',
  'You run the Chaya down. It scatters like smoke.': 'আপনি ছায়াটাকে চাপা দিলেন। সেটা ধোঁয়ার মতো ছড়িয়ে গেল।',
  'You run the Petni down. Her wail cuts off.': 'আপনি পেত্নীটাকে চাপা দিলেন। তার বিলাপ থেমে গেল।',
  'You ram the Daanob. It bursts into ash.': 'আপনি দানবটাকে ধাক্কা দিলেন। সেটা ছাই হয়ে ফেটে গেল।',
  'A Chaya: a fast shadow. Fragile, but it comes from the side.': 'ছায়া: দ্রুতগামী এক অন্ধকার। দুর্বল, কিন্তু পাশ থেকে আসে।',
  'A Petni is wailing. Her cry calls the other Nishi. Find her first.': 'একটা পেত্নী বিলাপ করছে। তার কান্না অন্য নিশিদের ডেকে আনে। আগে তাকে খুঁজে বের করুন।',
  'A Skondhokata: a headless man with a lantern. He cannot see you; keep out of his lantern light.': 'স্কন্ধকাটা: লণ্ঠন হাতে মাথাকাটা এক লোক। সে আপনাকে দেখতে পায় না; তার লণ্ঠনের আলো থেকে দূরে থাকুন।',
  'The Skondhokata drops his lantern and is gone.': 'স্কন্ধকাটা লণ্ঠন ফেলে মিলিয়ে গেল।',
  'You run the Skondhokata down. His lantern rolls away, still lit.': 'স্কন্ধকাটাকে চাপা দিলেন। তার লণ্ঠন জ্বলতে জ্বলতে গড়িয়ে গেল।',
  'A Daanob. It is slow, but its blow is heavy. Step back when it raises its arms.': 'দানব। ধীর, কিন্তু আঘাত ভারী। হাত তুললেই পিছিয়ে যান।',
  "You dodged the Daanob's blow.": 'আপনি দানবের আঘাত এড়িয়ে গেলেন।',
  // survivors
  'The oven is still cooling. Come back later, and stay off the main roads at night.': 'চুলা এখনো ঠান্ডা হচ্ছে। পরে এসো, আর রাতে বড় রাস্তায় যেও না।',
  'Bless you. Here, two bakarkhani from my oven, the best in Lalbagh. Come back after a while and I will bake more.': 'আল্লাহ তোমার ভালো করুক। এই নাও, আমার চুলার দুটো বাকরখানি, লালবাগের সেরা। কিছুক্ষণ পর এসো, আরও বানাবো।',
  'Old Dhaka never sleeps, and now it never wakes. Bring me 2 water and I will bake you bakarkhani.': 'পুরান ঢাকা কখনো ঘুমাত না, এখন আর জাগেই না। আমাকে ২ বোতল পানি এনে দাও, তোমার জন্য বাকরখানি বানাবো।',
  'Chai is cold, but you are always welcome here.': 'চা ঠান্ডা হয়ে গেছে, তবু তুমি সবসময় এখানে স্বাগত।',
  'Stay safe out there. The Nishi hate fire.': 'সাবধানে থেকো। নিশিরা আগুন সহ্য করতে পারে না।',
  'I do not know you. Stay near the fire, the Nishi come at dusk.': 'তোমাকে তো চিনি না। আগুনের কাছে থাকো, সন্ধ্যায় নিশিরা আসে।',
  'My peacock rickshaw is still out there. Follow the gold light.': 'আমার ময়ূর রিকশা এখনো বাইরে। সোনালি আলোটা ধরে যান।',
  'I still need {need}. You have {have}.': 'আমার এখনো লাগবে {need}। আপনার আছে {have}।',
  '{done}  (Reward: {r}.)': '{done}  (পুরস্কার: {r}।)',
  'New lead: {name}.': 'নতুন সূত্র: {name}।',
  'Final goal: Sadarghat, at dawn.': 'শেষ লক্ষ্য: ভোরে সদরঘাট।',
  // objectives
  'Reach Sadarghat launch terminal between 5 and 7 AM': 'ভোর ৫টা থেকে ৭টার মধ্যে সদরঘাট লঞ্চ টার্মিনালে পৌঁছান',
  'Find {name} ({role})': '{name}-কে খুঁজুন ({role})',
  'Talk to Babul: his rickshaw is back': 'বাবুলের সাথে কথা বলুন: তার রিকশা ফিরেছে',
  '{goal} (have {have}/{need})': '{goal} (আছে {have}/{need})',
  'Waypoint {n}': 'পিন {n}', 'Waypoint · {d}': 'পিন · {d}', 'Sadarghat launch': 'সদরঘাট লঞ্চঘাট',
  'Zoom {z}× · {d} per 100 px': 'জুম {z}× · ১০০ পিক্সেলে {d}',
  // world events
  'The sky turns black over Dhaka. Monsoon rain is coming.': 'ঢাকার আকাশ কালো হয়ে এলো। বর্ষার বৃষ্টি আসছে।',
  'Heavy monsoon rain. The streets will flood.': 'মুষলধারে বৃষ্টি। রাস্তায় পানি জমবে।',
  'It starts to rain.': 'বৃষ্টি শুরু হলো।',
  'The rain stops. The water will drain slowly.': 'বৃষ্টি থেমেছে। পানি ধীরে ধীরে নামবে।',
  'Day {d}. You made it through the night.': 'দিন {d}। রাতটা পার করলেন।',
  'Night falls. The Nishi are walking. Stay near fire, or keep moving.': 'রাত নেমেছে। নিশিরা হাঁটছে। আগুনের কাছে থাকুন, নয়তো চলতে থাকুন।',
  'The launch leaves at dawn, 5 to 7 AM. It is {t}. Light a fire and wait.': 'লঞ্চ ছাড়বে ভোরে, ৫টা থেকে ৭টার মধ্যে। এখন {t}। আগুন জ্বালিয়ে অপেক্ষা করুন।',
  // end screens
  'Dhaka outlasted you': 'ঢাকার কাছে হেরে গেলেন', 'The Nishi took you': 'নিশি আপনাকে নিয়ে গেল', 'You made it out of Dhaka': 'আপনি ঢাকা থেকে বেরিয়ে এলেন',
  'You survived until day {d}, broke {k} Nishi and helped {q} of 5 survivors.': 'আপনি {d} দিন পর্যন্ত টিকে ছিলেন, {k}টি নিশি ভেঙেছেন আর ৫ জনের মধ্যে {q} জনকে সাহায্য করেছেন।',
  'Your best run yet.': 'এটাই আপনার সেরা খেলা।', 'Best run: day {b}.': 'সেরা খেলা: দিন {b}।',
  'The launch pulls away from Sadarghat at {t} on day {d}, carrying you, Rahim, Nusrat, Babul, Sumon and Imran down the Buriganga. You broke {k} Nishi on the way.':
    'দিন {d}, সময় {t}: লঞ্চটা সদরঘাট ছেড়ে বুড়িগঙ্গা ধরে এগিয়ে চলল। সাথে আপনি, রহিম, নুসরাত, বাবুল, সুমন আর ইমরান। পথে আপনি {k}টি নিশি ভেঙেছেন।',
  // HUD
  'Dawn': 'ভোর', 'Daylight': 'দিন', 'Dusk': 'সন্ধ্যা', 'Night': 'রাত', 'heavy rain': 'মুষলধারে বৃষ্টি', 'rain': 'বৃষ্টি', 'flood {n} cm': 'জলাবদ্ধতা {n} সেমি',
  'Day {d} · Nishi broken: {k}': 'দিন {d} · নিশি ভাঙা: {k}',
  '{kmh} km/h': '{kmh} কিমি/ঘণ্টা', 'fuel {f}%': 'জ্বালানি {f}%', 'pedal power': 'প্যাডেলের জোরে', 'engine flooded': 'ইঞ্জিনে পানি',
  'F get out': 'F নামুন', 'H horn': 'H হর্ন', 'H bell': 'H বেল', 'T headlights': 'T হেডলাইট', 'Space handbrake': 'Space হ্যান্ডব্রেক',
  'E  Talk to {name}': 'E  {name}-এর সাথে কথা বলুন', 'E  Fill the tank': 'E  ট্যাংক ভরুন', 'E  Search {where}': 'E  খুঁজুন: {where}',
  'F  Ride the {v}': 'F  {v}-য় চড়ুন', 'F  Drive the {v}': 'F  {v} চালান', ' (fuel {f}%)': ' (জ্বালানি {f}%)', 'E  Drink the water (risky)': 'E  পানি খান (ঝুঁকি আছে)',
  'm': 'মি', 'km': 'কিমি',
  'Your car': 'আপনার গাড়ি',
  'You reached pin {n}.': 'আপনি পিন {n}-এ পৌঁছেছেন।',
  'Graphics: {q}.': 'গ্রাফিক্স: {q}।', 'Graphics lowered to {q} for smoother play (G to change).': 'খেলা মসৃণ রাখতে গ্রাফিক্স {q} করা হলো (G দিয়ে বদলান)।', 'low': 'নিম্ন', 'medium': 'মাঝারি', 'high': 'উচ্চ',
  'Your white sedan is parked nearby (75% fuel). Cars show as white boxes on the minimap. Walk up to one and press F.': 'আপনার সাদা সেডানটা কাছেই রাখা আছে (জ্বালানি ৭৫%)। মিনিম্যাপে গাড়িগুলো সাদা বাক্সের মতো দেখায়। কাছে গিয়ে F চাপুন।',
};
