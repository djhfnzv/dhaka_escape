// story_text.js: every line of the five-friends storyline, in Bangla and English. Pure data: no three.js, no DOM.
// main.js and story_director.js decide when a line plays; this file only says what it says.
//
// SOURCE: the writer's dialogue script "নিশি: সংলাপ" (docs/DIALOGUE_SCRIPT_raw.txt). The script is canon: spoken Bangla
// and English are word for word (only PDF line breaks fixed). Friends say "তুই" to each other; Rahim, Babul, Sumon and
// Ayesha speak in their own dialect. Text the script puts in brackets is stage direction and is never spoken: it sits in
// `dir`, or in a line of its own marked `stage: true`. HUD text (objectives, labels, rewards) is not in the script.
// docs/integration/story_text_v2.md says which export is which scene, and when it plays.
//
// Shapes:
//   a text            { en, bn }
//   a spoken line     { who, en, bn, ...fields }
//     who:     a CAST id ('asif', 'saadad', 'shihab', 'mueen', 'nowshad') | 'rahim' | 'mufti' | 'ayesha' | 'nusrat' |
//              'babul' | 'sumon' | 'imran' | 'radio' | 'nishi' (a Nishi call) | 'family' (Rahim's family, from the
//              shore) | 'signal' (a Morse signal, translated) | 'all' (everyone at once) | 'narrator' (stage lines only)
//     dir:     { en, bn } stage direction for this line (how it is said, what the speaker does). Never spoken.
//     stage:   true: the whole line is a stage direction (caption or scene action, never voiced)
//     via:     'phone' | 'radio' (Rahim's radio / a broadcast) | 'teamRadio' (the friends' relay radio) | 'morse'
//     only:    a CAST id: only that player hears or sees this line
//     to:      who the line is addressed to (a CAST or NPC id)
//     calls:   a Nishi line: the CAST id it calls by name
//     voice:   whose voice a Nishi / shore line uses: a CAST id, 'mother', 'woman', 'child', or a list of them
//     from:    'dark' | 'shore': where an unseen voice comes from
//     whisper: true: whispered (no Nishi wake)
//     crackle: true: the radio crackles under it (the tell of a Nishi)
//     cue:     a moment in the scene; at: suggested seconds from the scene start (FLASH)
//     clue:    1-6: the line carries Rahim's clue n
//     needsRahim: true: drop the line when Rahim was left behind (scene 6.2)
//     needsFuel:  true: only when the fuel cans were brought
//     recorded:   true: must be a real voice recording (Rahim's last two lines); audio: a real recording to play
//     fx:      scene effects the line implies, e.g. ['musicStop']
// Templates use {name}, {me}, {friend}, {district}, {n}, {min}; fill() replaces them. The same placeholders appear in
// en and bn.

const L = (en, bn) => ({ en, bn });
const S = (who, en, bn, extra) => ({ who, en, bn, ...extra });
const D = (en, bn) => ({ en, bn }); // a stage direction attached to a line
const STAGE = (en, bn, extra) => ({ who: "narrator", stage: true, en, bn, ...extra });

// fill a template: fill('{name} got out', { name: 'Asif' }). Unknown keys are left as they are.
export const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

// ================================================================ speakers that are not in CAST (names as the script writes them)
export const SPEAKERS = {
  asif: L("Asif", "আসিফ"), saadad: L("Saadad", "সাদাদ"), shihab: L("Shihab", "শিহাব"), mueen: L("Mueen", "মুঈন"), nowshad: L("Nowshad", "নওশাদ"),
  rahim: L("Rahim Chacha", "রহিম চাচা"), mufti: L("Mufti", "মুফতি"), ayesha: L("Ayesha Apa", "আয়েশা আপা"), nusrat: L("Nusrat", "নুসরাত"),
  babul: L("Babul", "বাবুল"), sumon: L("Sumon Mistri", "সুমন মিস্ত্রি"), imran: L("Imran", "ইমরান"),
  radio: L("Radio", "রেডিও"), nishi: L("From the dark", "অন্ধকার থেকে"), shore: L("From the bank", "পাড় থেকে"),
  family: L("From the bank", "পাড় থেকে"), signal: L("Signal", "সংকেত"), all: L("Everyone", "সবাই"),
};

// ================================================================ the script's parts (title cards) and scenes
// PARTS: one card per part. beats: the story beats (story_director BEAT) the part covers; start: the scene that opens it.
export const PARTS = [
  { id: "prologue", beats: [0, 1, 2], start: "0.1", en: "Prologue", bn: "প্রস্তাবনা", sub: L("The message, the journey and the adda", "মেসেজ, যাত্রা আর আড্ডা") },
  { id: "part1", beats: [3], start: "1", en: "Part 1", bn: "পর্ব ১", sub: L("The White Light", "সাদা আলো") },
  { id: "part2", beats: [4], start: "2.1", en: "Part 2", bn: "পর্ব ২", sub: L("The Empty City and the First Job", "খালি শহর আর প্রথম কাজ") },
  { id: "part3", beats: [5], start: "3.1", en: "Part 3", bn: "পর্ব ৩", sub: L("Rescuing the Mufti", "মুফতিকে উদ্ধার") },
  { id: "part4", beats: [6, 7], start: "4.1", en: "Part 4", bn: "পর্ব ৪", sub: L("Five Friends, Five Directions", "পাঁচ দিকে পাঁচজন") },
  { id: "part5", beats: [8], start: "5.1", en: "Part 5", bn: "পর্ব ৫", sub: L("Two Signals", "দুটো সংকেত") },
  { id: "part6", beats: [9, 10], start: "6.1", en: "Part 6", bn: "পর্ব ৬", sub: L("The Bus, Lalbagh and the Tunnel", "বাস, লালবাগ আর সুড়ঙ্গ") },
  { id: "part7_8", beats: [11, 12], start: "7.1", en: "Parts 7–8", bn: "পর্ব ৭–৮", sub: L("The Ghat and the River", "ঘাট আর নদী") },
  { id: "part9", beats: [13, 14], start: "9.1", en: "Part 9", bn: "পর্ব ৯", sub: L("Dawn, the Endings and After the Credits", "ভোর, পরিণতি আর ক্রেডিটের পরে") },
];
export const partForBeat = b => PARTS.find(p => p.beats.includes(b)) || null;

// SCENES: the script's scene headers. when: the trigger the script gives (a stage direction, never spoken); note: production notes.
export const SCENES = {
  "0.1": { part: "prologue", beat: 0, title: L("The message", "মেসেজ"), when: L("Day 0, 4:44 PM. On all five phones at the same moment.", "দিন ০, বিকেল ৪:৪৪। পাঁচজনের ফোনে একই সময়ে।") },
  "0.2": { part: "prologue", beat: 1, title: L("Asif's car (Khilkhet to the airport)", "আসিফের গাড়ি (খিলক্ষেত থেকে বিমানবন্দর)"), when: L("When the car starts moving.", "গাড়ি চলতে শুরু করলে।") },
  "0.3": { part: "prologue", beat: 1, title: L("The group call", "গ্রুপ কল"), when: L("After getting on the expressway.", "এক্সপ্রেসওয়েতে ওঠার পর।") },
  "0.4": { part: "prologue", beat: 2, title: L("The adda", "আড্ডা"), when: L("When everyone is within 15 m of the stall.", "সবাই দোকানের ১৫ মিটারের মধ্যে এলে।") },
  "1": { part: "part1", beat: 3, title: L("The White Light", "সাদা আলো"), when: L("6:15 PM. The maghrib azan has begun. The main story starts here.", "সন্ধ্যা ৬:১৫। মাগরিবের আজান শুরু হয়েছে। এখান থেকে মূল গল্প শুরু।") },
  "2.1": { part: "part2", beat: 4, title: L("Morning", "সকাল"), when: L("Day 1, 8 AM. Everyone wakes up beside the fire.", "দিন ১, সকাল ৮টা। সবাই আগুনের পাশে জেগে ওঠে।") },
  "2.2": { part: "part2", beat: 4, title: L("Tea, fire and the radio", "চা, আগুন আর রেডিও"), when: L("As each part starts, Chacha tells that player.", "প্রত্যেক অংশ শুরু হলে চাচা সেই খেলোয়াড়কে বলেন।") },
  "2.3": { part: "part2", beat: 4, title: L("Radio fragments", "রেডিওর টুকরো"), when: L("When the radio comes on. Each player hears only their own line.", "রেডিও চালু হলে। প্রত্যেক খেলোয়াড় শুধু নিজের লাইনটা শোনে।") },
  "3.1": { part: "part3", beat: 5, title: L("The empty mosque", "খালি মসজিদ"), when: L("Day 1, noon. Inside Baitul Mukarram.", "দিন ১, দুপুর। বায়তুল মোকাররমের ভেতরে।") },
  "3.2": { part: "part3", beat: 5, title: L("The stalled train", "থেমে থাকা ট্রেন"), when: L("Dusk is falling. The Nishi gather below the viaduct.", "সন্ধ্যা নামছে। ভায়াডাক্টের নিচে নিশিরা জড়ো হচ্ছে।") },
  "3.3": { part: "part3", beat: 5, title: L("The first azan", "প্রথম আজান"), when: L("Back at the mosque.", "মসজিদে ফিরে।") },
  "4.1": { part: "part4", beat: 6, title: L("The drop-off", "ড্রপ-অফ"), when: L("Day 2, dawn. Asif's car, heading north from the mosque.", "দিন ২, ভোর। আসিফের গাড়ি, মসজিদ থেকে উত্তরে।") },
  "4.2": { part: "part4", beat: 7, title: L("The mentors", "গুরুরা"), when: L("When each player reaches their own district.", "প্রত্যেক খেলোয়াড় নিজের এলাকায় পৌঁছালে।") },
  "4.3": { part: "part4", beat: 7, title: L("The relay", "রিলে"), when: L("When Saadad sets up the antenna on the Uttara North platform.", "সাদাদ উত্তরা নর্থ প্ল্যাটফর্মে অ্যান্টেনা বসালে।") },
  "4.4": { part: "part4", beat: 7, title: L("The first night alone", "প্রথম একা রাত"), when: L("Night 2. The Nishi call in a friend's voice. If there is crackle, it is fake.", "রাত ২। নিশিরা বন্ধুর গলা নকল করে ডাকে। খসখস শব্দ থাকলে নকল।") },
  "5.1": { part: "part5", beat: 7, title: L("Imran's broadcast", "ইমরানের সম্প্রচার"), when: L("Day 3, Gulshan 2. After Saadad gives Imran 3 bottles of water. At the end Saadad chooses.", "দিন ৩, গুলশান ২। সাদাদ ইমরানকে ৩ বোতল পানি দেওয়ার পর। শেষে সাদাদ বেছে নেয়।") },
  "5.2": { part: "part5", beat: 8, title: L("The nine o'clock signal", "রাত ন'টার সংকেত"), when: L("Day 3, 9 PM. Two signals come at once.", "দিন ৩, রাত ৯টা। দুটো সংকেত একসাথে আসে।") },
  "6.1": { part: "part6", beat: 9, title: L("The pickup", "পিকআপ"), when: L("Day 4, 5 PM. Asif's bus, from Uttara heading south. One line at each stop.", "দিন ৪, বিকেল ৫টা। আসিফের বাস উত্তরা থেকে দক্ষিণে। প্রতিটা থামার জায়গায় একটা লাইন।") },
  "6.2": { part: "part6", beat: 9, optional: true, title: L("Leaving Chacha behind (optional)", "চাচাকে রেখে যাওয়া (ঐচ্ছিক)"), when: L("If the players have worked out the clues and do not stop the bus at Dhanmondi. Then Rahim's lines in 6.3 and 6.4 are dropped, and scene 7.4 plays on the river.", "যদি খেলোয়াড়েরা সূত্র ধরে ফেলে আর ধানমন্ডিতে বাস না থামায়। তখন ৬.৩ আর ৬.৪-এ রহিম চাচার লাইনগুলো বাদ যায়, আর নদীতে দৃশ্য ৭.৪ চলে।") },
  "6.3": { part: "part6", beat: 10, title: L("Ayesha Apa's bakery", "আয়েশা আপার বেকারি"), when: L("Day 4, night. Lalbagh.", "দিন ৪, রাত। লালবাগ।") },
  "6.4": { part: "part6", beat: 10, title: L("The tunnel", "সুড়ঙ্গ"), when: L("Under Lalbagh Fort. The answered are walking towards the river. Speak loudly or touch anyone and the Nishi wake.", "লালবাগ কেল্লার নিচে। সাড়া-দেওয়া মানুষেরা নদীর দিকে হাঁটছে। জোরে কথা বললে বা কাউকে ছুঁলে নিশিরা জাগে।") },
  "7.1": { part: "part7_8", beat: 11, title: L("The last night at Sadarghat", "সদরঘাটের শেষ রাত"), when: L("Out of the tunnel, until dawn. The Nishi come in waves.", "সুড়ঙ্গ থেকে বের হয়ে, ভোর পর্যন্ত। ঢেউয়ের মতো নিশি আসে।") },
  "7.2": { part: "part7_8", beat: 12, title: L("The river", "নদী"), when: L("After the launch leaves the ghat. Every Nishi in the city follows.", "লঞ্চ ঘাট ছাড়ার পর। শহরের সব নিশি পিছু নেয়।") },
  "7.3": { part: "part7_8", beat: 12, title: L("The betrayal", "বিশ্বাসঘাতকতা"), note: L("Rahim Chacha's last two lines must be recorded by a real voice actor. The music stops completely before the last line.", "রহিম চাচার দুটো শেষ লাইন আসল কণ্ঠশিল্পী দিয়ে রেকর্ড করতে হবে। শেষ লাইনের আগে সংগীত পুরো থেমে যায়।") },
  "7.4": { part: "part7_8", beat: 12, optional: true, title: L("The Chacha left behind (optional)", "রেখে আসা চাচা (ঐচ্ছিক)"), when: L("If Chacha was left at Lalbagh. The engine is not cut; the line comes over the radio, from the shore.", "যদি চাচাকে লালবাগে রেখে আসা হয়। ইঞ্জিন কাটা হয় না; লাইনটা আসে রেডিওতে, পাড় থেকে।") },
  "9.1": { part: "part9", beat: 12, title: L("The last fight", "শেষ লড়াই"), when: L("After Rahim Chacha is gone. The Nishi are climbing onto the deck.", "রহিম চাচা চলে যাওয়ার পর। নিশিরা ডেকে উঠছে।") },
  "9.2": { part: "part9", beat: 12, title: L("Ayesha Apa answers (if the deck is overrun)", "আয়েশা আপা সাড়া দেন (ডেক দখল হলে)"), when: L("If the deck is overrun, Ayesha Apa goes to the stern rail and answers. She came back from the dark once; this time she does not. If the deck is still overrun after that, Babul and then Sumon Mistri go, one by one.", "ডেক দখল হলে আয়েশা আপা পেছনের রেলিংয়ে গিয়ে সাড়া দেন। একবার তিনি অন্ধকার থেকে ফিরেছিলেন; এবার ফেরেন না। তারপরও ডেক দখল থাকলে বাবুল আর সুমন মিস্ত্রি একে একে যান।") },
  "9.3": { part: "part9", beat: 13, title: L("The Fajr azan", "ফজরের আজান"), when: L("First light. The real recording of the azan plays.", "প্রথম আলো। আজানের আসল রেকর্ডিং বাজবে।") },
  "9.4": { part: "part9", beat: 13, title: L("The endings", "পরিণতি"), when: L("Only the lines of the ending that comes are played.", "যে পরিণতি আসে, শুধু তার লাইনগুলো বাজে।") },
  "9.5": { part: "part9", beat: 14, title: L("After the credits", "ক্রেডিটের পরে"), when: L("9 PM, on the launch. The radio switches itself on.", "রাত ৯টা, লঞ্চের ওপর। রেডিও নিজে নিজে চালু হয়।") },
};

