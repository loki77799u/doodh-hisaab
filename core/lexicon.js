// Every word the parser knows, in Roman and Devanagari, and the tagger that turns tokens into tags.
// Phrases are matched longest first, so "phir se chalu" wins over "se", and "de do" wins over "do".
import { tokenize } from './normalize.js';

const entries = [];
const add = (type, words, extra = {}) => {
  for (const w of words) entries.push([w, { type, ...extra }]);
};

// ---- Numbers -------------------------------------------------------------------------------
const NUMBER_WORDS = {
  1: ['ek', 'ik', 'one', 'एक'],
  2: ['two', 'doh'], // "do" / "दो" are handled as DO (number or verb, decided later)
  3: ['teen', 'tin', 'three', 'तीन'],
  4: ['char', 'chaar', 'four', 'चार'],
  5: ['paanch', 'panch', 'paach', 'five', 'पांच', 'पाच'],
  6: ['chhe', 'chhah', 'chah', 'chha', 'six', 'छह', 'छः', 'छे'],
  7: ['saat', 'sat', 'seven', 'सात'],
  8: ['aath', 'ath', 'eight', 'आठ'],
  9: ['nau', 'nine', 'नौ'],
  10: ['das', 'dus', 'ten', 'दस'],
  11: ['gyarah', 'gyara', 'eleven', 'ग्यारह'],
  12: ['barah', 'baarah', 'twelve', 'बारह'],
  13: ['terah', 'thirteen', 'तेरह'],
  14: ['chaudah', 'chauda', 'fourteen', 'चौदह'],
  15: ['pandrah', 'pandra', 'fifteen', 'पंद्रह', 'पन्द्रह'],
  16: ['solah', 'sola', 'sixteen', 'सोलह'],
  17: ['satrah', 'satra', 'seventeen', 'सत्रह'],
  18: ['atharah', 'athara', 'eighteen', 'अठारह'],
  19: ['unnis', 'unees', 'nineteen', 'उन्नीस'],
  20: ['bees', 'bis', 'twenty', 'बीस'],
  21: ['ikkis', 'ikkees', 'twenty one', 'इक्कीस'],
  22: ['bais', 'baees', 'twenty two', 'बाईस'],
  23: ['teis', 'teyis', 'twenty three', 'तेईस'],
  24: ['chaubis', 'chaubees', 'twenty four', 'चौबीस'],
  25: ['pachchis', 'pachees', 'pachis', 'twenty five', 'पच्चीस'],
  26: ['chhabbis', 'chhabees', 'twenty six', 'छब्बीस'],
  27: ['sattais', 'sattaees', 'twenty seven', 'सत्ताईस'],
  28: ['atthais', 'athais', 'twenty eight', 'अट्ठाईस'],
  29: ['untis', 'untees', 'twenty nine', 'उनतीस'],
  30: ['tees', 'thirty', 'तीस'],
};
for (const [n, words] of Object.entries(NUMBER_WORDS)) add('NUM', words, { value: Number(n) });
add('DO', ['do', 'दो'], { value: 2 });

add('FRAC', ['paav', 'pav', 'pao', 'paw', 'quarter', 'पाव'], { value: 0.25 });
add('FRAC', ['aadha', 'adha', 'aadhaa', 'aadhi', 'adhi', 'half', 'आधा', 'आधी'], { value: 0.5 });
add('FRAC', ['paun', 'pauna', 'पौना', 'पौन'], { value: 0.75 });
add('FRAC', ['dedh', 'derh', 'dhedh', 'डेढ'], { value: 1.5 });
add('FRAC', ['dhai', 'dhaai', 'adhai', 'adhaai', 'ढाई'], { value: 2.5 });
add('MOD', ['paune', 'pone', 'paune', 'पौने'], { value: -0.25 });
add('MOD', ['sava', 'sawa', 'swa', 'सवा'], { value: 0.25 });
add('MOD', ['saadhe', 'sadhe', 'saade', 'sade', 'साढे'], { value: 0.5 });

