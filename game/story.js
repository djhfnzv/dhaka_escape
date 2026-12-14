// story.js: the five-friends storyline (STORY_HANDOFF.md). Data and pure rules live here; main.js wires them into the
// world (spawns, dialogue, the HUD, co-op messages). Nothing here touches three.js or the DOM.
//
// Cast: one preset per player (a story room holds five, one of each; netroom.js ROLES). Players still choose their
// looks in the character creator; the preset gives the name, the background (perk), the prologue start, what they
// bring to Rahim, their mentor and their district.

export const ROLES = ['asif', 'saadad', 'shihab', 'mueen', 'nowshad'];

// backgrounds (perks); main.js perk(k) reads game.char.bg. 'driver' replaces the old 'rickshaw' (saves are mapped).
export const BACKGROUNDS = {
  driver: ['Engineer and driver', 'ইঞ্জিনিয়ার ও চালক', 'Drives anything: every vehicle a little faster; pedals at half the stamina and rickshaws 25% faster. Only he drives the bus, the stalled train and the launch when he is in the room.', 'যেকোনো কিছু চালাতে পারে: সব গাড়ি একটু দ্রুত; অর্ধেক দমে প্যাডেল, রিকশা ২৫% দ্রুত। রুমে থাকলে বাস, আটকে থাকা ট্রেন আর লঞ্চ শুধু সে-ই চালায়।'],
  radio: ['Radio operator', 'রেডিও অপারেটর', 'His radio crackles when a voice calling a name is a Nishi, and shows the Petni\'s wail on the minimap.', 'নাম ধরে ডাকা গলাটা নিশির হলে তার রেডিও খড়খড় করে ওঠে, আর মিনিম্যাপে পেত্নীর কান্না দেখায়।'],
  doctor: ['Medical student', 'মেডিকেলের শিক্ষার্থী', 'Medkits heal 80 instead of 50, and health recovers faster.', 'মেডকিটে ৫০-এর বদলে ৮০ সারে, স্বাস্থ্যও দ্রুত ফেরে।'],
  mechanic: ['Mechanic', 'মেকানিক', 'Vehicles burn 40% less fuel; fire barrels and bat upgrades cost less scrap.', 'গাড়িতে ৪০% কম জ্বালানি লাগে; আগুনের ড্রাম আর ব্যাটে কম স্ক্র্যাপ লাগে।'],
  cricketer: ['Cricketer', 'ক্রিকেটার', 'Your bat hits harder and faster, and you sprint faster.', 'ব্যাট আরও জোরে আর দ্রুত চলে, দৌড়ও দ্রুত।'],
};

// the five friends. look: the default looks in the creator (players can change them).
export const CAST = {
  asif: { name: ['Asif', 'আসিফ'], bg: 'driver', start: 'khilkhet', item: ['tea leaves', 'চা-পাতা'], mentor: 'babul', district: ['Kawran Bazar to Old Dhaka', 'কারওয়ান বাজার থেকে পুরান ঢাকা'],
    look: { body: 'm', skin: 0xb57a52, shirt: 0x3b6ea5, lowerT: 'pants', lowerC: 0x2c2c2c, hat: 'none' } },
  saadad: { name: ['Saadad', 'সাদাদ'], bg: 'radio', start: 'airport', item: ['a new battery radio', 'নতুন ব্যাটারি রেডিও'], mentor: 'imran', district: ['Uttara and Gulshan', 'উত্তরা আর গুলশান'],
    look: { body: 'm', skin: 0xd9a47c, shirt: 0xe9e4d8, lowerT: 'pants', lowerC: 0x3f5b8c, hat: 'cap' } },
  shihab: { name: ['Shihab', 'শিহাব'], bg: 'doctor', start: 'khilkhet', item: ['bandages', 'ব্যান্ডেজ'], mentor: 'nusrat', district: ['Shahbag and Mohammadpur', 'শাহবাগ আর মোহাম্মদপুর'],
    look: { body: 'm', skin: 0x8d5a3b, shirt: 0xe9e4d8, lowerT: 'pants', lowerC: 0xd8cbb0, hat: 'none' } },
  mueen: { name: ['Mueen', 'মুঈন'], bg: 'cricketer', start: 'mirpur', item: ['his bat', 'তার ব্যাট'], mentor: 'rahim', district: ['Mirpur', 'মিরপুর'],
    look: { body: 'm', skin: 0xb57a52, shirt: 0x2e7d32, lowerT: 'pants', lowerC: 0x222222, hat: 'cap' } },
  nowshad: { name: ['Nowshad', 'নওশাদ'], bg: 'mechanic', start: 'rampura', item: ['Rahim\'s mended kettle', 'রহিম চাচার সারানো কেটলি'], mentor: 'sumon', district: ['Tejgaon and Badda', 'তেজগাঁও আর বাড্ডা'],
    look: { body: 'm', skin: 0xd9a47c, shirt: 0x34495e, lowerT: 'lungi', lowerC: 0x2f5d3a, hat: 'gamchha' } },
};

// the cast roll before a new game (main.js castRoll): one line on each friend, where they are when the story opens
export const BIO = {
  asif: ['Engineer, and the friends\' driver. Leaving Khilkhet by car with Shihab.', 'ইঞ্জিনিয়ার, বন্ধুদের চালক। শিহাবকে নিয়ে খিলক্ষেত থেকে গাড়িতে রওনা দিচ্ছে।'],
  saadad: ['Radio operator, just landed at the airport. He hears what others miss.', 'রেডিও অপারেটর, এইমাত্র এয়ারপোর্টে নেমেছে। অন্যরা যা শোনে না, সে তা শোনে।'],
  shihab: ['Medical student. Riding with Asif from Khilkhet.', 'মেডিকেলের শিক্ষার্থী। খিলক্ষেত থেকে আসিফের সাথে গাড়িতে।'],
  mueen: ['Cricketer, at the practice nets in Mirpur. Never goes anywhere without his bat.', 'ক্রিকেটার, মিরপুরের প্র্যাকটিস নেটে। ব্যাট ছাড়া কোথাও যায় না।'],
  nowshad: ['Mechanic in Rampura. He is the one who mended Rahim Chacha\'s kettle.', 'রামপুরার মেকানিক। রহিম চাচার কেটলিটা সে-ই সারিয়েছে।'],
};

// who may drive what (handoff: only the driver drives the stalled train, the bus and the launch's wheel; if no player is
// the driver, anyone can). roles: the roles in the room (mine included); mine: my role.
export const DRIVER_ONLY = new Set(['bus', 'train', 'launch']);
export function mayDrive(kind, mine, roles) {
  if (!DRIVER_ONLY.has(kind)) return true;
  return mine === 'asif' || !roles.includes('asif');
}

// an old save's background
export const mapBg = bg => (bg === 'rickshaw' ? 'driver' : BACKGROUNDS[bg] ? bg : 'driver');