// ================================================================ prologue, scene 0.1: the message
export const PHONE = {
  from: L("Rahim Chacha", "রহিম চাচা"),
  time: L("Day 0, 4:44 PM", "দিন ০, বিকেল ৪:৪৪"),
  text: L("Come to the stall this evening, baba. All of you. I have something to tell you.",
    "আজ সন্ধ্যায় অবশ্যই দোকানে আসবা, বাবা। সবাই। কথা আছে।"),
  when: SCENES["0.1"].when,
  reply: L("On my way, Chacha", "আসছি, চাচা"), // (UI button, not in the script)
};

// ================================================================ prologue, scene 0.2: Asif's car (Khilkhet to the airport)
// cue: leaveKhilkhet (Asif and Shihab, as the car moves off) | airport (Saadad gets in)
export const CAR = {
  when: SCENES["0.2"].when,
  lines: [
    S("shihab", "Chacha sent a message? He can barely answer a phone.", "চাচা মেসেজ দিছে? চাচা তো ফোনই ঠিকমতো ধরতে পারে না।", { cue: "leaveKhilkhet", clue: 1 }),
    S("asif", "That's what I'm wondering. Come on, airport first. Saadad's flight has landed.", "তাই তো ভাবতেছি। চল, আগে এয়ারপোর্ট। সাদাদের ফ্লাইট ল্যান্ড করছে।", { cue: "leaveKhilkhet" }),
    S("saadad", "Dhaka's traffic, Dhaka's heat… feels like I'm home.", "ঢাকার জ্যাম, ঢাকার গরম… দেশে ফিরলাম মনে হচ্ছে।", { cue: "airport", dir: D("getting into the car", "গাড়িতে উঠে") }),
    S("asif", "Bags in the back. Twenty-five minutes on the expressway.", "ব্যাগ পেছনে দে। এক্সপ্রেসওয়ে ধরলে পঁচিশ মিনিট।", { cue: "airport" }),
    S("saadad", "I brought Chacha a radio. It runs on batteries, so it works even when the power goes.", "চাচার জন্য একটা রেডিও আনছি। ব্যাটারিতে চলে, কারেন্ট গেলেও বাজবে।", { cue: "airport" }),
  ],
};

// ================================================================ prologue, scene 0.3: the group call (everyone hears it, by phone)
export const GROUP_CALL = {
  when: SCENES["0.3"].when,
  lines: [
    S("mueen", "I'm on the metro, getting off at Karwan Bazar. Nobody bring singaras, we'll eat Chacha's.", "আমি মেট্রোতে, কারওয়ান বাজারে নামতেছি। কেউ সিঙ্গারা আনিস না, চাচারটাই খাবো।", { via: "phone", cue: "expressway" }),
    S("nowshad", "Stuck at Hatirjheel. Sumon bhai fixed the kettle so well, Chacha will cry.", "হাতিরঝিলে আটকা। সুমন ভাই কেটলিটা এমন সারছে, চাচা কাঁদবে।", { via: "phone", cue: "expressway" }),
    S("asif", "Everyone at the stall before seven. Whoever's late pays.", "সাতটার আগে সবাই দোকানে। দেরি করলে বিল তোর।", { via: "phone", cue: "expressway" }),
  ],
};

// ================================================================ prologue: the journeys (one card per start; HUD text, not in the script)
// intro: shown a moment after the phone card; lines: the script lines this start takes part in.
export const JOURNEYS = {
  airport: {
    place: L("Hazrat Shahjalal Airport, arrival gate", "হযরত শাহজালাল আন্তর্জাতিক বিমানবন্দর, অ্যারাইভাল গেট"),
    intro: L("Saadad's flight has landed. In his bag, a battery radio for Rahim Chacha. Asif is coming to pick him up.", "সাদাদের ফ্লাইট ল্যান্ড করেছে। ব্যাগে রহিম চাচার জন্য একটা ব্যাটারির রেডিও। আসিফ তাকে নিতে আসছে।"),
    goal: L("Wait at the arrival gate for Asif's car", "অ্যারাইভাল গেটে আসিফের গাড়ির জন্য অপেক্ষা করুন"),
    lines: CAR.lines.filter(l => l.cue === "airport"),
  },
  khilkhet: {
    place: L("Khilkhet", "খিলক্ষেত"),
    intro: L("Asif's car, Shihab beside him. First the airport, for Saadad. Then the expressway south.", "আসিফের গাড়ি, পাশে শিহাব। আগে বিমানবন্দর, সাদাদকে তুলতে। তারপর এক্সপ্রেসওয়ে ধরে দক্ষিণে।"),
    goal: L("Pick up Saadad at the airport, then drive to Dhanmondi Lake", "বিমানবন্দর থেকে সাদাদকে তুলে ধানমন্ডি লেকে যান"),
    lines: CAR.lines,
  },
  mirpur: {
    place: L("Mirpur, the stadium practice nets", "মিরপুর, স্টেডিয়ামের প্র্যাকটিস নেট"),
    intro: L("Practice is over. Mueen takes the metro from Mirpur 10 to Karwan Bazar, then on to the lake.", "প্র্যাকটিস শেষ। মুঈন মিরপুর ১০ থেকে মেট্রোতে কারওয়ান বাজার, তারপর লেকে।"),
    goal: L("Take Line 6 from Mirpur 10 to Kawran Bazar, then a rickshaw to the lake", "মিরপুর ১০ থেকে লাইন ৬ ধরে কারওয়ান বাজার, তারপর রিকশায় লেকে যান"),
    lines: [],
  },
  rampura: {
    place: L("Rampura", "রামপুরা"),
    intro: L("Rahim Chacha's kettle is on Nowshad's back seat, mended by Sumon bhai. The road runs past Hatirjheel.", "নওশাদের গাড়ির পেছনের সিটে রহিম চাচার কেটলি, সুমন ভাইয়ের সারানো। পথ হাতিরঝিল হয়ে।"),
    goal: L("Drive via Hatirjheel to Dhanmondi Lake", "হাতিরঝিল হয়ে ধানমন্ডি লেকে যান"),
    lines: [],
  },
};
for (const J of Object.values(JOURNEYS)) J.text = J.intro; // (older name for the card text)

// the car and the call in one list (cue says when): kept for the code that reads JOURNEY_BARKS
export const JOURNEY_BARKS = [...CAR.lines, ...GROUP_CALL.lines];

// ================================================================ prologue, scene 0.4: the adda
export const ADDA = [
  S("rahim", "You all came! Sit, sit. All five of you together, after so long.", "আইছো সবাই! বসো বসো। কতদিন পর পাঁচজন একসাথে।"),
  S("nowshad", "Chacha, your kettle. Sumon bhai made it like new.", "চাচা, আপনার কেটলি। সুমন ভাই নতুন বানাই দিছে।", { fx: ["kettleGive"] }),
  S("rahim", "This is my kettle? It looks brand new!", "এইটা আমার কেটলি? নতুন হইয়া গেছে দেখি!"),
  S("shihab", "Give me your hand, Chacha. You've cut it again.", "হাতটা দেন, চাচা। আবার কাটছেন।", { fx: ["kettleSet"] }),
  S("rahim", "Making tea, a hand gets cut sometimes, baba.", "চা বানাইতে গেলে হাত একটু কাটেই, বাবা।"),
  S("saadad", "And this is for you. A battery radio.", "আর এইটা আপনার জন্য। ব্যাটারির রেডিও।", { fx: ["radioGive"] }),
  S("rahim", "…Good. This will be needed.", "…ভালো করছো। এইটা লাগবো।", { dir: D("holds the radio, silent for a long moment", "রেডিওটা হাতে নিয়ে অনেকক্ষণ চুপ"), pause: 2 }),
  S("mueen", "Chacha, what did you want to tell us?", "চাচা, কী কথা আছে বলছিলেন?", { fx: ["radioSet"] }),
  S("rahim", "Drink your tea first. I'll tell you.", "চা খাও আগে। কইতাছি।", { dir: D("looking at the southern sky", "দক্ষিণের আকাশের দিকে তাকিয়ে") }),
];