add('UNIT', ['liter', 'litre', 'liters', 'litres', 'ltr', 'lit', 'l', 'leter', 'लीटर', 'लिटर'], { value: 'liter' });
// Milkmen often say "aadha kilo" / "dedh kilo" for milk; it means the same as a liter here.
add('UNIT', ['kilo', 'kilos', 'kg', 'kgs', 'kilogram', 'kilograms', 'किलो', 'केजी'], { value: 'liter' });
// Milliliters (R-05): "500 ml" is half a liter, not 500 liters.
add('UNIT', ['ml', 'mili', 'milli', 'millilitre', 'milliliter', 'mililiter', 'mililitre', 'milli liter', 'mili liter',
  'milli litre', 'मिली', 'मिलीलीटर', 'मिलीलिटर', 'मिली लीटर', 'एमएल'], { value: 'ml' });
add('UNIT', ['packet', 'packets', 'pkt', 'paket', 'pakit', 'packit', 'thaili', 'theli', 'thaila', 'पैकेट', 'पैकट', 'थैली'], { value: 'packet' });

// ---- Dates and durations -------------------------------------------------------------------
add('DATE', ['aaj', 'aj', 'today', 'आज'], { value: 'aaj' });
add('DATE', ['kal', 'kaal', 'कल'], { value: 'kal' });
add('DATE', ['parson', 'parso', 'parsoon', 'parsun', 'परसों', 'परसो'], { value: 'parson' });
add('DATE', ['tomorrow', 'kal subah'], { value: '+1' });
add('DATE', ['yesterday'], { value: '-1' });
add('SE', ['se', 'from', 'से']);
add('DIN', ['din', 'dino', 'dinon', 'day', 'days', 'दिन'], { value: 1 });
add('DIN', ['hafta', 'hafte', 'week', 'weeks', 'हफ्ता', 'हफ्ते'], { value: 7 });
add('ROZ', ['roz', 'roj', 'rozana', 'rojana', 'daily', 'har din', 'har roz', 'everyday', 'every day', 'रोज', 'रोजाना', 'हर दिन', 'हर रोज']);

// ---- Modes ---------------------------------------------------------------------------------
add('SKIP', ['band', 'bandh', 'bund', 'off', 'chhutti', 'chutti', 'बंद', 'छुट्टी']);
add('SKIP', ['mat dena', 'mat do', 'mat bhejna', 'nahi chahiye', 'nahin chahiye', 'nai chahiye',
  'मत देना', 'मत दो', 'नहीं चाहिए', 'नही चाहिए'], { fut: true });
add('RESUME', ['phir se chalu', 'fir se chalu', 'phir se shuru', 'fir se shuru', 'phir se', 'fir se', 'phirse', 'firse',
  'chalu', 'shuru', 'wapas shuru', 'resume', 'restart', 'start', 'फिर से चालू', 'फिर से शुरू',
  'फिर से', 'चालू', 'शुरू']);
add('ADD', ['extra', 'ekstra', 'xtra', 'aur', 'zyada', 'jyada', 'jada', 'plus', 'more', 'एक्स्ट्रा', 'और', 'ज्यादा', 'जादा']);
add('SUB', ['kam', 'kum', 'less', 'कम']);
add('NAHI', ['nahi', 'nahin', 'nai', 'nahee', 'नहीं', 'नही']);

// ---- Whole-utterance intents ---------------------------------------------------------------
add('UNDO', ['galat', 'galt', 'ghalat', 'galat hai', 'galat ho gaya', 'undo', 'hata do', 'hatao',
  'pichhli hatao', 'pichhli entry hatao', 'pichli hatao', 'गलत', 'गलत है', 'हटा दो', 'हटाओ']);