// ================================================================ part 1: the white light
// cue: the moment; at: suggested seconds from the start of the scene (the azan starts at 0). Script order.
export const FLASH = [
  STAGE("6:15 PM. The maghrib azan has begun.", "সন্ধ্যা ৬:১৫। মাগরিবের আজান শুরু হয়েছে।", { cue: "azan", at: 0.5 }),
  STAGE("The southern sky turns white.", "দক্ষিণের আকাশ সাদা হয়ে যায়।", { cue: "white", at: 7.6, fx: ["whiteLight"] }),
  STAGE("Every light dies.", "সব আলো নিভে যায়।", { cue: "dark", at: 8.6, fx: ["lightsOut"] }),
  STAGE("The azan stops mid-word.", "আজান মাঝপথে থেমে যায়।", { cue: "azanCut", at: 9.4, fx: ["azanCut"] }),
  S("asif", "What was that? The car won't start!", "এইটা কী হইল? চাবি ঘুরাইলেও গাড়ি স্টার্ট নেয় না!", { cue: "car", at: 11 }),
  S("saadad", "Phone's dead. The whole city's dark.", "ফোন ডেড। পুরা শহর অন্ধকার।", { cue: "phone", at: 14 }),
  S("nowshad", "No horns… not a single horn. I've never heard Dhaka this quiet.", "হর্ন নাই… একটা হর্নও নাই। ঢাকায় এমন চুপ কোনোদিন শুনি নাই।", { cue: "silence", at: 17 }),
  S("nishi", "Shihab… Shihab… come home, son…", "শিহাব… শিহাব… বাবা, বাসায় আয়…", { cue: "calls", at: 21, from: "dark", voice: "mother", calls: "shihab", dir: D("in Shihab's mother's voice", "শিহাবের মায়ের গলায়") }),
  S("shihab", "Ammu? How is Ammu here…", "আম্মু? আম্মু এখানে কেমনে…", { cue: "ammu", at: 24 }),
  S("rahim", "No! Don't turn around! Come to the fire, all of you!", "না! পিছন ফিরবা না! আগুনের কাছে আসো, সবাই!", { cue: "rahim", at: 26 }),
  S("mueen", "Chacha, where are those people going? The singara man… those students…", "চাচা, মানুষগুলা কই যাইতেছে? সিঙ্গারাওয়ালা… ওই ছাত্ররা…", { cue: "crowd", at: 30, fx: ["crowdWalksAway"] }),
  S("rahim", "Those who answered won't come back. Whoever calls, don't answer. Not even your mother's voice.", "যারা সাড়া দিছে, তারা আর ফিরব না। যে ডাকুক, জবাব দিবা না। মায়ের গলা শুনলেও না।", { cue: "answered", at: 34 }),
  S("nishi", "Asif… Saadad… Nowshad… Mueen…", "আসিফ… সাদাদ… নওশাদ… মুঈন…", { cue: "mother", at: 40, from: "dark", voice: "mother", dir: D("in each one's own mother's voice", "প্রত্যেকের মায়ের গলায়") }),
  S("nowshad", "Chacha, no one is calling you?", "চাচা, আপনারে কেউ ডাকে না?", { cue: "noCall", at: 45, clue: 2 }),
  S("rahim", "Silent. He adds wood to the fire.", "চুপ। আগুনে কাঠ দেন।", { stage: true, cue: "wood", at: 48 }),
  STAGE("Fade to black.", "কালো পর্দা।", { cue: "fade", at: 52, fx: ["fadeOut"] }),
];
// each player's own name, in their mother's voice (the script's call to Shihab, as a template)
export const FLASH_CALL = [
  L("{name}… {name}… come home, son…", "{name}… {name}… বাবা, বাসায় আয়…"),
];

// ================================================================ part 2, scene 2.1: morning
export const WAKE = STAGE("Day 1, 8 AM. Everyone wakes up beside the fire.", "দিন ১, সকাল ৮টা। সবাই আগুনের পাশে জেগে ওঠে।");
export const DAY1_RULE = [
  S("rahim", "Get up, boys. It's morning.", "উঠো, বাবারা। সকাল হইছে।"),
  S("saadad", "No one… twenty million people, and no one.", "কেউ নাই… দুই কোটি মানুষ, কেউ নাই।"),
  S("shihab", "The people from last night… they're really gone?", "কাল রাতের মানুষগুলা… সত্যিই চলে গেছে?"),
  S("rahim", "Remember the rule. Stay near light and fire. At night, answer no voice. They are the Nishi. Whoever answers, they take.", "নিয়মটা মনে রাখো। আলো আর আগুনের কাছে থাকবা। রাতে কোনো গলার জবাব দিবা না। ওরা নিশি। যে সাড়া দেয়, তারে নিয়া যায়।"),
  // scene 2.2 opens with the job for everyone (feed_rahim)
  S("rahim", "Nobody ate last night. Find two lots of food, all of you.", "কাল রাতে কারো পেটে কিছু পড়ে নাই। দুইটা খাবার জোগাড় করো, সবাই মিলে।", { task: "feed_rahim" }),
];

// ================================================================ part 2, scene 2.2: the joint task
// who: the CAST id who does it, or 'any'. ask: the script lines when that part starts (to that player).
// done: a HUD confirmation (the script has no line for it); speaker 'narrator' = show it as narration.
export const JOINT_TASK = {
  title: L("Tea, fire and the radio", "চা, আগুন আর রেডিও"),
  intro: L("Six jobs before noon. Each of you has one.", "দুপুরের আগে ছয়টা কাজ। প্রত্যেকের ভাগে একটা।"),
  when: SCENES["2.2"].when,
  parts: [
    { id: "feed_rahim", who: "any", speaker: "narrator",
      title: L("Feed Rahim", "রহিম চাচাকে খাওয়ানো"),
      ask: [DAY1_RULE.at(-1)],
      objective: L("Bring 2 food to Rahim Chacha (orange crates)", "রহিম চাচাকে ২টি খাবার এনে দিন (কমলা বাক্স)"),
      done: L("Rahim Chacha has eaten.", "রহিম চাচা খেয়েছেন।") },
    { id: "first_fire", who: "nowshad", speaker: "narrator",
      title: L("The first fire", "প্রথম আগুন"),
      ask: [S("rahim", "Nowshad, gather scrap and build a fire barrel. If this fire dies, we're done.", "নওশাদ, স্ক্র্যাপ জোগাড় কইরা একটা আগুনের ড্রাম বানাও। এই আগুন নিভলে আমরা শেষ।", { to: "nowshad" })],
      objective: L("Nowshad: build a fire barrel from the pooled scrap (the others press Y to give scrap)", "নওশাদ: সবার জোগাড় করা স্ক্র্যাপ দিয়ে আগুনের ড্রাম বানান (অন্যরা Y চেপে স্ক্র্যাপ দিন)"),
      done: L("The fire barrel is burning.", "আগুনের ড্রাম জ্বলছে।") },
    { id: "ring_of_fire", who: "mueen", speaker: "narrator",
      title: L("Ring of fire", "আগুনের বৃত্ত"),
      ask: [S("rahim", "Mueen, set your bat alight and light two more barrels by the lake.", "মুঈন, ব্যাটে আগুন লাগাইয়া লেকের পাড়ে আরও দুইটা ড্রাম জ্বালাও।", { to: "mueen" })],
      objective: L("Mueen: light your bat at the fire and carry the flame to 2 more barrels by the lake", "মুঈন: আগুনে ব্যাট জ্বালিয়ে লেকের পাড়ে আরও ২টি ড্রামে আগুন দিন"),
      done: L("Three fires burn by the lake.", "লেকের পাড়ে তিনটা আগুন জ্বলছে।") },
    { id: "rahims_hand", who: "shihab", speaker: "narrator",
      title: L("Rahim's hand", "চাচার হাত"),
      ask: [S("shihab", "Chacha, open your hand. It bled again in the night.", "চাচা, হাতটা খোলেন। রাতে আবার রক্ত পড়ছে।", { to: "rahim" })],
      objective: L("Shihab: clean and dress Rahim Chacha's cut (1 medkit)", "শিহাব: রহিম চাচার হাতের কাটা পরিষ্কার করে বেঁধে দিন (১টি মেডকিট)"),
      done: L("Rahim Chacha's hand is dressed.", "চাচার হাত বাঁধা হয়েছে।") },
    { id: "rahims_radio", who: "saadad", speaker: "narrator",
      title: L("Rahim's radio", "চাচার রেডিও"),
      ask: [S("rahim", "Saadad, get your radio working. It needs batteries; try the electronics shops.", "সাদাদ, তোমার রেডিওটা চালু করো। ব্যাটারি লাগবো, ইলেকট্রনিক্সের দোকানে পাবা।", { to: "saadad" })],
      objective: L("Saadad: find 2 batteries in electronics shops and switch on the new radio", "সাদাদ: ইলেকট্রনিক্সের দোকান থেকে ২টি ব্যাটারি এনে নতুন রেডিওটা চালু করুন"),
      done: L("The radio is on.", "রেডিও চালু হয়েছে।") },
    { id: "ride_for_later", who: "asif", speaker: "narrator",
      title: L("A ride for later", "পরের জন্য একটা বাহন"),
      ask: [
        S("rahim", "Asif, bring a rickshaw here. My legs aren't what they were.", "আসিফ, একটা রিকশা আইনা রাখো। আমার পা আর আগের মতো চলে না।", { to: "asif" }),
        S("asif", "Why a rickshaw, Chacha? Ask for a bus and I'll bring you a bus.", "রিকশা কেন, চাচা? বাস চাইলে বাসও আইনা দিমু।", { to: "rahim" }),
      ],
      objective: L("Asif: find a working rickshaw and park it at the stall", "আসিফ: চলার মতো একটা রিকশা খুঁজে দোকানের পাশে রেখে দিন"),
      done: L("A rickshaw is parked at the stall.", "দোকানের পাশে একটা রিকশা রাখা হয়েছে।") },
  ],
  done: L("Tea, fire and the radio: all done. The radio is talking.", "চা, আগুন আর রেডিও: সব কাজ শেষ। রেডিওতে কথা আসছে।"),
};

// ================================================================ part 2, scene 2.3: the radio fragments
// fragments[role] is a line heard only by that player (only: role); district: HUD label.
export const RADIO_FRAGMENTS = {
  intro: STAGE("The radio comes on. Each of you hears only your own line.", "রেডিও চালু হয়। প্রত্যেকে শুধু নিজের লাইনটা শোনে।"),
  when: SCENES["2.3"].when,
  fragments: {
    saadad: S("radio", "…Gulshan… is anyone hearing this? I'm Imran…", "…গুলশান… কেউ শুনছেন? আমি ইমরান…", { only: "saadad", district: L("Uttara and Gulshan", "উত্তরা আর গুলশান") }),
    shihab: S("radio", "…wounded at Shahbag… no medicine…", "…শাহবাগে আহত… ওষুধ নেই…", { only: "shihab", district: L("Shahbag and Mohammadpur", "শাহবাগ আর মোহাম্মদপুর") }),
    asif: S("radio", "…Karwan Bazar… my rickshaw…", "…কারওয়ান বাজার… আমার রিকশা…", { only: "asif", district: L("Kawran Bazar to Old Dhaka", "কারওয়ান বাজার থেকে পুরান ঢাকা") }),
    nowshad: S("radio", "…Tejgaon… need parts…", "…তেজগাঁও… যন্ত্রাংশ লাগবে…", { only: "nowshad", district: L("Tejgaon and Badda", "তেজগাঁও আর বাড্ডা") }),
    mueen: S("radio", "…Mirpur… the stadium lights…", "…মিরপুর… স্টেডিয়ামের আলো…", { only: "mueen", district: L("Mirpur", "মিরপুর") }),
  },
  after: [
    S("asif", "We all heard different things? How is that possible?", "আমরা সবাই আলাদা আলাদা জিনিস শুনলাম? এইটা কেমনে হয়?", { clue: 3 }),
    S("rahim", "First we find the Mufti. Of Baitul Mukarram. Without the azan, no one in this city survives. I think he's stuck on a train.", "আগে মুফতি সাহেবরে খুঁজতে হইব। বায়তুল মোকাররমের। আজান না থাকলে এই শহরে কেউ বাঁচব না। মনে হয় ট্রেনে আটকা পড়ছেন।", { clue: 4 }),
    S("asif", "Everyone in the car. It fits five.", "সবাই গাড়িতে ওঠ। পাঁচজন ধরে যাবে।"),
  ],
};

// ================================================================ part 3, scene 3.1: the empty mosque
// note: the Mufti's note, shown to every player as a card. lines: played when the note is found (at the mihrab).
// located: after Saadad has listened from two Line 6 stations.
export const MOSQUE = {
  when: SCENES["3.1"].when,
  note: {
    title: L("A note", "চিরকুট"),
    text: L("Going to help the people stuck on the metro. Abdul Hakim.", "মেট্রোতে আটকে পড়া মানুষদের সাহায্যে যাচ্ছি। আব্দুল হাকিম।"),
    from: L("Abdul Hakim", "আব্দুল হাকিম"),
  },
  enter: S("mueen", "A mosque this big, and not one person.", "এত বড় মসজিদ, একটা মানুষও নাই।"),
  read: S("shihab", "“Going to help the people stuck on the metro. Abdul Hakim.”", "“মেট্রোতে আটকে পড়া মানুষদের সাহায্যে যাচ্ছি। আব্দুল হাকিম।”", { dir: D("reads the note", "চিরকুট পড়ে") }),
  radio: S("saadad", "Wait… someone's reciting on the radio. A train door chime behind it.", "দাঁড়া… রেডিওতে কেউ তিলাওয়াত করতেছে। পেছনে ট্রেনের দরজার শব্দ।"),
  located: [
    S("saadad", "Between Secretariat and Motijheel. Up on the viaduct.", "সচিবালয় আর মতিঝিলের মাঝখানে। ভায়াডাক্টের ওপর।", { dir: D("after listening from two stations", "দুই স্টেশন থেকে শোনার পর") }),
    S("nowshad", "How did Chacha know about the train?", "চাচা কেমনে জানল ট্রেনের কথা?", { clue: 4 }),
    S("asif", "Think about it later. Let's go.", "পরে ভাবিস। চল।"),
  ],
};
MOSQUE.lines = [MOSQUE.enter, MOSQUE.read, MOSQUE.radio];

// ================================================================ part 3, scene 3.2: the stalled train (script order; cue = the rescue step)
export const TRAIN = {
  when: SCENES["3.2"].when,
  lines: [
    S("mueen", "They're gathering below. They'll climb once it's dark.", "নিচে ওরা জমতেছে। অন্ধকার হইলেই উঠবে।", { cue: "dusk" }),
    S("nowshad", "The doors are jammed. Give me scrap, I'll pry them open.", "দরজা জ্যাম। স্ক্র্যাপ দে, চাড় দিয়া খুলতেছি।", { cue: "doors" }),
    S("mufti", "Alhamdulillah… who are you, my sons?", "আলহামদুলিল্লাহ… তোমরা কারা, বাবারা?", { cue: "found" }),
    S("shihab", "Drink, Huzur. Slowly.", "পানি খান, হুজুর। আস্তে আস্তে।", { cue: "treat" }),
    S("mufti", "A day and a night I've sat here. The others on the train… they all answered and walked away.", "একদিন একরাত এখানে বসে আছি। ট্রেনের বাকিরা… সবাই সাড়া দিয়ে চলে গেছে।", { cue: "treat" }),
    S("saadad", "Petni! Coming from the left!", "পেত্নী! বাম দিক থেকে আসতেছে!", { cue: "petni" }),
    S("mueen", "Everyone stay behind me!", "আমার পেছনে থাক সবাই!", { cue: "walkway" }),
    S("asif", "Everyone inside. I'm going to the cab. Open the panel and I can drive it by hand.", "সবাই ভেতরে ঢোক। আমি ক্যাবে যাইতেছি। প্যানেল খুললে হাতে চালাইতে পারব।", { cue: "cab" }),
    S("asif", "Hold on, everyone! Taking her to Motijheel!", "ধর সবাই! মতিঝিল পর্যন্ত টানতেছি!", { cue: "depart" }),
  ],
};
const TR = cue => TRAIN.lines.filter(l => l.cue === cue);

// ================================================================ part 3, scene 3.3: the first azan
export const FIRST_AZAN = {
  when: SCENES["3.3"].when,
  ask: S("mufti", "Fuel the generator and bring water for wudu. I must give the azan. Not one more night without it.", "জেনারেটরে তেল দাও, আর অজুর পানি আনো। আজান দিতে হবে। এক রাতও আর আজান ছাড়া যাবে না।"),
  azan: STAGE("8 PM. The Isha azan, the first since the white light.", "রাত ৮টা। এশার আজান। সাদা আলোর পর প্রথম আজান।", { audio: "azan:isha", recorded: true }),
  after: [
    S("mueen", "They're backing off… look, they're backing off!", "ওরা পিছাইতেছে… দেখ, পিছাইতেছে!"),
    S("mufti", "The light came at maghrib, and that was no accident. They wanted to stop the azan. They stopped my train too.", "আলোটা মাগরিবের সময় এসেছিল, এটা কাকতালীয় না। ওরা আজান থামাতে চেয়েছিল। আমার ট্রেনও ওরাই থামিয়েছিল।"),
  ],
  revival: [
    S("mufti", "Whoever falls will return here at the azan, inshallah. But no azan can bring back one who answers.", "কেউ পড়ে গেলে আজানের সময় এখানে ফিরে আসবে, ইনশাআল্লাহ। কিন্তু যে সাড়া দেয়, তাকে কোনো আজান ফেরাতে পারে না।"),
    S("shihab", "Let's stay here tonight. From tomorrow… we split up.", "আজ রাতটা এখানেই থাকি। কাল থেকে… আলাদা।"),
  ],
};

// ================================================================ part 3: the Mufti (what the director reads)
// The 9.3 dawn azan on the launch is MUFTI.fajr (= FAJR.lines).
export const DUSK = STAGE("Dusk is falling. The Nishi gather below the viaduct.", "সন্ধ্যা নামছে। ভায়াডাক্টের নিচে নিশিরা জড়ো হচ্ছে।");
export const MUFTI = {
  name: L("Mufti Abdul Hakim", "মুফতি আব্দুল হাকিম"),
  role: L("imam, Baitul Mukarram", "ইমাম, বায়তুল মোকাররম"),
  drive: [RADIO_FRAGMENTS.after.at(-1)],
  search: MOSQUE.lines,          // at the mihrab
  located: MOSQUE.located,       // after the two stations
  // the rescue at dusk. who: the CAST id for that step; bark: that step's script line.
  rescue: [
    { id: "doors", who: "nowshad",
      objective: L("Nowshad: force the jammed doors (scrap)", "নওশাদ: স্ক্র্যাপ দিয়ে আটকে যাওয়া দরজা খুলুন"),
      bark: TR("doors")[0] },
    { id: "treat", who: "shihab",
      objective: L("Shihab: give the Mufti water and treat him (1 water, 1 medkit)", "শিহাব: মুফতি সাহেবকে পানি দিন, চিকিৎসা করুন (১ পানি, ১ মেডকিট)"),
      bark: TR("treat")[0] },
    { id: "walkway", who: "mueen",
      objective: L("Mueen: hold the track walkway", "মুঈন: ট্র্যাকের ওয়াকওয়ে আগলে রাখুন"),
      bark: TR("walkway")[0] },
    { id: "petni", who: "saadad",
      objective: L("Saadad: listen for the Petni's wail and call out which side they come from", "সাদাদ: পেত্নীর কান্না শুনে বলে দিন নিশিরা কোন দিক থেকে আসছে"),
      bark: TR("petni")[0] },
    { id: "drive", who: "asif",
      objective: L("Asif: get into the front cab and drive the train to Motijheel", "আসিফ: সামনের ক্যাবে ঢুকে ট্রেনটা মতিঝিল স্টেশনে নিয়ে যান"),
      bark: TR("cab")[0] },
  ],
  // Saadad's call, by the side the Petni is on (the script's "left" line; the other sides follow its pattern)
  petniSides: {
    left: TR("petni")[0],
    right: S("saadad", "Petni! Coming from the right!", "পেত্নী! ডান দিক থেকে আসতেছে!"),
    front: S("saadad", "Petni! Coming from the front!", "পেত্নী! সামনে থেকে আসতেছে!"),
    back: S("saadad", "Petni! Coming from behind!", "পেত্নী! পেছন থেকে আসতেছে!"),
  },
  dusk: TR("dusk")[0],
  arrive: TR("depart")[0],
  firstWords: [...TR("found"), ...TR("treat")], // after Shihab treats him
  generator: {
    ask: FIRST_AZAN.ask,
    done: L("The generator runs. The lights in the hall come on.", "জেনারেটর চলছে। হলের বাতি জ্বলে উঠেছে।"), // (HUD)
  },
  wudu: {
    ask: FIRST_AZAN.ask,
    done: L("The water for wudu is ready.", "অজুর পানি তৈরি।"), // (HUD)
  },
  isha: {
    before: [],
    during: FIRST_AZAN.azan,
    after: FIRST_AZAN.after,
  },
  revival: FIRST_AZAN.revival,
  hud: {
    deathFinal: L("Until the Mufti is rescued, death is final.", "মুফতি সাহেবকে উদ্ধার না করা পর্যন্ত মৃত্যু মানে চিরতরে মৃত্যু।"),
    revivalOn: L("Revival is on: if you die, you return to Baitul Mukarram at the next azan (50 health, bat only).", "এখন থেকে মারা গেলে পরের আজানে বায়তুল মোকাররমে ফিরবেন (৫০ স্বাস্থ্য, শুধু ব্যাট)।"),
    respawn: L("You wake in the prayer hall as the azan ends. Half your strength, and only the bat.", "আজান শেষ হতেই নামাজের ঘরে জেগে ওঠেন। অর্ধেক শক্তি, হাতে শুধু ব্যাট।"),
    waitAzan: L("You are dead. You will return at the next azan ({time}).", "আপনি মারা গেছেন। পরের আজানে ({time}) ফিরবেন।"),
    spectate: L("You are gone. Watch over your friends.", "আপনি আর নেই। বন্ধুদের দেখে রাখুন।"),
    finalNight: L("The last night: no one comes back now.", "শেষ রাত: এখন আর কেউ ফিরবে না।"),
  },
  objectives: {
    hall: L("Search the prayer hall", "নামাজের ঘর খুঁজে দেখুন"),
    listen: L("Saadad: listen from two Line 6 stations ({n}/2)", "সাদাদ: লাইন ৬-এর দুটি স্টেশন থেকে রেডিওতে শুনুন ({n}/২)"),
    train: L("Go to the stalled train between Bangladesh Secretariat and Motijheel", "বাংলাদেশ সচিবালয় আর মতিঝিলের মাঝে থেমে থাকা ট্রেনে যান"),
    escort: L("Bring the Mufti to Baitul Mukarram", "মুফতি সাহেবকে বায়তুল মোকাররমে নিয়ে যান"),
    generator: L("Fuel the mosque generator (1 fuel can)", "মসজিদের জেনারেটরে তেল দিন (১ ক্যান)"),
    wudu: L("Bring 2 water for wudu", "অজুর জন্য ২ বোতল পানি আনুন"),
    isha: L("Isha azan at 20:00. Stay in the hall.", "রাত ৮টায় এশার আজান। হলের ভেতরে থাকুন।"),
  },
  fajr: null, // set below (FAJR.lines)
};

// ================================================================ part 4, scene 4.1: the drop-off run (Asif, day 2 dawn)
// who: the passenger who gets out at this stop (none at the first and last).
export const DROPOFF = {
  when: SCENES["4.1"].when,
  stops: [
    { id: "mosque", who: null, pin: L("Baitul Mukarram", "বায়তুল মোকাররম"),
      lines: [S("asif", "Everyone in. Shahbag, Tejgaon, Mirpur, Uttara. Then me, Karwan Bazar.", "সবাই ওঠ। শাহবাগ, তেজগাঁও, মিরপুর, উত্তরা। লাস্টে আমি কারওয়ান বাজার।")] },
    { id: "shahbag", who: "shihab", pin: L("Shahbag", "শাহবাগ"),
      lines: [S("asif", "Shihab, out you get. Don't leave the fire at night.", "শিহাব, নাম। রাতে আগুন ছাড়বি না।", { dir: D("at Shahbag", "শাহবাগে") }),
        S("shihab", "You too.", "তুইও।")] },
    { id: "tejgaon", who: "nowshad", pin: L("Tejgaon", "তেজগাঁও"),
      lines: [S("nowshad", "Sumon bhai's garage. I'm at home here.", "সুমন ভাইয়ের গ্যারেজ। এইখানে আমি বাড়ির মতো।", { dir: D("at Tejgaon", "তেজগাঁওয়ে") })] },
    { id: "mirpur10", who: "mueen", pin: L("Mirpur 10", "মিরপুর ১০"),
      lines: [S("mueen", "I'll light up the stadium. The whole north will see it.", "স্টেডিয়ামের লাইট জ্বালাই দিমু। পুরা উত্তর দেখবে।", { dir: D("at Mirpur", "মিরপুরে") })] },
    { id: "uttara", who: "saadad", pin: L("Uttara North", "উত্তরা নর্থ"),
      lines: [S("saadad", "Once the relay's up, I'll hear you all. Till then… be careful.", "রিলে বসাইলেই তোদের গলা শুনব। ততক্ষণ… সাবধানে।", { dir: D("at Uttara", "উত্তরায়") })] },
    { id: "kawranbazar", who: "asif", pin: L("Kawran Bazar", "কারওয়ান বাজার"),
      lines: [S("asif", "Five down to one. Karwan Bazar, then.", "পাঁচজন থেকে একজন। চল, কারওয়ান বাজার।", { dir: D("alone, in the car", "একা, গাড়িতে") })] },
  ],
  unlocked: L("District open: {district} ({name})", "এলাকা খুলেছে: {district} ({name})"),
  leftEarly: L("{name} got out early. Now they have to reach {district} on their own.", "{name} আগেই নেমে গেছে। {district} পর্যন্ত এখন একাই যেতে হবে।"),
};