add('CANCEL', ['cancel', 'cancil', 'kensal', 'कैंसल', 'कैंसिल']);
add('MORNING', ['kaun band', 'kaun kaun band', 'kon band', 'kon kon band', 'kaun sa ghar band',
  'kaun se ghar band', 'kitne ghar band', 'aaj ki list', 'kitna doodh chahiye', 'kitna doodh',
  'who is off', 'how much milk', 'how much doodh', 'कौन बंद', 'कौन कौन बंद', 'कौन सा घर बंद', 'कितने घर बंद', 'आज की लिस्ट', 'कितना दूध']);
// Question words: with a skip word and no home, "aaj kisko kisko doodh nahi dena" asks who is off today.
add('QWORD', ['kaun', 'kon', 'koun', 'kaunse', 'konse', 'kisko', 'kis', 'kise', 'kiske', 'kiska', 'kiski', 'kinko',
  'kinke', 'kitne', 'kitna', 'how much', 'how many', 'कौन', 'कौनसे', 'किसको', 'किस', 'किसे', 'किसके', 'किनको', 'किनके', 'कितने', 'कितना']);
add('BILL', ['bill', 'bil', 'hisaab', 'hisab', 'हिसाब', 'बिल']);

// ---- Verb markers for the "kal" rule -------------------------------------------------------
add('PAST', ['tha', 'thi', 'liya', 'liye', 'diya', 'diye', 'gaya', 'gayi', 'gaye', 'hua', 'hui',
  'aaya', 'aya', 'mila', 'था', 'थी', 'थे', 'लिया', 'लिए', 'दिया', 'दिए', 'गया', 'गई', 'गए', 'हुआ',
  'हुई', 'आया', 'मिला']);
add('FUT', ['dena', 'de dena', 'dijiye', 'dijiyega', 'de do', 'denge', 'dunga', 'chahiye', 'rakhna',
  'rakhiye', 'rakh do', 'karna', 'karo', 'kar do', 'kar dena', 'rahega', 'rahegi', 'rahenge', 'hoga',
  'hogi', 'lenge', 'lena', 'mat', 'bhejna', 'bhej do', 'aana', 'aayega', 'will', 'देना', 'दे देना',
  'दीजिए', 'दीजिये', 'दे दो', 'देंगे', 'चाहिए', 'रखना', 'रख दो', 'करना', 'करो', 'कर दो', 'रहेगा',
  'रहेगी', 'होगा', 'लेंगे', 'लेना', 'मत']);

// ---- Home mentions -------------------------------------------------------------------------
add('HON', ['ji', 'jee', 'sahab', 'saab', 'sahib', 'madam', 'mam', 'aunty', 'auntie', 'uncle',
  'bhaiya', 'bhai', 'didi', 'जी', 'साहब', 'साब', 'भैया', 'दीदी', 'आंटी']);
add('FLATWORD', ['flat', 'flate', 'flatt', 'flet', 'flat no', 'flat number', 'makaan', 'makan', 'ghar',
  'house', 'room', 'फ्लैट', 'फ्लेट', 'फ्लट', 'मकान', 'घर', 'फ्लैट नंबर']);
add('LETTER', ['a', 'ए'], { value: 'a' });
add('LETTER', ['b', 'bee', 'बी'], { value: 'b' });
add('LETTER', ['c', 'सी'], { value: 'c' });
add('LETTER', ['d', 'डी'], { value: 'd' });
add('WINGWORD', ['wing', 'ving', 'विंग']);
add('NUMBERWORD', ['number', 'nambar', 'numbar', 'no', 'नंबर', 'नम्बर']);
add('WALE', ['wale', 'wala', 'wali', 'vale', 'vala', 'waale', 'वाले', 'वाला', 'वाली']);

// ---- Answers (only read while a question is open) ------------------------------------------
add('KAL_FWD', ['aane wala', 'aane wale', 'aane vala', 'ane wala', 'aanewala', 'agla', 'agle',
  'next', 'आने वाला', 'आने वाले', 'अगला', 'अगले']);