// ================================================================ part 4, scene 4.2: the mentors (each when that player reaches their district)
// to: the player the mentor talks to. lines[0] gives the first task, lines[1] the second.
export const MENTORS = {
  when: SCENES["4.2"].when,
  babul: { to: "asif", lines: [
    S("babul", "Bhai, my peacock rickshaw is gone! The teal one with the peacock painted on the back. Bring it back, please!", "ভাই, আমার ময়ূরপঙ্খীটা হারায় গেছে! নীল-সবুজটা, পিছে ময়ূর আঁকা। আইনা দেন, প্লিজ!", { to: "asif", task: "peacock" }),
    S("babul", "You can drive anything! Let me show you my secret lanes, all the way to Old Dhaka. Light three lanterns and the way opens.", "আপনে তো সব চালাইতে পারেন! আমার গোপন গলিগুলা দেখাই, পুরান ঢাকা পর্যন্ত। তিনটা লণ্ঠন জ্বালাইবেন, রাস্তা খুইলা যাইব।", { to: "asif", task: "lanes" }),
  ] },
  nusrat: { to: "shihab", lines: [
    S("nusrat", "Three wounded and no medicine. I need two medkits, before dark.", "তিনজন আহত, কোনো ওষুধ নেই। দুটো মেডকিট লাগবে, অন্ধকারের আগে।", { to: "shihab", task: "wounded" }),
    S("nusrat", "I saw two people by the embankment, walking south. They half-answered. Get them to a fire before dark and they'll live.", "বেড়িবাঁধের দিকে দুজনকে দেখেছি, দক্ষিণে হাঁটছে। ওরা অর্ধেক সাড়া দিয়েছিল। অন্ধকারের আগে আগুনে ফেরাতে পারলে বাঁচবে।", { to: "shihab", task: "halfanswered" }),
  ] },
  sumon: { to: "nowshad", lines: [
    S("sumon", "Six scrap. Hardware shops. I don't say things twice.", "ছয়টা স্ক্র্যাপ। হার্ডওয়্যারের দোকান। আমি এক কথা দুইবার কই না।", { to: "nowshad", task: "scrap" }),
    S("sumon", "The launch will need fuel. Try the pumps at Badda and Rampura. Three cans.", "লঞ্চ চালাইতে তেল লাগবো। বাড্ডা-রামপুরার পাম্পে খোঁজেন। তিন ক্যান।", { to: "nowshad", task: "fuel" }),
  ] },
  imran: { to: "saadad", lines: [
    S("imran", "Oh, a real person! I've been talking to static for days.", "ওহ, সত্যিকারের মানুষ! কয়েকদিন ধরে শুধু খসখসের সাথে কথা বলছি।", { to: "saadad" }),
    S("imran", "Bring three bottles of water, then we'll listen to the southern signal together. It comes at nine.", "তিন বোতল পানি আনো, তারপর দক্ষিণের সংকেতটা একসাথে শুনব। রাত ন'টায় আসে।", { to: "saadad", task: "signal" }),
  ] },
  // Mueen's mentor is Rahim, on the radio, once the stadium lights are on
  rahim: { to: "mueen", via: "radio", lines: [
    S("rahim", "Mueen, the stadium lights are on, I can see them from here. Well done, son.", "মুঈন, স্টেডিয়ামের আলো জ্বলছে, এইখান থেকে দেখা যায়। ভালো করছো, বাবা।", { to: "mueen", via: "radio", task: "stadium" }),
  ] },
};

// ================================================================ part 4, scene 4.3: the relay (team radio)
export const RELAY = {
  when: SCENES["4.3"].when,
  lines: [
    S("saadad", "Can you all hear me? The relay's on. We can talk across the whole city now.", "শুনতে পাস সবাই? রিলে চালু। এখন থেকে পুরা শহর জুড়ে কথা বলা যাবে।", { via: "teamRadio" }),
    S("asif", "Loud and clear. Good work.", "জোরে আর পরিষ্কার। ভালো কাজ।", { via: "teamRadio" }),
  ],
};

// ================================================================ part 4: district tasks
// who: the CAST id; speaker: who the mentor is. ask: the script's lines that give the task (MENTORS).
// done: the script line when there is one (relay, stadium), otherwise a HUD confirmation.
const M = task => Object.values(MENTORS).flatMap(m => (m.lines || []).filter(l => l.task === task));
export const DISTRICT_TASKS = [
  { id: "peacock", who: "asif", speaker: "babul", place: L("Kawran Bazar", "কারওয়ান বাজার"),
    title: L("The peacock rickshaw", "ময়ূরপঙ্খী রিকশা"), ask: M("peacock"),
    objective: L("Find Babul's peacock rickshaw and ride it back to him", "বাবুলের ময়ূরপঙ্খী রিকশা খুঁজে চালিয়ে তার কাছে ফিরিয়ে দিন"),
    done: L("Babul has his peacock rickshaw back.", "বাবুল তার ময়ূরপঙ্খী ফিরে পেয়েছেন।"),
    reward: L("Babul joins the pickup", "বাবুল পিকআপে যোগ দেবেন") },
  { id: "lanes", who: "asif", speaker: "babul", place: L("Old Dhaka", "পুরান ঢাকা"),
    title: L("Lanterns in the lanes", "গলিতে লণ্ঠন"), ask: M("lanes"),
    objective: L("Light 3 lanterns (fire barrels at the marked spots) on the way to Ayesha Apa's bakery ({n}/3)", "আয়েশা আপার বেকারির পথে ৩টি লণ্ঠন জ্বালান (চিহ্নিত জায়গায় আগুনের ড্রাম) ({n}/৩)"),
    done: L("Three lanterns lit. The way to Old Dhaka is open.", "তিনটা লণ্ঠন জ্বলছে। পুরান ঢাকার পথ খুলে গেছে।"),
    reward: L("A safe route through Old Dhaka on every map, and the meeting point at Lalbagh", "সবার ম্যাপে পুরান ঢাকার নিরাপদ পথ, আর লালবাগে মিলনস্থল") },
  { id: "relay", who: "saadad", speaker: "saadad", place: L("Uttara North station", "উত্তরা নর্থ স্টেশন"),
    title: L("The relay", "রিলে"), ask: [],
    objective: L("Carry the relay antenna up to the Uttara North platform", "রিলে অ্যান্টেনা কাঁধে নিয়ে উত্তরা নর্থ স্টেশনের প্ল্যাটফর্মে তুলুন"),
    done: RELAY.lines[0],
    reward: L("Team radio across the city", "পুরো শহর জুড়ে দলের রেডিও") },
  { id: "signal", who: "saadad", speaker: "imran", place: L("Gulshan 2", "গুলশান ২"),
    title: L("Gulshan calling", "গুলশান থেকে ডাক"), ask: MENTORS.imran.lines,
    objective: L("Bring 3 water to Imran, then stay for the 21:00 signal", "ইমরানকে ৩ বোতল পানি এনে দিন, তারপর রাত ৯টার সংকেতের জন্য থাকুন"),
    done: L("Imran has his water. The signal comes at nine.", "ইমরান পানি পেয়েছেন। সংকেত আসে রাত ন'টায়।"),
    reward: L("The launch time and the meeting point", "লঞ্চ ছাড়ার সময় আর মিলনস্থল") },
  { id: "wounded", who: "shihab", speaker: "nusrat", place: L("Shahbag", "শাহবাগ"),
    title: L("The wounded", "আহতরা"), ask: M("wounded"),
    objective: L("Bring 2 medkits to Nusrat", "নুসরাতকে ২টি মেডকিট এনে দিন"),
    done: L("Nusrat has her medkits. The three wounded will live.", "নুসরাত মেডকিট পেয়েছেন। তিনজন আহতই বাঁচবেন।"),
    reward: L("Nusrat joins the pickup", "নুসরাত পিকআপে যোগ দেবেন") },
  { id: "halfanswered", who: "shihab", speaker: "nusrat", place: L("Mohammadpur embankment", "মোহাম্মদপুর বেড়িবাঁধ"),
    title: L("The half-answered", "অর্ধেক সাড়া দেওয়া"), ask: M("halfanswered"),
    objective: L("Walk the two dazed people back to a fire before dark ({n}/2)", "দুজন দিশেহারা মানুষকে অন্ধকারের আগে আগুনের কাছে ফিরিয়ে আনুন ({n}/২)"),
    done: L("Both of them are by a fire. They will live.", "দুজনই আগুনের পাশে। ওরা বাঁচবে।"),
    reward: L("2 more survivors", "আরও ২ জন বেঁচে থাকা মানুষ") },
  { id: "stadium", who: "mueen", speaker: "rahim", place: L("Mirpur stadium", "মিরপুর স্টেডিয়াম"),
    title: L("Floodlights", "ফ্লাডলাইট"), ask: [],
    objective: L("Fuel the floodlight generator at the Mirpur stadium", "মিরপুর স্টেডিয়ামের ফ্লাডলাইট জেনারেটরে তেল দিন"),
    done: MENTORS.rahim.lines[0],
    reward: L("A big safe zone, and a beacon on every map", "বড় নিরাপদ এলাকা, আর সবার ম্যাপে আলোর বাতিঘর") },
  { id: "petni", who: "mueen", speaker: "mueen", place: L("Mirpur", "মিরপুর"),
    title: L("Silence the wail", "কান্না থামাও"), ask: [],
    objective: L("Break 2 Petni in Mirpur before midnight ({n}/2)", "মাঝরাতের আগে মিরপুরে ২টি পেত্নী শেষ করুন ({n}/২)"),
    done: L("Two Petni fewer in Mirpur.", "মিরপুরে দুটো পেত্নী কম।"),
    reward: L("Fewer Nishi in the north", "উত্তরে নিশি কমবে") },
  { id: "scrap", who: "nowshad", speaker: "sumon", place: L("Tejgaon", "তেজগাঁও"),
    title: L("Parts for Sumon", "সুমনের জন্য পার্টস"), ask: M("scrap"),
    objective: L("Bring 6 scrap to Sumon Mistri", "সুমন মিস্ত্রিকে ৬টি স্ক্র্যাপ এনে দিন"),
    done: L("Sumon Mistri has his six scrap.", "সুমন মিস্ত্রি ছয়টা স্ক্র্যাপ পেয়েছেন।"),
    reward: L("Sumon joins the pickup", "সুমন মিস্ত্রি পিকআপে যোগ দেবেন") },
  { id: "fuel", who: "nowshad", speaker: "sumon", place: L("Badda and Rampura", "বাড্ডা আর রামপুরা"),
    title: L("Fuel for the launch", "লঞ্চের তেল"), ask: M("fuel"),
    objective: L("Fill 3 fuel cans at the Badda and Rampura pumps and bring them on the bus ({n}/3)", "বাড্ডা আর রামপুরার পাম্প থেকে ৩ ক্যান তেল ভরে বাসে তুলুন ({n}/৩)"),
    done: L("Three cans of fuel. The launch can leave at five.", "তিন ক্যান তেল। লঞ্চ ভোর পাঁচটায় ছাড়তে পারবে।"),
    reward: L("The launch leaves at 05:00 instead of 07:00", "লঞ্চ সকাল ৭টার বদলে ভোর ৫টায় ছাড়বে") },
];
export const TASK_GATES = L("The pickup run needs the signal (Saadad) and the lanterns (Asif).", "পিকআপের জন্য লাগবে সংকেত (সাদাদ) আর লণ্ঠন (আসিফ)।");

// ================================================================ part 4, scene 4.4: the first night alone
// The Nishi imitate a friend (who: 'nishi', voice: the friend, calls: the one called, only: who hears it; crackle on
// the radio is the tell). The replies are on the team radio, everyone hears them.
export const FIRST_NIGHT_ALONE = {
  when: SCENES["4.4"].when,
  lines: [
    S("nishi", "Saadad… it's Asif. Come here, quick. The car's broken down.", "সাদাদ… আমি আসিফ। এদিকে আয়, তাড়াতাড়ি। গাড়ি নষ্ট।", { voice: "asif", calls: "saadad", only: "saadad", crackle: true, cue: "fakeAsif", dir: D("in Asif's voice", "আসিফের গলায়") }),
    S("saadad", "Asif, did you call me?", "আসিফ, তুই কি আমারে ডাকছিস?", { via: "teamRadio", cue: "ask" }),
    S("asif", "No. I'm at Karwan Bazar, by the fire. Don't go!", "না রে। আমি কারওয়ান বাজারে, আগুনের পাশে। যাস না!", { via: "teamRadio", cue: "deny" }),
    S("nishi", "Nowshad… my leg's broken… please come…", "নওশাদ… আমার পা ভাঙছে… প্লিজ আয়…", { voice: "shihab", calls: "nowshad", only: "nowshad", crackle: true, cue: "fakeShihab", dir: D("in Shihab's voice", "শিহাবের গলায়") }),
    S("saadad", "The radio's crackling. That's not Shihab.", "রেডিও খসখস করতেছে। ওইটা শিহাব না।", { via: "teamRadio", cue: "warn" }),
    S("mueen", "Outside the stadium… that face… the umbrella man from the tea stall.", "স্টেডিয়ামের বাইরে… ওই মুখটা… চায়ের দোকানের সেই ছাতাওয়ালা।", { via: "teamRadio", cue: "umbrella" }),
  ],
};
const FN = cue => FIRST_NIGHT_ALONE.lines.find(l => l.cue === cue);

// night calls in a friend's voice, as templates for any pair ({me}: the one called; {friend}: the voice used)
export const NIGHT_CALLS = {
  intro: SCENES["4.4"].when,
  calls: [
    L("{me}… it's {friend}. Come here, quick.", "{me}… আমি {friend}। এদিকে আয়, তাড়াতাড়ি।"),
    L("{me}… my leg's broken… please come…", "{me}… আমার পা ভাঙছে… প্লিজ আয়…"),
  ],
  // Saadad's radio: crackle on a Nishi's call, quiet on a real friend (HUD)
  crackle: L("Your radio crackles. That voice is a Nishi.", "রেডিও খসখস করে উঠল। গলাটা নিশির।"),
  quiet: L("The radio stays quiet. That may really be {friend}.", "রেডিও চুপ। হয়তো সত্যিই {friend}।"),
  hint: L("Only Saadad's radio can tell a friend from a Nishi. Ask him.", "বন্ধু না নিশি, তা বলতে পারে শুধু সাদাদের রেডিও। ওকে জিজ্ঞেস করুন।"),
  saadadWarn: S("saadad", "The radio's crackling. That's not {friend}.", "রেডিও খসখস করতেছে। ওইটা {friend} না।", { via: "teamRadio" }),
  chaya: FN("umbrella"),
  trainStop: L("The train stops between stations. The lights go out.", "ট্রেন দুই স্টেশনের মাঝখানে থেমে যায়। বাতি নিভে যায়।"),
};

// ================================================================ part 5, scene 5.1: Imran's broadcast (Saadad chooses)
export const IMRAN_BROADCAST = {
  when: SCENES["5.1"].when,
  intro: [
    S("imran", "I have to tell you something. My broadcast is drawing them here. Sound carries far in a silent city.", "একটা কথা বলি। আমার সম্প্রচারই ওদের টেনে আনছে। চুপ শহরে শব্দ বহুদূর যায়।"),
    S("imran", "Switch it off and the north is safer. But anyone still hiding won't find their way. You decide.", "বন্ধ করলে উত্তর নিরাপদ হবে। কিন্তু যারা লুকিয়ে আছে, তারা আর পথ পাবে না। তুমি ঠিক করো।"),
  ],
  on: S("saadad", "Leave it on. Someone out there is listening.", "চালু থাকুক। কেউ না কেউ শুনতেছে।", { dir: D("if he leaves it on", "চালু রাখলে") }),
  off: S("saadad", "Switch it off. We survive first.", "বন্ধ করেন। আগে আমরা বাঁচি।", { dir: D("if he switches it off", "বন্ধ করলে") }),
};

// ================================================================ part 5, scene 5.2: the nine o'clock signal
export const SIGNALS_NINE = {
  when: SCENES["5.2"].when,
  arrive: S("imran", "The signal's coming… wait, two? Two signals at once!", "সংকেত আসছে… দাঁড়াও, দুইটা? একই সময়ে দুইটা সংকেত!"),
  real: S("signal", "MV Bhorer Alo. Day five, dawn. Sadarghat. Meeting point: Lalbagh.", "এমভি ভোরের আলো। দিন পাঁচ, ভোর। সদরঘাট। মিলনস্থল লালবাগ।", { via: "morse", signal: 1, dir: D("Morse, translated", "মোর্স, অনুবাদ") }),
  fake: S("signal", "MV Bhorer Alo. Tonight. The ghat upriver. Come alone.", "এমভি ভোরের আলো। আজ রাত। উজানের ঘাট। একা আসুন।", { via: "morse", signal: 2, crackle: true, dir: D("Morse, translated", "মোর্স, অনুবাদ") }),
  realise: [
    S("saadad", "The second one crackles more… and it's coming from… Dhanmondi.", "দ্বিতীয়টায় খসখস বেশি… আর এইটা আসতেছে… ধানমন্ডি থেকে।", { clue: 5 }),
    S("imran", "Who's in Dhanmondi now?", "ধানমন্ডিতে এখন কে আছে?"),
    S("saadad", "…only Rahim Chacha.", "…শুধু রহিম চাচা।", { clue: 5, dir: D("silence", "চুপ"), pause: 1.5 }),
  ],
  plan: [
    S("saadad", "Listen, everyone. Lalbagh, on the evening of day four. Asif, you pick everyone up.", "শোন সবাই। দিন চারের সন্ধ্যায় লালবাগ। আসিফ, তুই সবাইরে তুলবি।", { via: "teamRadio" }),
    S("asif", "A car won't fit everyone, with all the mentors too. I'll need a bus.", "গাড়িতে সবাই ধরবে না, সাথে সবার গুরুরাও আছে। একটা বাস লাগবে।", { via: "teamRadio" }),
    S("nowshad", "A bus? You drive buses too?", "বাস? তুই বাসও চালাস?", { via: "teamRadio" }),
    S("asif", "If it has wheels, I drive it.", "চাকা থাকলে চালাই।", { via: "teamRadio" }),
  ],
};
SIGNALS_NINE.lines = [SIGNALS_NINE.arrive, SIGNALS_NINE.real, SIGNALS_NINE.fake, ...SIGNALS_NINE.realise, ...SIGNALS_NINE.plan];

// ================================================================ part 6, scenes 6.2 and 7.4: Rahim left behind (optional)
export const RAHIM_LAST_LINE = { who: "rahim", bn: "আমার পরিবারের কাছে যাওয়ার জন্য এত কিছু করলাম।", en: "I did all of this just to get back to my family.",
  dir: D("tired, voice breaking, eyes wet", "ক্লান্ত, ভাঙা গলায়, চোখে পানি"), recorded: true };
export const RAHIM_LEFT_RADIO = {
  bus: { when: SCENES["6.2"].when, lines: [
    S("rahim", "You didn't stop the bus, boys? I'm standing right here…", "বাস থামাইলা না, বাবারা? আমি দাঁড়ায়া আছি…", { via: "radio" }),
    S("asif", "Silent. He keeps driving.", "চুপ। গাড়ি চালিয়ে যায়।", { stage: true }),
  ] },
  river: { when: SCENES["7.4"].when, lines: [
    S("rahim", "You left me behind, boys?", "আমারে রাইখা গেলা, বাবারা?", { via: "radio", from: "shore", cue: "radio" }),
    { ...RAHIM_LAST_LINE, via: "radio", from: "shore", cue: "lastLine" },
  ] },
};

// ================================================================ part 5 and 6: choices (the director's choice cards; prompts and labels are HUD)
export const CHOICES = {
  imran: {
    intro: IMRAN_BROADCAST.intro,
    prompt: L("Imran's broadcast", "ইমরানের সম্প্রচার"),
    on: {
      label: L("Keep it on", "চালু রাখো"),
      desc: L("A family hiding since the first night may find the ghat. Gulshan and Uttara nights get harder.", "প্রথম রাত থেকে লুকিয়ে থাকা একটা পরিবার হয়তো ঘাটে পৌঁছাবে। গুলশান আর উত্তরার রাত আরও কঠিন হবে।"),
      outcome: IMRAN_BROADCAST.on,
    },
    off: {
      label: L("Switch it off", "বন্ধ করো"),
      desc: L("The north gets quieter. Those still hiding will not find the way.", "উত্তর শান্ত হবে। যারা এখনো লুকিয়ে আছে, তারা পথ খুঁজে পাবে না।"),
      outcome: IMRAN_BROADCAST.off,
    },
  },
  // 21:00, day 3: the launch crew's signal and a fake one from Dhanmondi
  signals: {
    intro: [SIGNALS_NINE.arrive],
    prompt: L("Two signals. Which one do you trust?", "দুটো সংকেত। কোনটা বিশ্বাস করবেন?"),
    real: {
      label: L("Signal 1", "সংকেত ১"),
      line: SIGNALS_NINE.real,
      at5: L(SIGNALS_NINE.real.en, SIGNALS_NINE.real.bn),
      at7: L(SIGNALS_NINE.real.en, SIGNALS_NINE.real.bn),
      direction: L("Direction: south, over Old Dhaka and the river", "দিক: দক্ষিণ, পুরান ঢাকা আর নদীর দিক থেকে"),
      outcome: SIGNALS_NINE.plan[0],
      pin: L("Meeting point: Lalbagh", "মিলনস্থল: লালবাগ"),
    },
    fake: {
      label: L("Signal 2", "সংকেত ২"),
      line: SIGNALS_NINE.fake,
      text: L(SIGNALS_NINE.fake.en, SIGNALS_NINE.fake.bn),
      direction: L("Direction: south-west, Dhanmondi", "দিক: দক্ষিণ-পশ্চিম, ধানমন্ডি"),
      realise: SIGNALS_NINE.realise,
      pin: L("Meeting point: the ghat upriver", "মিলনস্থল: উজানের ঘাট"),
    },
  },
  // day 4, at the Dhanmondi stop: only offered to players who read the clues
  leaveRahim: {
    title: L("Rahim Chacha", "রহিম চাচা"),
    prompt: L("Rahim Chacha is waiting at his stall. Stop the bus?", "রহিম চাচা দোকানে অপেক্ষা করছেন। বাস থামাবেন?"),
    take: L("Stop for him", "থামো"),
    leave: L("Drive on", "চালিয়ে যাও"),
    left: RAHIM_LEFT_RADIO.bus.lines,
    outcome: L("Rahim Chacha stays behind.", "রহিম চাচা রয়ে গেলেন।"),
  },
};