add('KAL_BACK', ['beeta hua', 'bita hua', 'beeta', 'bita', 'beetha hua', 'guzra', 'guzra hua',
  'pichhla', 'pichla', 'pichhle', 'gaya hua', 'बीता हुआ', 'बीता', 'पिछला', 'पिछले', 'गया हुआ']);

/** Tokens that are never a name, even if they look like one. */
export const STOP_WORDS = new Set([
  'hai', 'hain', 'he', 'ko', 'ne', 'ka', 'ki', 'ke', 'doodh', 'dudh', 'milk', 'bhi', 'toh', 'to',
  'please', 'plz', 'aap', 'sir', 'kya', 'kitne', 'kitna', 'aaj', 'wala', 'ab', 'abhi', 'sirf', 'bas',
  'है', 'को', 'ने', 'का', 'की', 'के', 'दूध', 'भी', 'तो', 'क्या', 'अब', 'अभी',
]);

export const YES_WORDS = new Set(['haan', 'han', 'ha', 'haa', 'haanji', 'hanji', 'ji', 'jee', 'sahi',
  'theek', 'thik', 'pakka', 'bilkul', 'bhejo', 'yes', 'ok', 'okay', 'haa', 'हां', 'हा', 'जी', 'सही',
  'ठीक', 'पक्का', 'बिल्कुल', 'भेजो', 'hmm haan']);
export const NO_WORDS = new Set(['nahi', 'nahin', 'nai', 'na', 'no', 'mat', 'nope', 'नहीं', 'नही', 'ना', 'मत']);
export const ORDINALS = new Map([
  ['pehla', 1], ['pahla', 1], ['pehle', 1], ['pahle', 1], ['first', 1], ['पहला', 1], ['पहले', 1],
  ['doosra', 2], ['dusra', 2], ['doosre', 2], ['dusre', 2], ['second', 2], ['दूसरा', 2], ['दूसरे', 2],
]);

// Build the phrase table with the same tokenizer the parser uses, so both sides always agree.
const PHRASES = new Map();
let maxLen = 1;
for (const [phrase, tag] of entries) {
  const tokens = tokenize(phrase);
  const key = tokens.join(' ');
  if (!PHRASES.has(key)) PHRASES.set(key, tag);
  maxLen = Math.max(maxLen, tokens.length);
}

/** Tags a token list. Unknown tokens become WORD, numbers become DIGITS. */
export function tagTokens(tokens) {
  const tags = [];
  for (let i = 0; i < tokens.length; ) {
    let hit = null;
    for (let n = Math.min(maxLen, tokens.length - i); n >= 1; n--) {
      const key = tokens.slice(i, i + n).join(' ');
      const tag = PHRASES.get(key);
      if (tag) {
        hit = { ...tag, text: key, n };
        break;
      }
    }
    if (!hit) {
      const t = tokens[i];
      hit = /^\d+(\.\d+)?$/.test(t)
        ? { type: 'DIGITS', value: Number(t), text: t, n: 1 }
        : { type: 'WORD', text: t, n: 1 };
    }
    tags.push(hit);
    i += hit.n;
  }
  return tags;
}

/** Hindi words for numbers, used to speak quantities and counts back. */
export const SPOKEN_NUMBERS = {
  roman: ['', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhah', 'saat', 'aath', 'nau', 'das',
    'gyarah', 'barah', 'terah', 'chaudah', 'pandrah', 'solah', 'satrah', 'atharah', 'unnis', 'bees',
    'ikkis', 'bais', 'teis', 'chaubis', 'pachchis', 'chhabbis', 'sattais', 'atthais', 'untis', 'tees'],
  deva: ['', 'एक', 'दो', 'तीन', 'चार', 'पांच', 'छह', 'सात', 'आठ', 'नौ', 'दस',
    'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस',
    'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस', 'तीस'],
};