// ================================================================ part 6, scene 6.1: the pickup run (Asif's bus, day 4, 5 PM)
// who: who boards here (CAST ids and NPC ids). id: the director's stop key. One script line per stop.
export const PICKUP = {
  when: SCENES["6.1"].when,
  start: S("asif", "The bus is ready. Uttara first, then via Motijheel to Lalbagh. We have to finish before dark.", "বাস রেডি। উত্তরা থেকে শুরু, মতিঝিল হয়ে লালবাগ। অন্ধকারের আগে শেষ করতে হবে।"),
  stops: [
    { id: "uttara", who: ["saadad", "imran"], pin: L("Uttara", "উত্তরা"),
      lines: [S("saadad", "Imran bhai, sit at the back. This driver drives anything with wheels.", "ইমরান ভাই, পেছনে বসেন। এই ড্রাইভার চাকা থাকলেই চালায়।", { dir: D("getting on at Uttara", "উত্তরায় উঠে") })] },
    { id: "mirpur", who: ["mueen"], pin: L("Mirpur", "মিরপুর"),
      lines: [S("mueen", "I'm leaving the stadium lights on. Someone will see them.", "স্টেডিয়ামের লাইট জ্বালাই রাইখা যাইতেছি। কেউ না কেউ দেখবে।", { dir: D("at Mirpur", "মিরপুরে") })] },
    { id: "tejgaon", who: ["nowshad", "sumon"], pin: L("Tejgaon", "তেজগাঁও"),
      lines: [S("nowshad", "Three cans of fuel, Sumon bhai and me. Let's go.", "তিন ক্যান তেল, সুমন ভাই, আর আমি। চল।", { dir: D("at Tejgaon", "তেজগাঁওয়ে"), needsFuel: true })] },
    { id: "kawran", who: ["babul"], pin: L("Kawran Bazar", "কারওয়ান বাজার"),
      lines: [S("babul", "I have to leave my peacock behind? …Fine. If I live, I'll build another.", "আমার ময়ূরপঙ্খী রাইখা যাইতে হইব? …আচ্ছা। বাঁচলে আরেকটা বানামু।", { dir: D("at Karwan Bazar", "কারওয়ান বাজারে") })] },
    { id: "shahbag", who: ["shihab", "nusrat"], pin: L("Shahbag", "শাহবাগ"),
      lines: [S("shihab", "Nusrat Apu and these two. Help them up gently.", "নুসরাত আপু আর এই দুজন। আস্তে উঠান।", { dir: D("at Shahbag", "শাহবাগে") })] },
    { id: "dhanmondi", who: ["rahim"], pin: L("Dhanmondi Lake", "ধানমন্ডি লেক"),
      lines: [
        S("rahim", "You didn't forget me, boys.", "তোমরা আমারে ভুলো নাই, বাবারা।", { dir: D("getting on at Dhanmondi", "ধানমন্ডিতে উঠে"), needsRahim: true }),
        S("saadad", "That signal from Dhanmondi…", "ধানমন্ডি থেকে যে সংকেতটা আসছিল…", { whisper: true, to: "mueen", dir: D("whispering, to Mueen", "ফিসফিস করে, মুঈনকে"), needsRahim: true }),
        S("mueen", "Chacha? No. It can't be.", "চাচা? না। হইতেই পারে না।", { whisper: true, dir: D("whispering", "ফিসফিস করে"), needsRahim: true }),
      ] },
    { id: "mosque", who: ["mufti"], pin: L("Baitul Mukarram", "বায়তুল মোকাররম"),
      lines: [S("mufti", "It hurts to leave the mosque. But the azan goes with you now.", "মসজিদ ছেড়ে যেতে কষ্ট হচ্ছে। কিন্তু আজান এখন তোমাদের সাথে যাবে।", { dir: D("at Baitul Mukarram", "বায়তুল মোকাররমে") })] },
    { id: "lalbagh", who: [], pin: L("Old Dhaka, near Lalbagh", "পুরান ঢাকা, লালবাগের কাছে"), lines: [] },
  ],
  nightfall: S("asif", "Heads down, everyone! Away from the windows!", "সবাই মাথা নিচু কর! জানালা থেকে দূরে!", { dir: D("as darkness falls", "অন্ধকার নামার সময়") }),
};
PICKUP.whisper = PICKUP.stops.find(s => s.id === "dhanmondi").lines.filter(l => l.whisper);
PICKUP.nightBarks = [PICKUP.nightfall];

// ================================================================ part 6, scene 6.4: the tunnel (Ayesha leads; whispers)
export const TUNNEL = {
  when: SCENES["6.4"].when,
  lines: [
    S("ayesha", "Quiet. Touch no one. Touch one and they wake.", "চুপ। কাউরে ছুঁইবেন না। ছুঁইলেই ওরা জাগবো।", { cue: "enter" }),
    S("mueen", "That's… the singara man, isn't it?", "ওইটা… সিঙ্গারাওয়ালা না?", { cue: "answered", whisper: true, dir: D("whispering", "ফিসফিস করে") }),
    S("shihab", "They're all walking to the river. Eyes open, but nobody sees.", "সবাই নদীর দিকে হাঁটতেছে। চোখ খোলা, কিন্তু কেউ দেখতেছে না।", { cue: "middle", whisper: true, dir: D("whispering", "ফিসফিস করে") }),
    S("rahim", "Just a little more… just a little longer…", "আরেকটু… আরেকটু পরেই…", { cue: "near", whisper: true, needsRahim: true, dir: D("whispering, to himself", "ফিসফিস করে, নিজেকে") }),
    S("ayesha", "There, that light. The ghat.", "ওই যে আলো। ঘাট।", { cue: "exit" }),
  ],
};

// ================================================================ part 6, scene 6.3: Ayesha Apa's bakery (Lalbagh)
// The director plays welcome + reveal + clue. Lines with needsRahim are dropped when Rahim was left behind.
export const AYESHA = {
  when: SCENES["6.3"].when,
  welcome: S("ayesha", "Come, sit. The bakarkhani is fresh, eat it while it's hot.", "আসেন, বসেন। বাকরখানি সেঁকা আছে, গরম গরম খান।"),
  reveal: [
    S("ayesha", "Let me tell you something. On the first night, I answered too.", "একটা কথা কই। পয়লা রাইতে আমিও সাড়া দিছিলাম।"),
    S("shihab", "You… then how did you…", "আপনি… তাহলে আপনি কীভাবে…"),
    S("ayesha", "I walked into the tunnel under the fort. At dawn I smelled my own oven and walked back out. Since then I can hear them.", "কেল্লার নিচের সুড়ঙ্গে ঢুইকা গেছিলাম। ভোরে নিজের চুলার ঘ্রাণ পাইয়া ফিরা আইছি। সেই থেইকা ওগো কথা আমি হুনি।"),
    S("ayesha", "They came out of that tunnel.", "ওরা ওই সুড়ঙ্গ থেইকাই আইছে।"),
  ],
  clue: [
    S("rahim", "Ayesha, don't frighten the boys.", "আয়েশা, পোলাপানগুলারে ভয় দেখাইও না।", { needsRahim: true }),
    S("ayesha", "Not everyone who comes back from the dark comes back alone.", "অন্ধকার থেকে যারা ফেরে, সবাই একা ফেরে না।", { clue: 6, needsRahim: true, dir: D("looking at Rahim for a long time", "রহিম চাচার দিকে অনেকক্ষণ তাকিয়ে") }),
    S("ayesha", "The lanes are theirs now. There's only one way to the river: the tunnel.", "গলিগুলা ওগো দখলে। নদীতে যাওনের একটাই রাস্তা: সুড়ঙ্গ।", { cue: "way" }),
  ],
  tunnel: TUNNEL.lines,
  touched: TUNNEL.lines[0],
  objective: L("Follow Ayesha Apa. Touch no one.", "আয়েশা আপার পিছু পিছু চলুন। কাউকে ছোঁবেন না।"),
};
AYESHA.way = AYESHA.clue.at(-1);

// ================================================================ parts 7-8, scene 7.1: the last night at Sadarghat
// fuel / noFuel: Nowshad's line, by whether the 3 fuel cans came (launch at 05:00 or 07:00).
export const GHAT = {
  when: SCENES["7.1"].when,
  start: S("mueen", "Don't let the fires die! Nobody falls back!", "আগুন নিভতে দিবি না! কেউ পিছে যাবি না!"),
  fuel: S("nowshad", "We've got fuel! The launch leaves at five.", "তেল আছে! লঞ্চ পাঁচটায় ছাড়বে।", { dir: D("if there is fuel", "তেল থাকলে") }),
  noFuel: S("nowshad", "No fuel… we have to hold till seven.", "তেল নাই… সাতটা পর্যন্ত ধরে রাখতে হইব।", { dir: D("if there is no fuel", "তেল না থাকলে") }),
  daanob: S("shihab", "Daanob! Everyone back, move when it raises its arms!", "দানব! সবাই পিছা, হাত তুললেই সর!"),
  hornStage: STAGE("The launch's horn.", "লঞ্চের হর্ন।", { fx: ["horn"] }),
  horn: S("asif", "Everyone aboard! MV Bhorer Alo, last trip!", "সবাই ওঠ! এমভি ভোরের আলো, শেষ ট্রিপ!"),
  at5: L("Nowshad brought the fuel. The horn sounds at 05:00.", "নওশাদ তেল এনেছে। ভোর ৫টায় হর্ন বাজবে।"),
  at7: L("No fuel for the launch. The horn sounds at 07:00. Hold on.", "লঞ্চে তেল নেই। সকাল ৭টায় হর্ন বাজবে। টিকে থাকো।"),
  countdown: L("Launch horn in {min} min", "লঞ্চের হর্ন আর {min} মিনিট পরে"),
};
GHAT.barks = [GHAT.start, GHAT.daanob];

// ================================================================ parts 7-8, scene 7.3: the betrayal (script order; cue = the moment)
// Rahim's two lines are real recordings; the music stops before his last line.
export const FAMILY_VOICES = [ // Rahim's family from the shore (a woman and a child). Subtitle: the line itself.
  { voice: "woman", en: "Rahim…", bn: "রহিম…" },
  { voice: "child", en: "Rahim…", bn: "রহিম…" },
];
export const BETRAYAL = {
  note: SCENES["7.3"].note,
  lines: [
    S("rahim", "Thirty years I have sold tea by this lake. I am not leaving now.", "ত্রিশ বছর এই লেকের পাড়ে চা বেচি। এখন আর কই যামু?", { cue: "walk", recorded: true, dir: D("walking towards the stern rail", "পেছনের রেলিংয়ের দিকে হাঁটতে হাঁটতে") }),
    S("shihab", "Chacha, no! Don't go!", "চাচা, না! আপনি যাবেন না!", { cue: "plead" }),
    STAGE("Rahim switches off the searchlight and tears out the fuel line. The launch drifts towards the bank.", "রহিম চাচা সার্চলাইট নিভিয়ে দেন। ইঞ্জিনের তেলের লাইন ছিঁড়ে ফেলেন। লঞ্চ পাড়ের দিকে ভেসে যায়।", { cue: "searchlight", fx: ["searchlightOff", "fuelLineCut", "drift"] }),
    S("nowshad", "The engine's dead! Who pulled the fuel… Chacha?!", "ইঞ্জিন বন্ধ! কে তেলের লাইন… চাচা?!", { cue: "engineDead" }),
    S("saadad", "Chacha, what have you done!", "চাচা, আপনি কী করলেন!", { cue: "what" }),
    STAGE("The music stops.", "সংগীত থেমে যায়।", { cue: "musicStop", fx: ["musicStop"] }),
    { ...RAHIM_LAST_LINE, cue: "lastLine" }, // always the Bangla recording, English as subtitle
    { who: "family", from: "shore", voice: ["woman", "child"], en: "Rahim…", bn: "রহিম…", cue: "family", dir: D("a woman's and a child's voice", "এক নারী আর এক শিশুর গলা") },
    STAGE("Rahim steps off the stern into the dark.", "রহিম চাচা পেছনের ডেক থেকে অন্ধকারে নেমে যান।", { cue: "step" }),
    S("mueen", "Chacha!!", "চাচা!!", { cue: "after" }),
  ],
};

// ================================================================ part 9, scene 9.1: the last fight (script order; cue = the moment)
export const LAST_FIGHT = {
  when: SCENES["9.1"].when,
  lines: [
    S("asif", "I've got the wheel! Nowshad, the engine!", "আমি হুইল ধরলাম! নওশাদ, ইঞ্জিন!", { cue: "take" }),
    S("nowshad", "Give me ten seconds… I'm joining the fuel line…", "দশ সেকেন্ড দে… তেলের লাইন জোড়া দিতেছি…", { cue: "engineStart" }),
    S("mueen", "The stern is mine! Not one of them gets up!", "পেছনের ডেক আমার! একটাও উঠবে না!", { cue: "stern" }),
    S("shihab", "Get up, Saadad, get up! I've got you.", "উঠ, সাদাদ, উঠ! আমি আছি।", { cue: "revive" }),
    S("nowshad", "It's running! Asif, turn her!", "চালু! আসিফ, ঘুরা!", { cue: "engineDone" }),
    S("asif", "Hold on, everyone, pulling away from the bank!", "ধর সবাই, পাড় থেকে সরাইতেছি!", { cue: "clear" }),
  ],
  // Shihab's line for whoever is down (the script's line to Saadad, as a template)
  reviveTpl: S("shihab", "Get up, {name}, get up! I've got you.", "উঠ, {name}, উঠ! আমি আছি।"),
};
const LF = cue => LAST_FIGHT.lines.find(l => l.cue === cue);

// ================================================================ part 9, scene 9.2: Ayesha Apa answers (if the deck is overrun)
// order: who goes next while the deck stays overrun.
export const AYESHA_SACRIFICE = {
  when: SCENES["9.2"].when,
  order: ["ayesha", "babul", "sumon"],
  ayesha: [
    S("ayesha", "I'm here! Take me! Let the young ones go! …I came back once. Not this time.", "আমি আছি! আমারে নে! পোলাপানগুলারে ছাইড়া দে! …একবার ফিরছিলাম। এইবার আর ফিরুম না।"),
    S("all", "Apa, no!!", "আপা, না!!"),
  ],
  babul: [
    S("babul", "Brothers, build my peacock again someday. I'm here!", "ভাইরা, আমার ময়ূরপঙ্খীটা বানাইয়া নিও আবার। আমি আছি!", { dir: D("if the deck is still overrun after Ayesha Apa", "আয়েশা আপার পরেও ডেক দখল থাকলে") }),
  ],
  sumon: [
    S("sumon", "Look after that engine, Nowshad. I'm here!", "ইঞ্জিনটা দেখে রাইখো, নওশাদ। আমি আছি!", { dir: D("if the deck is still overrun after Ayesha Apa", "আয়েশা আপার পরেও ডেক দখল থাকলে") }),
  ],
};

// ================================================================ parts 7-8, scene 7.2: the river (and what the director reads on the launch)
export const RIVER = {
  when: SCENES["7.2"].when,
  start: S("saadad", "The searchlight's mine. Mueen, the stern. Nowshad, the engine room.", "সার্চলাইট আমার। মুঈন পেছনের ডেক। নওশাদ ইঞ্জিন রুম।", { cue: "roles" }),
  calls: S("nishi", "Asif… Saadad… Shihab… Nowshad… Mueen…", "আসিফ… সাদাদ… শিহাব… নওশাদ… মুঈন…", { from: "shore", cue: "shoreCalls", dir: D("calls from the bank", "পাড় থেকে ডাক") }),
  exchange: [
    S("mufti", "Until someone answers, they won't let us go.", "কেউ সাড়া না দিলে ওরা পিছু ছাড়বে না।"),
    S("shihab", "Then what do we do? We can't give them anyone!", "তাহলে কী করব? কাউরে তো দিতে পারি না!"),
  ],
  posts: {
    searchlight: L("Searchlight (roof)", "সার্চলাইট (ছাদ)"),
    engine: L("Engine room (main deck)", "ইঞ্জিন রুম (মূল ডেক)"),
    stern: L("Stern rail", "পেছনের রেলিং"),
  },
  betrayal: BETRAYAL.lines,
  betrayalRadio: RAHIM_LEFT_RADIO.river.lines,
  engine: [LF("engineStart"), LF("engineDone")], // [0] when the engine dies, [1] when Nowshad restarts it
  wheel: [LF("take"), LF("clear")],
  hud: {
    engine: L("Nowshad: hold to restart the engine", "নওশাদ: ইঞ্জিন চালু করতে চেপে ধরে রাখুন"),
    wheel: L("Asif: take the wheel and steer away from the bank", "আসিফ: হুইল ধরে লঞ্চ পাড় থেকে সরিয়ে নিন"),
    deck: L("Hold the deck until first light", "প্রথম আলো পর্যন্ত ডেক আগলে রাখুন"),
  },
  overrun: STAGE("The deck is overrun.", "ডেক দখল হয়ে গেছে।"),
  answer: { // (HUD, for a player who chooses to answer)
    prompt: L("Answer the call", "ডাকে সাড়া দাও"),
    confirm: L("If you answer, you go into the dark. The azan will not bring you back.", "সাড়া দিলে অন্ধকারে চলে যাবে। আজানও তোমাকে ফেরাতে পারবে না।"),
    someone: L("{name} answers, and steps off into the dark.", "{name} সাড়া দেয়, আর অন্ধকারে নেমে যায়।"),
  },
};
RIVER.attack = [RIVER.calls, ...RIVER.exchange]; // [0] plays as the first Nishi reach the deck

// ================================================================ part 9, scene 9.3: the Fajr azan
export const FAJR = {
  when: SCENES["9.3"].when,
  lines: [
    STAGE("The Mufti stands on the deck and gives the Fajr azan.", "মুফতি সাহেব ডেকে দাঁড়িয়ে ফজরের আজান দেন।", { audio: "azan:fajr", recorded: true }),
    S("saadad", "They're going back to the bank…", "ওরা পাড়ে ফিরা যাইতেছে…"),
    S("asif", "It's over. It's all over.", "শেষ। সব শেষ।"),
  ],
};
MUFTI.fajr = FAJR.lines;

// ================================================================ part 9, scene 9.4: the endings (only the one that comes plays)
// names: whose names the Mufti reads at first light ('none' | 'ayesha' | 'lost'); nameTpl: how each is read.
// dawn, ayesha, riverTakesMore and alone are the script's four. oneOfUs and leftBehind are the code's older keys,
// filled from the nearest script ending (alias).
const NAME_TPL = L("{name}. May Allah keep them safe.", "{name}। আল্লাহ তাঁকে হেফাজত করুন।");
export const ENDINGS = {
  when: SCENES["9.4"].when,
  dawn: {
    title: L("Dawn on the Buriganga", "বুড়িগঙ্গার ভোর"),
    lines: [
      S("nusrat", "Drink, everyone.", "চা খাও সবাই।", { dir: D("pours tea from Rahim's kettle", "চাচার কেটলি থেকে কাপে চা ঢালেন") }),
      STAGE("Nobody drinks.", "কেউ খায় না।"),
    ],
    names: "none", nameTpl: null,
  },
  ayesha: {
    title: L("Ayesha Apa's Farewell", "আয়েশা আপার বিদায়"),
    lines: [
      S("mufti", "Ayesha Apa. May Allah keep her safe.", "আয়েশা আপা। আল্লাহ তাঁকে হেফাজত করুন।", { dir: D("reads the name at first light", "প্রথম আলোয় নাম পড়েন") }),
    ],
    names: "ayesha", nameTpl: NAME_TPL,
  },
  riverTakesMore: {
    title: L("The River Takes More", "নদী আরও নেয়"),
    lines: [
      S("mufti", "The Mufti reads every lost name, one by one.", "মুফতি একে একে হারানো সবার নাম পড়েন।", { stage: true }),
    ],
    names: "lost", nameTpl: NAME_TPL,
  },
  alone: {
    title: L("Alone on the Water", "একা জলে"),
    lines: [
      S("nishi", "Son… the tea's ready… the bakarkhani's still warm…", "বাবা… চা রেডি… বাকরখানিও গরম আছে…", { from: "shore", voice: ["rahim", "ayesha"], dir: D("Rahim Chacha's and Ayesha Apa's voices, from the bank", "পাড় থেকে রহিম চাচা আর আয়েশা আপার গলা") }),
    ],
    names: "none", nameTpl: null,
  },
  // first light: how main.js reads the names (storyEnding uses firstLight.name)
  firstLight: {
    intro: L("The Mufti reads the names at first light.", "মুফতি প্রথম আলোয় নাম পড়েন।"),
    name: NAME_TPL,
  },
  credits: L("Dhaka Escape", "ঢাকা এস্কেপ"),
};
ENDINGS.oneOfUs = { alias: "riverTakesMore", ...ENDINGS.riverTakesMore };
ENDINGS.leftBehind = { alias: "dawn", ...ENDINGS.dawn };
ENDINGS.order = ["dawn", "ayesha", "riverTakesMore", "alone"];

// ================================================================ part 9, scene 9.5: after the credits
export const AFTER_CREDITS = [
  STAGE("9 PM, on the launch. The radio switches itself on.", "রাত ৯টা, লঞ্চের ওপর। রেডিও নিজে নিজে চালু হয়।", { fx: ["radioOn"] }),
  S("rahim", "Is anyone still there? The tea is ready.", "কেউ কি আছো? চা রেডি।", { via: "radio", dir: D("on the radio, from the north", "রেডিওতে, উত্তর থেকে") }),
];

// ================================================================ Rahim's clues
// The script plays each clue inside its scene (the lines carry clue: n). lines stays empty so the director does not
// play them a second time; refs: the script lines that carry the clue; scene: where; recall: the clue in one line.
const ref = (...ls) => ls.filter(Boolean);
export const CLUES = [
  { id: 1, beat: 1, scene: "0.2", lines: [], refs: ref(CAR.lines[0]),
    recall: L("The message, minutes before the light. Everyone called to one place.", "সাদা আলোর কয়েক মিনিট আগে মেসেজ। সবাইকে এক জায়গায় ডাকা।") },
  { id: 2, beat: 3, scene: "1", lines: [], refs: ref(FLASH.find(l => l.clue === 2), FLASH.find(l => l.cue === "wood")),
    recall: L("No one called his name.", "তাঁর নাম কেউ ডাকেনি।") },
  { id: 3, beat: 4, scene: "2.3", lines: [], refs: ref(RADIO_FRAGMENTS.after[0]),
    recall: L("His radio sent each of us somewhere else.", "তাঁর রেডিও আমাদের প্রত্যেককে আলাদা দিকে পাঠিয়েছিল।") },
  { id: 4, beat: 4, scene: "2.3, 3.1", lines: [], refs: ref(RADIO_FRAGMENTS.after[1], MOSQUE.located[1]),
    recall: L("He knew about the train before anyone found it.", "ট্রেনের কথা তিনি আগেভাগেই জানতেন।") },
  { id: 5, beat: 8, scene: "5.2, 6.1", lines: [], refs: ref(...SIGNALS_NINE.realise.filter(l => l.clue === 5), ...PICKUP.whisper),
    recall: L("The second signal came from Dhanmondi.", "দ্বিতীয় সংকেতটা এসেছিল ধানমন্ডি থেকে।") },
  { id: 6, beat: 10, scene: "6.3", lines: [], refs: ref(AYESHA.clue[1]),
    recall: L("“Not everyone who comes back from the dark comes back alone.”", "“অন্ধকার থেকে যারা ফেরে, সবাই একা ফেরে না।”") },
];

// ================================================================ HUD objectives per beat (0 to 14)
export const OBJECTIVES = [
  L("Read Rahim Chacha's message", "রহিম চাচার মেসেজ পড়ুন"),
  L("Get to Rahim Chacha's tea stall at Dhanmondi Lake", "ধানমন্ডি লেকে রহিম চাচার চায়ের দোকানে পৌঁছান"),
  L("Sit down for tea with Rahim Chacha", "রহিম চাচার সঙ্গে চা খেতে বসুন"),
  L("Stay by the fire. Do not answer.", "আগুনের কাছে থাকুন। সাড়া দেবেন না।"),
  L("Tea, fire and the radio: finish all six jobs", "চা, আগুন আর রেডিও: ছয়টি কাজ শেষ করুন"),
  L("Find the Mufti, starting at Baitul Mukarram", "মুফতি সাহেবকে খুঁজুন, শুরু বায়তুল মোকাররম থেকে"),
  L("Ride with Asif to your district", "আসিফের গাড়িতে নিজের এলাকায় যান"),
  L("Do your district tasks. Survive the nights alone.", "নিজের এলাকার কাজ করুন। একা রাতগুলো টিকে থাকুন।"),
  L("Listen for the 21:00 signal", "রাত ৯টার সংকেতের জন্য কান পাতুন"),
  L("Wait at your pin for Asif's bus", "নিজের পিনে আসিফের বাসের জন্য অপেক্ষা করুন"),
  L("Follow Ayesha Apa through the tunnel to the river", "আয়েশা আপার পিছু পিছু সুড়ঙ্গ দিয়ে নদীতে যান"),
  L("Hold the ghat until the launch sounds its horn", "লঞ্চের হর্ন না বাজা পর্যন্ত ঘাট আগলে রাখুন"),
  L("Hold the launch: searchlight, engine room, stern", "লঞ্চ আগলে রাখুন: সার্চলাইট, ইঞ্জিন রুম, পেছনের ডেক"),
  L("Hold on until first light", "প্রথম আলো পর্যন্ত টিকে থাকুন"),
  L("The radio is on", "রেডিওটা চালু হয়েছে"),
];
// the driver's own objective where it differs from everyone else's (keyed by beat)
export const OBJECTIVES_DRIVER = {
  1: L("Pick up Saadad at the airport, then drive to Dhanmondi Lake", "বিমানবন্দর থেকে সাদাদকে তুলে ধানমন্ডি লেকে যান"),
  5: L("Drive everyone to Baitul Mukarram", "সবাইকে বায়তুল মোকাররমে নিয়ে যান"),
  6: L("Drop everyone at their pins, then go to Kawran Bazar", "সবাইকে নিজ নিজ পিনে নামিয়ে কারওয়ান বাজারে যান"),
  9: L("Drive the bus: pick everyone up, then go to Lalbagh", "বাস চালান: সবাইকে তুলে লালবাগে যান"),
  12: L("Take the wheel and keep the launch off the bank", "হুইল ধরুন, লঞ্চকে পাড় থেকে দূরে রাখুন"),
};
