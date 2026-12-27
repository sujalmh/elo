// Pure deterministic daily Ollie brief (no IO, no AI). English text plus native-script text for
// every Indic Ollie language; each line is capped at OLLIE_BRIEF_MAX_CHARS code points.

import {
  EVENT_CHAT_PROMPT,
  EVENT_LABEL,
  type EventType,
  type OllieLang,
  type TodayCta,
} from '@/lib/contracts';

export const OLLIE_BRIEF_MAX_CHARS = 220;

export type OllieBriefStateKey =
  | 'setup_crew'
  | 'setup_skill'
  | 'ready'
  | 'continue_checkin'
  | 'bonus_in_progress'
  | 'awaiting_answer'
  | 'scored'
  | 'scored_bonus'
  | 'proof_in'
  | 'needs_witness'
  | 'rest'
  | 'retry'
  | 'technical';

export interface OllieBriefInput {
  displayName: string;
  language: OllieLang;
  seasonNo: number;
  seasonDay: 1 | 2 | 3 | 4 | 5;
  event: EventType;
  skillName: string | null;
  focus: string | null;
  streak: number;
  state: OllieBriefStateKey;
  /** Scored proof value (0–10), used by the `scored` / `scored_bonus` states. */
  proofScore?: number | null;
}

export interface OllieBriefCopy {
  /** English brief (≤220 chars). */
  text: string;
  /** Native-script brief; present only for non-English languages with a native template. */
  textNative?: string;
  /** Language of the voiced line (native language when `textNative` exists, else en-IN). */
  languageCode: OllieLang;
}

/**
 * Map the server-derived Today CTA (or a setup state) to a brief state + score. Pure so the
 * service can use the same mapping without re-deriving proof states.
 */
export function briefStateForCta(
  cta: TodayCta,
  proofScore?: number | null,
): { key: OllieBriefStateKey; score: number | null } {
  const score =
    typeof proofScore === 'number' && Number.isFinite(proofScore) ? Math.round(proofScore * 10) / 10 : null;
  switch (cta) {
    case 'start':
      return { key: 'ready', score: null };
    case 'continue_checkin':
      return { key: 'continue_checkin', score: null };
    case 'bonus_in_progress':
      return { key: 'bonus_in_progress', score: null };
    case 'awaiting_answer':
      return { key: 'awaiting_answer', score: null };
    case 'see_card':
      return score !== null ? { key: 'scored', score } : { key: 'proof_in', score: null };
    case 'see_bonus_receipt':
      return score !== null ? { key: 'scored_bonus', score } : { key: 'proof_in', score: null };
    case 'waiting_for_crewmate':
      return { key: 'needs_witness', score: null };
    case 'rest':
      return { key: 'rest', score: null };
    case 'retry_rejected':
      return { key: 'retry', score: null };
    case 'technical_pending':
      return { key: 'technical', score: null };
    case 'practice_logged':
    default:
      return { key: 'proof_in', score: null };
  }
}

/* ------------------------------------------------------------------ */
/* Template engine                                                      */
/* ------------------------------------------------------------------ */

interface BriefLocale {
  greeting: string;
  /** Includes `{prompt}`. */
  dayEvent: string;
  /** Same without the chat prompt. */
  dayEventShort: string;
  skillOnly: string;
  skillFocus: string;
  streak: string;
  fresh: string;
  states: Record<OllieBriefStateKey, string>;
  eventLabels: Record<EventType, string>;
  eventPrompts: Record<EventType, string>;
}

const EN: BriefLocale = {
  greeting: 'Hi {name}.',
  dayEvent: 'Season {season}, day {day} — {event}: {prompt}',
  dayEventShort: 'Season {season}, day {day} — {event}.',
  skillOnly: 'Today: {skill}.',
  skillFocus: 'Today: {skill} — {focus}.',
  streak: '{n}-day streak.',
  fresh: 'Fresh start today.',
  states: {
    setup_crew: 'Join a Crew to start — tap to talk to me.',
    setup_skill: "Let's set up your first skill — tap to talk to me.",
    ready: 'Ready — log practice and tell me about it.',
    continue_checkin: 'Practice logged — give me a quick proof.',
    bonus_in_progress: 'Bonus practice logged — give me a quick proof.',
    awaiting_answer: 'I have a question waiting for your answer.',
    scored: "Today's proof is in — {score}/10.",
    scored_bonus: 'Bonus proof is in — {score}/10.',
    proof_in: "Today's ranked proof is already in.",
    needs_witness: "Today's proof awaits a Crewmate's Vouch.",
    rest: 'Rest day — rest well, or log bonus practice.',
    retry: "Today's proof needs another take — tap to try again.",
    technical: "Today's proof hit a snag — tap for next steps.",
  },
  eventLabels: EVENT_LABEL,
  eventPrompts: EVENT_CHAT_PROMPT,
};

const HI: BriefLocale = {
  greeting: 'नमस्ते {name}!',
  dayEvent: 'सीज़न {season}, दिन {day} — {event}: {prompt}',
  dayEventShort: 'सीज़न {season}, दिन {day} — {event}।',
  skillOnly: 'आज {skill}।',
  skillFocus: 'आज {skill} — {focus}।',
  streak: '{n} दिन की लय।',
  fresh: 'आज नई शुरुआत।',
  states: {
    setup_crew: 'क्रू से जुड़िए और अभ्यास शुरू कीजिए — मुझसे बात कीजिए।',
    setup_skill: 'चलिए मिलकर आपका पहला कौशल चुनते हैं — मुझसे बात कीजिए।',
    ready: 'आप तैयार हैं — आज का अभ्यास दर्ज कीजिए और मुझे बताइए।',
    continue_checkin: 'अभ्यास दर्ज है — अब मुझे छोटा प्रमाण दीजिए।',
    bonus_in_progress: 'बोनस अभ्यास दर्ज है — अब मुझे छोटा प्रमाण दीजिए।',
    awaiting_answer: 'मेरा एक सवाल आपके जवाब का इंतज़ार कर रहा है।',
    scored: 'आज का प्रमाण पूरा — {score}/10।',
    scored_bonus: 'बोनस प्रमाण पूरा — {score}/10।',
    proof_in: 'आज का रैंक्ड प्रमाण पहले ही दर्ज है।',
    needs_witness: 'आज के प्रमाण को क्रूमेट के वाउच का इंतज़ार है।',
    rest: 'आराम का दिन — आराम कीजिए या बोनस अभ्यास कीजिए।',
    retry: 'आज के प्रमाण को एक और कोशिश चाहिए — दोबारा कोशिश कीजिए।',
    technical: 'आज के प्रमाण में दिक्कत आई — आगे क्या करें, देखिए।',
  },
  eventLabels: {
    teach_it: 'अभ्यास अपडेट',
    tricky_bit: 'मुश्किल हिस्सा',
    from_memory: 'याद से',
    remix: 'नए तरीके से',
    before_after: 'पहले और अब',
  },
  eventPrompts: {
    teach_it: 'ओली को बताइए आज आपने क्या किया और उसका एक उदाहरण दीजिए।',
    tricky_bit: 'ओली को बताइए क्या अभी भी मुश्किल लगता है और आगे क्या बदलेंगे।',
    from_memory: 'ओली आपसे पहले सीखी किसी बात पर सवाल पूछेगा।',
    remix: 'ओली को बताइए आज का विचार नई स्थिति में कैसे काम करता है।',
    before_after: 'ओली को बताइए अब आप क्या कर सकते हैं जो पहले नहीं कर सकते थे।',
  },
};

const MR: BriefLocale = {
  greeting: 'नमस्कार {name}!',
  dayEvent: 'सीझन {season}, दिवस {day} — {event}: {prompt}',
  dayEventShort: 'सीझन {season}, दिवस {day} — {event}.',
  skillOnly: 'आज {skill}.',
  skillFocus: 'आज {skill} — {focus}.',
  streak: '{n} दिवसांची सवय.',
  fresh: 'आज नवी सुरुवात.',
  states: {
    setup_crew: 'क्रूमध्ये सामील व्हा आणि सराव सुरू करा — माझ्याशी बोला.',
    setup_skill: 'चला मिळून तुमचे पहिले कौशल्य ठरवूया — माझ्याशी बोला.',
    ready: 'तुम्ही तयार आहात — आजचा सराव नोंदवा आणि मला सांगा.',
    continue_checkin: 'सराव नोंदला — आता मला छोटा पुरावा द्या.',
    bonus_in_progress: 'बोनस सराव नोंदला — आता मला छोटा पुरावा द्या.',
    awaiting_answer: 'माझा एक प्रश्न तुमच्या उत्तराची वाट पाहत आहे.',
    scored: 'आजचा पुरावा पूर्ण — {score}/10.',
    scored_bonus: 'बोनस पुरावा पूर्ण — {score}/10.',
    proof_in: 'आजचा क्रमांकित पुरावा आधीच नोंदलेला आहे.',
    needs_witness: 'आजच्या पुराव्याला क्रूमेटच्या वाउचची वाट आहे.',
    rest: 'विश्रांतीचा दिवस — विश्रांती घ्या किंवा बोनस सराव करा.',
    retry: 'आजच्या पुराव्याला अजून एक प्रयत्न हवा — पुन्हा प्रयत्न करा.',
    technical: 'आजच्या पुराव्यात अडचण आली — पुढे काय करायचे ते पहा.',
  },
  eventLabels: {
    teach_it: 'सराव अपडेट',
    tricky_bit: 'अवघड भाग',
    from_memory: 'स्मरणातून',
    remix: 'नव्या पद्धतीने',
    before_after: 'आधी आणि आता',
  },
  eventPrompts: {
    teach_it: 'ओलीला सांगा आज काय केले आणि त्याचे एक उदाहरण द्या.',
    tricky_bit: 'ओलीला सांगा अजून काय अवघड वाटते आणि पुढे काय बदल कराल.',
    from_memory: 'ओली आधी शिकलेल्या गोष्टीवर तुम्हाला प्रश्न विचारेल.',
    remix: 'ओलीला सांगा आजची कल्पना नव्या परिस्थितीत कशी काम करते.',
    before_after: 'ओलीला सांगा आता काय करू शकता जे आधी शकत नव्हते.',
  },
};

const BN: BriefLocale = {
  greeting: 'নমস্কার {name}!',
  dayEvent: 'সিজন {season}, দিন {day} — {event}: {prompt}',
  dayEventShort: 'সিজন {season}, দিন {day} — {event}।',
  skillOnly: 'আজ {skill}।',
  skillFocus: 'আজ {skill} — {focus}।',
  streak: '{n} দিনের ধারা।',
  fresh: 'আজ নতুন শুরু।',
  states: {
    setup_crew: 'একটি ক্রুতে যোগ দিন আর অনুশীলন শুরু করুন — আমার সঙ্গে কথা বলুন।',
    setup_skill: 'চলুন একসঙ্গে আপনার প্রথম দক্ষতা ঠিক করি — আমার সঙ্গে কথা বলুন।',
    ready: 'আপনি প্রস্তুত — আজকের অনুশীলন লিখুন আর আমাকে বলুন।',
    continue_checkin: 'অনুশীলন জমা হয়েছে — এখন আমাকে ছোট প্রমাণ দিন।',
    bonus_in_progress: 'বোনাস অনুশীলন জমা হয়েছে — এখন আমাকে ছোট প্রমাণ দিন।',
    awaiting_answer: 'আমার একটি প্রশ্ন আপনার উত্তরের অপেক্ষায় আছে।',
    scored: 'আজকের প্রমাণ সম্পূর্ণ — {score}/10।',
    scored_bonus: 'বোনাস প্রমাণ সম্পূর্ণ — {score}/10।',
    proof_in: 'আজকের র‍্যাঙ্কড প্রমাণ আগেই জমা আছে।',
    needs_witness: 'আজকের প্রমাণ ক্রুমেটের ভাউচের অপেক্ষায় আছে।',
    rest: 'বিশ্রামের দিন — বিশ্রাম নিন, বা বোনাস অনুশীলন করুন।',
    retry: 'আজকের প্রমাণের আরেকটি চেষ্টা দরকার — আবার চেষ্টা করুন।',
    technical: 'আজকের প্রমাণে সমস্যা হয়েছে — পরে কী করবেন দেখুন।',
  },
  eventLabels: {
    teach_it: 'অনুশীলন আপডেট',
    tricky_bit: 'কঠিন অংশ',
    from_memory: 'মনে থেকে',
    remix: 'নতুনভাবে',
    before_after: 'আগে ও এখন',
  },
  eventPrompts: {
    teach_it: 'অলিকে বলুন আজ কী করলেন এবং তার একটি উদাহরণ দিন।',
    tricky_bit: 'অলিকে বলুন কী এখনও কঠিন লাগে এবং পরে কী বদল করবেন।',
    from_memory: 'অলি আপনাকে আগে শেখা কিছু নিয়ে প্রশ্ন করবে।',
    remix: 'অলিকে বলুন আজকের ভাবনা নতুন পরিস্থিতিতে কীভাবে কাজ করে।',
    before_after: 'অলিকে বলুন এখন কী করতে পারেন যা আগে পারতেন না।',
  },
};

const GU: BriefLocale = {
  greeting: 'નમસ્તે {name}!',
  dayEvent: 'સીઝન {season}, દિવસ {day} — {event}: {prompt}',
  dayEventShort: 'સીઝન {season}, દિવસ {day} — {event}.',
  skillOnly: 'આજે {skill}.',
  skillFocus: 'આજે {skill} — {focus}.',
  streak: '{n} દિવસની લય.',
  fresh: 'આજે નવી શરૂઆત.',
  states: {
    setup_crew: 'ક્રૂમાં જોડાઓ અને પ્રેક્ટિસ શરૂ કરો — મારી સાથે વાત કરો.',
    setup_skill: 'ચાલો મળીને તમારું પહેલું કૌશલ્ય નક્કી કરીએ — મારી સાથે વાત કરો.',
    ready: 'તમે તૈયાર છો — આજની પ્રેક્ટિસ નોંધો અને મને કહો.',
    continue_checkin: 'પ્રેક્ટિસ નોંધાઈ — હવે મને ટૂંકો પુરાવો આપો.',
    bonus_in_progress: 'બોનસ પ્રેક્ટિસ નોંધાઈ — હવે મને ટૂંકો પુરાવો આપો.',
    awaiting_answer: 'મારો એક પ્રશ્ન તમારા જવાબની રાહ જુએ છે.',
    scored: 'આજનો પુરાવો પૂર્ણ — {score}/10.',
    scored_bonus: 'બોનસ પુરાવો પૂર્ણ — {score}/10.',
    proof_in: 'આજનો રેન્ક્ડ પુરાવો પહેલેથી નોંધાયેલો છે.',
    needs_witness: 'આજના પુરાવાને ક્રૂમેટના વાઉચની રાહ છે.',
    rest: 'આરામનો દિવસ — આરામ કરો, અથવા બોનસ પ્રેક્ટિસ કરો.',
    retry: 'આજના પુરાવાને બીજો પ્રયાસ જોઈએ — ફરી પ્રયાસ કરો.',
    technical: 'આજના પુરાવામાં અડચણ આવી — આગળ શું કરવું તે જુઓ.',
  },
  eventLabels: {
    teach_it: 'પ્રેક્ટિસ અપડેટ',
    tricky_bit: 'અઘરો ભાગ',
    from_memory: 'યાદથી',
    remix: 'નવી રીતે',
    before_after: 'પહેલાં અને હવે',
  },
  eventPrompts: {
    teach_it: 'ઓલીને કહો આજે શું કર્યું અને તેનું એક ઉદાહરણ આપો.',
    tricky_bit: 'ઓલીને કહો શું હજી અઘરું લાગે છે અને આગળ શું બદલશો.',
    from_memory: 'ઓલી તમને પહેલાં શીખેલી વાત પર પ્રશ્ન પૂછશે.',
    remix: 'ઓલીને કહો આજનો વિચાર નવી સ્થિતિમાં કેવી રીતે કામ કરે છે.',
    before_after: 'ઓલીને કહો હવે શું કરી શકો છો જે પહેલાં નહોતું આવડતું.',
  },
};

const KN: BriefLocale = {
  greeting: 'ನಮಸ್ಕಾರ {name}!',
  dayEvent: 'ಸೀಜನ್ {season}, ದಿನ {day} — {event}: {prompt}',
  dayEventShort: 'ಸೀಜನ್ {season}, ದಿನ {day} — {event}.',
  skillOnly: 'ಇಂದು {skill}.',
  skillFocus: 'ಇಂದು {skill} — {focus}.',
  streak: '{n} ದಿನಗಳ ಲಯ.',
  fresh: 'ಇಂದು ಹೊಸ ಆರಂಭ.',
  states: {
    setup_crew: 'ಕ್ರೂಗೆ ಸೇರಿ ಮತ್ತು ಅಭ್ಯಾಸ ಶುರುಮಾಡಿ — ನನ್ನೊಂದಿಗೆ ಮಾತನಾಡಿ.',
    setup_skill: 'ಬನ್ನಿ, ಒಟ್ಟಿಗೆ ನಿಮ್ಮ ಮೊದಲ ಕೌಶಲ ಆಯ್ಕೆ ಮಾಡೋಣ — ನನ್ನೊಂದಿಗೆ ಮಾತನಾಡಿ.',
    ready: 'ನೀವು ಸಿದ್ಧರಿದ್ದೀರಿ — ಇಂದಿನ ಅಭ್ಯಾಸ ದಾಖಲಿಸಿ ನನಗೆ ಹೇಳಿ.',
    continue_checkin: 'ಅಭ್ಯಾಸ ದಾಖಲಾಗಿದೆ — ಈಗ ನನಗೆ ಸಣ್ಣ ಸಾಕ್ಷ್ಯ ಕೊಡಿ.',
    bonus_in_progress: 'ಬೋನಸ್ ಅಭ್ಯಾಸ ದಾಖಲಾಗಿದೆ — ಈಗ ನನಗೆ ಸಣ್ಣ ಸಾಕ್ಷ್ಯ ಕೊಡಿ.',
    awaiting_answer: 'ನನ್ನ ಒಂದು ಪ್ರಶ್ನೆ ನಿಮ್ಮ ಉತ್ತರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದೆ.',
    scored: 'ಇಂದಿನ ಸಾಕ್ಷ್ಯ ಪೂರ್ಣ — {score}/10.',
    scored_bonus: 'ಬೋನಸ್ ಸಾಕ್ಷ್ಯ ಪೂರ್ಣ — {score}/10.',
    proof_in: 'ಇಂದಿನ ರ‍್ಯಾಂಕ್ ಸಾಕ್ಷ್ಯ ಈಗಾಗಲೇ ದಾಖಲಾಗಿದೆ.',
    needs_witness: 'ಇಂದಿನ ಸಾಕ್ಷ್ಯಕ್ಕೆ ಕ್ರೂಮೇಟ್‌ನ ವೌಚ್ ಬೇಕಿದೆ.',
    rest: 'ವಿಶ್ರಾಂತಿ ದಿನ — ವಿಶ್ರಾಂತಿ ತೆಗೆದುಕೊಳ್ಳಿ ಅಥವಾ ಬೋನಸ್ ಅಭ್ಯಾಸ ಮಾಡಿ.',
    retry: 'ಇಂದಿನ ಸಾಕ್ಷ್ಯಕ್ಕೆ ಇನ್ನೊಂದು ಪ್ರಯತ್ನ ಬೇಕು — ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    technical: 'ಇಂದಿನ ಸಾಕ್ಷ್ಯದಲ್ಲಿ ತೊಂದರೆಯಾಗಿದೆ — ಮುಂದೆ ಏನು ಮಾಡಬೇಕು ನೋಡಿ.',
  },
  eventLabels: {
    teach_it: 'ಅಭ್ಯಾಸ ಅಪ್‌ಡೇಟ್',
    tricky_bit: 'ಕಷ್ಟದ ಭಾಗ',
    from_memory: 'ನೆನಪಿನಿಂದ',
    remix: 'ಹೊಸ ರೀತಿಯಲ್ಲಿ',
    before_after: 'ಮೊದಲು ಮತ್ತು ಈಗ',
  },
  eventPrompts: {
    teach_it: 'ಇಂದು ಏನು ಮಾಡಿದಿರಿ ಮತ್ತು ಒಂದು ಉದಾಹರಣೆ ಒಲ್ಲಿ ಗೆ ಹೇಳಿ.',
    tricky_bit: 'ಇನ್ನೂ ಏನು ಕಷ್ಟ ಅನಿಸುತ್ತದೆ ಮತ್ತು ಮುಂದೆ ಏನು ಬದಲಿಸುತ್ತೀರಿ ಒಲ್ಲಿ ಗೆ ಹೇಳಿ.',
    from_memory: 'ಮೊದಲು ಕಲಿತ ವಿಷಯದ ಬಗ್ಗೆ ಒಲ್ಲಿ ನಿಮ್ಮನ್ನು ಪ್ರಶ್ನೆ ಮಾಡುತ್ತಾನೆ.',
    remix: 'ಇಂದಿನ ಕಲ್ಪನೆ ಹೊಸ ಸಂದರ್ಭದಲ್ಲಿ ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ ಎಂದು ಒಲ್ಲಿ ಗೆ ಹೇಳಿ.',
    before_after: 'ಮೊದಲು ಸಾಧ್ಯವಾಗದಿದ್ದ ಏನನ್ನು ಈಗ ಮಾಡಬಲ್ಲಿರಿ ಎಂದು ಒಲ್ಲಿ ಗೆ ಹೇಳಿ.',
  },
};

const ML: BriefLocale = {
  greeting: 'നമസ്കാരം {name}!',
  dayEvent: 'സീസൺ {season}, ദിവസം {day} — {event}: {prompt}',
  dayEventShort: 'സീസൺ {season}, ദിവസം {day} — {event}.',
  skillOnly: 'ഇന്ന് {skill}.',
  skillFocus: 'ഇന്ന് {skill} — {focus}.',
  streak: '{n} ദിവസത്തെ തുടർച്ച.',
  fresh: 'ഇന്ന് പുതിയ തുടക്കം.',
  states: {
    setup_crew: 'ഒരു ക്രൂവിൽ ചേരുക, പരിശീലനം തുടങ്ങുക — എന്നോട് സംസാരിക്കുക.',
    setup_skill: 'നമുക്ക് ഒരുമിച്ച് നിങ്ങളുടെ ആദ്യ കഴിവ് തിരഞ്ഞെടുക്കാം — എന്നോട് സംസാരിക്കുക.',
    ready: 'നിങ്ങൾ തയ്യാറാണ് — ഇന്നത്തെ പരിശീലനം രേഖപ്പെടുത്തി എന്നോട് പറയുക.',
    continue_checkin: 'പരിശീലനം രേഖപ്പെടുത്തി — ഇനി എനിക്ക് ചെറിയ തെളിവ് തരിക.',
    bonus_in_progress: 'ബോണസ് പരിശീലനം രേഖപ്പെടുത്തി — ഇനി എനിക്ക് ചെറിയ തെളിവ് തരിക.',
    awaiting_answer: 'എന്റെ ഒരു ചോദ്യം നിങ്ങളുടെ ഉത്തരത്തിനായി കാത്തിരിക്കുന്നു.',
    scored: 'ഇന്നത്തെ തെളിവ് പൂർത്തിയായി — {score}/10.',
    scored_bonus: 'ബോണസ് തെളിവ് പൂർത്തിയായി — {score}/10.',
    proof_in: 'ഇന്നത്തെ റാങ്ക്ഡ് തെളിവ് ഇതിനകം രേഖപ്പെടുത്തിയിട്ടുണ്ട്.',
    needs_witness: 'ഇന്നത്തെ തെളിവിന് ക്രൂമേറ്റിന്റെ വൗച്ച് കാത്തിരിക്കുന്നു.',
    rest: 'വിശ്രമ ദിവസം — വിശ്രമിക്കുക, അല്ലെങ്കിൽ ബോണസ് പരിശീലനം ചെയ്യുക.',
    retry: 'ഇന്നത്തെ തെളിവിന് ഒരു ശ്രമം കൂടി വേണം — വീണ്ടും ശ്രമിക്കുക.',
    technical: 'ഇന്നത്തെ തെളിവിൽ തടസ്സം — അടുത്തതായി എന്ത് ചെയ്യണമെന്ന് നോക്കുക.',
  },
  eventLabels: {
    teach_it: 'പരിശീലന അപ്ഡേറ്റ്',
    tricky_bit: 'ബുദ്ധിമുട്ടുള്ള ഭാഗം',
    from_memory: 'ഓർമ്മയിൽ നിന്ന്',
    remix: 'പുതിയ രീതിയിൽ',
    before_after: 'അന്നും ഇന്നും',
  },
  eventPrompts: {
    teach_it: 'ഇന്ന് എന്ത് ചെയ്തുവെന്നും ഒരു ഉദാഹരണവും ഒള്ളിയോട് പറയുക.',
    tricky_bit: 'ഇപ്പോഴും എന്താണ് ബുദ്ധിമുട്ടെന്നും അടുത്തതായി എന്ത് മാറ്റുമെന്നും ഒള്ളിയോട് പറയുക.',
    from_memory: 'മുമ്പ് പഠിച്ച ഒരു കാര്യത്തെക്കുറിച്ച് ഒള്ളി നിങ്ങളോട് ചോദിക്കും.',
    remix: 'ഇന്നത്തെ ആശയം പുതിയ സാഹചര്യത്തിൽ എങ്ങനെ പ്രവർത്തിക്കുമെന്ന് ഒള്ളിയോട് പറയുക.',
    before_after: 'മുമ്പ് കഴിയാതിരുന്ന എന്താണ് ഇപ്പോൾ ചെയ്യാൻ കഴിയുന്നതെന്ന് ഒള്ളിയോട് പറയുക.',
  },
};

const OD: BriefLocale = {
  greeting: 'ନମସ୍କାର {name}!',
  dayEvent: 'ସିଜନ {season}, ଦିନ {day} — {event}: {prompt}',
  dayEventShort: 'ସିଜନ {season}, ଦିନ {day} — {event}.',
  skillOnly: 'ଆଜି {skill}.',
  skillFocus: 'ଆଜି {skill} — {focus}.',
  streak: '{n} ଦିନର ଧାରା.',
  fresh: 'ଆଜି ନୂଆ ଆରମ୍ଭ.',
  states: {
    setup_crew: 'ଏକ କ୍ରୁରେ ଯୋଗ ଦିଅନ୍ତୁ ଓ ଅଭ୍ୟାସ ଆରମ୍ଭ କରନ୍ତୁ — ମୋ ସହ କଥା ହୁଅନ୍ତୁ.',
    setup_skill: 'ଆସନ୍ତୁ ମିଶି ଆପଣଙ୍କ ପ୍ରଥମ ଦକ୍ଷତା ବାଛିବା — ମୋ ସହ କଥା ହୁଅନ୍ତୁ.',
    ready: 'ଆପଣ ପ୍ରସ୍ତୁତ — ଆଜିର ଅଭ୍ୟାସ ଲେଖନ୍ତୁ ଓ ମୋତେ କୁହନ୍ତୁ.',
    continue_checkin: 'ଅଭ୍ୟାସ ଲେଖା ହେଲା — ଏବେ ମୋତେ ଛୋଟ ପ୍ରମାଣ ଦିଅନ୍ତୁ.',
    bonus_in_progress: 'ବୋନସ ଅଭ୍ୟାସ ଲେଖା ହେଲା — ଏବେ ମୋତେ ଛୋଟ ପ୍ରମାଣ ଦିଅନ୍ତୁ.',
    awaiting_answer: 'ମୋର ଏକ ପ୍ରଶ୍ନ ଆପଣଙ୍କ ଉତ୍ତର ଅପେକ୍ଷାରେ ଅଛି.',
    scored: 'ଆଜିର ପ୍ରମାଣ ସମ୍ପୂର୍ଣ୍ଣ — {score}/10.',
    scored_bonus: 'ବୋନସ ପ୍ରମାଣ ସମ୍ପୂର୍ଣ୍ଣ — {score}/10.',
    proof_in: 'ଆଜିର ର୍ୟାଙ୍କଡ ପ୍ରମାଣ ପୂର୍ବରୁ ଲେଖା ହୋଇଛି.',
    needs_witness: 'ଆଜିର ପ୍ରମାଣ କ୍ରୁମେଟର ଭାଉଚ ଅପେକ୍ଷାରେ ଅଛି.',
    rest: 'ବିଶ୍ରାମ ଦିନ — ବିଶ୍ରାମ କରନ୍ତୁ କିମ୍ବା ବୋନସ ଅଭ୍ୟାସ କରନ୍ତୁ.',
    retry: 'ଆଜିର ପ୍ରମାଣକୁ ଆଉ ଏକ ଚେଷ୍ଟା ଦରକାର — ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ.',
    technical: 'ଆଜିର ପ୍ରମାଣରେ ସମସ୍ୟା — ଆଗକୁ କଣ କରିବେ ଦେଖନ୍ତୁ.',
  },
  eventLabels: {
    teach_it: 'ଅଭ୍ୟାସ ଅପଡେଟ',
    tricky_bit: 'କଠିନ ଅଂଶ',
    from_memory: 'ମନେରୁ',
    remix: 'ନୂଆ ଉପାୟରେ',
    before_after: 'ପୂର୍ବେ ଓ ଏବେ',
  },
  eventPrompts: {
    teach_it: 'ଆଜି କଣ କଲେ ଓ ଏକ ଉଦାହରଣ ଓଲିକୁ କୁହନ୍ତୁ.',
    tricky_bit: 'କଣ ଏବେ ବି କଠିନ ଲାଗେ ଓ ଆଗକୁ କଣ ବଦଳାଇବେ ଓଲିକୁ କୁହନ୍ତୁ.',
    from_memory: 'ପୂର୍ବେ ଶିଖିଥିବା କଥା ବିଷୟରେ ଓଲି ଆପଣଙ୍କୁ ପ୍ରଶ୍ନ ପଚାରିବ.',
    remix: 'ଆଜିର ଧାରଣା ନୂଆ ପରିସ୍ଥିତିରେ କେମିତି କାମ କରେ ଓଲିକୁ କୁହନ୍ତୁ.',
    before_after: 'ପୂର୍ବେ ଯାହା ପାରୁନଥିଲେ ଏବେ ତାହା କରିପାରୁଛନ୍ତି, ଓଲିକୁ କୁହନ୍ତୁ.',
  },
};

const PA: BriefLocale = {
  greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {name}!',
  dayEvent: 'ਸੀਜ਼ਨ {season}, ਦਿਨ {day} — {event}: {prompt}',
  dayEventShort: 'ਸੀਜ਼ਨ {season}, ਦਿਨ {day} — {event}.',
  skillOnly: 'ਅੱਜ {skill}.',
  skillFocus: 'ਅੱਜ {skill} — {focus}.',
  streak: '{n} ਦਿਨਾਂ ਦੀ ਲੈਅ.',
  fresh: 'ਅੱਜ ਨਵੀਂ ਸ਼ੁਰੂਆਤ.',
  states: {
    setup_crew: 'ਕ੍ਰੂ ਵਿੱਚ ਸ਼ਾਮਲ ਹੋਵੋ ਅਤੇ ਅਭਿਆਸ ਸ਼ੁਰੂ ਕਰੋ — ਮੇਰੇ ਨਾਲ ਗੱਲ ਕਰੋ.',
    setup_skill: 'ਆਓ ਮਿਲ ਕੇ ਤੁਹਾਡਾ ਪਹਿਲਾ ਹੁਨਰ ਚੁਣੀਏ — ਮੇਰੇ ਨਾਲ ਗੱਲ ਕਰੋ.',
    ready: 'ਤੁਸੀਂ ਤਿਆਰ ਹੋ — ਅੱਜ ਦਾ ਅਭਿਆਸ ਲਿਖੋ ਅਤੇ ਮੈਨੂੰ ਦੱਸੋ.',
    continue_checkin: 'ਅਭਿਆਸ ਲਿਖਿਆ ਗਿਆ — ਹੁਣ ਮੈਨੂੰ ਛੋਟਾ ਸਬੂਤ ਦਿਓ.',
    bonus_in_progress: 'ਬੋਨਸ ਅਭਿਆਸ ਲਿਖਿਆ ਗਿਆ — ਹੁਣ ਮੈਨੂੰ ਛੋਟਾ ਸਬੂਤ ਦਿਓ.',
    awaiting_answer: 'ਮੇਰਾ ਇੱਕ ਸਵਾਲ ਤੁਹਾਡੇ ਜਵਾਬ ਦੀ ਉਡੀਕ ਵਿੱਚ ਹੈ.',
    scored: 'ਅੱਜ ਦਾ ਸਬੂਤ ਪੂਰਾ — {score}/10.',
    scored_bonus: 'ਬੋਨਸ ਸਬੂਤ ਪੂਰਾ — {score}/10.',
    proof_in: 'ਅੱਜ ਦਾ ਰੈਂਕਡ ਸਬੂਤ ਪਹਿਲਾਂ ਹੀ ਦਰਜ ਹੈ.',
    needs_witness: 'ਅੱਜ ਦੇ ਸਬੂਤ ਨੂੰ ਕ੍ਰੂਮੇਟ ਦੇ ਵਾਊਚ ਦੀ ਉਡੀਕ ਹੈ.',
    rest: 'ਆਰਾਮ ਦਾ ਦਿਨ — ਆਰਾਮ ਕਰੋ, ਜਾਂ ਬੋਨਸ ਅਭਿਆਸ ਕਰੋ.',
    retry: 'ਅੱਜ ਦੇ ਸਬੂਤ ਨੂੰ ਇੱਕ ਹੋਰ ਕੋਸ਼ਿਸ਼ ਚਾਹੀਦੀ ਹੈ — ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ.',
    technical: 'ਅੱਜ ਦੇ ਸਬੂਤ ਵਿੱਚ ਰੁਕਾਵਟ ਆਈ — ਅੱਗੇ ਕੀ ਕਰਨਾ ਹੈ ਵੇਖੋ.',
  },
  eventLabels: {
    teach_it: 'ਅਭਿਆਸ ਅੱਪਡੇਟ',
    tricky_bit: 'ਔਖਾ ਹਿੱਸਾ',
    from_memory: 'ਯਾਦ ਤੋਂ',
    remix: 'ਨਵੇਂ ਢੰਗ ਨਾਲ',
    before_after: 'ਪਹਿਲਾਂ ਅਤੇ ਹੁਣ',
  },
  eventPrompts: {
    teach_it: 'ਓਲੀ ਨੂੰ ਦੱਸੋ ਅੱਜ ਕੀ ਕੀਤਾ ਅਤੇ ਇੱਕ ਉਦਾਹਰਨ ਦਿਓ.',
    tricky_bit: 'ਓਲੀ ਨੂੰ ਦੱਸੋ ਕੀ ਅਜੇ ਵੀ ਔਖਾ ਲੱਗਦਾ ਹੈ ਅਤੇ ਅੱਗੇ ਕੀ ਬਦਲੋਗੇ.',
    from_memory: 'ਓਲੀ ਤੁਹਾਡੇ ਤੋਂ ਪਹਿਲਾਂ ਸਿੱਖੀ ਗੱਲ ਬਾਰੇ ਸਵਾਲ ਪੁੱਛੇਗਾ.',
    remix: 'ਓਲੀ ਨੂੰ ਦੱਸੋ ਅੱਜ ਦਾ ਵਿਚਾਰ ਨਵੀਂ ਸਥਿਤੀ ਵਿੱਚ ਕਿਵੇਂ ਕੰਮ ਕਰਦਾ ਹੈ.',
    before_after: 'ਓਲੀ ਨੂੰ ਦੱਸੋ ਹੁਣ ਕੀ ਕਰ ਸਕਦੇ ਹੋ ਜੋ ਪਹਿਲਾਂ ਨਹੀਂ ਸੀ ਕਰ ਸਕਦੇ.',
  },
};

const TA: BriefLocale = {
  greeting: 'வணக்கம் {name}!',
  dayEvent: 'சீசன் {season}, நாள் {day} — {event}: {prompt}',
  dayEventShort: 'சீசன் {season}, நாள் {day} — {event}.',
  skillOnly: 'இன்று {skill}.',
  skillFocus: 'இன்று {skill} — {focus}.',
  streak: '{n} நாள் தொடர்.',
  fresh: 'இன்று புதிய தொடக்கம்.',
  states: {
    setup_crew: 'ஒரு க்ரூவில் சேர்ந்து பயிற்சியைத் தொடங்குங்கள் — என்னிடம் பேசுங்கள்.',
    setup_skill: 'வாருங்கள், உங்கள் முதல் திறனை ஒன்றாகத் தேர்ந்தெடுப்போம் — என்னிடம் பேசுங்கள்.',
    ready: 'நீங்கள் தயார் — இன்றைய பயிற்சியைப் பதிவு செய்து என்னிடம் சொல்லுங்கள்.',
    continue_checkin: 'பயிற்சி பதிவானது — இப்போது எனக்கு சிறிய சான்று தாருங்கள்.',
    bonus_in_progress: 'போனஸ் பயிற்சி பதிவானது — இப்போது எனக்கு சிறிய சான்று தாருங்கள்.',
    awaiting_answer: 'என் ஒரு கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது.',
    scored: 'இன்றைய சான்று முடிந்தது — {score}/10.',
    scored_bonus: 'போனஸ் சான்று முடிந்தது — {score}/10.',
    proof_in: 'இன்றைய தரவரிசை சான்று ஏற்கனவே பதிவாகியுள்ளது.',
    needs_witness: 'இன்றைய சான்றுக்கு க்ரூமேட்டின் வவுச் தேவை.',
    rest: 'ஓய்வு நாள் — ஓய்வெடுங்கள், அல்லது போனஸ் பயிற்சி செய்யுங்கள்.',
    retry: 'இன்றைய சான்றுக்கு இன்னொரு முயற்சி தேவை — மீண்டும் முயற்சிக்கவும்.',
    technical: 'இன்றைய சான்றில் சிக்கல் — அடுத்து என்ன செய்வது என்று பாருங்கள்.',
  },
  eventLabels: {
    teach_it: 'பயிற்சி புதுப்பிப்பு',
    tricky_bit: 'கடினமான பகுதி',
    from_memory: 'நினைவிலிருந்து',
    remix: 'வேறு வழியில்',
    before_after: 'முன்பும் இப்போதும்',
  },
  eventPrompts: {
    teach_it: 'இன்று என்ன செய்தீர்கள், அதற்கு ஒரு உதாரணம் சொல்லுங்கள் — ஆலிக்குச் சொல்லுங்கள்.',
    tricky_bit: 'இன்னும் எது கடினமாக உள்ளது, அடுத்து என்ன மாற்றுவீர்கள் என்று ஆலிக்குச் சொல்லுங்கள்.',
    from_memory: 'முன்பு கற்ற ஒன்றைப் பற்றி ஆலி உங்களிடம் கேள்வி கேட்பார்.',
    remix: 'இன்றைய கருத்து புதிய சூழலில் எப்படி வேலை செய்கிறது என்று ஆலிக்குச் சொல்லுங்கள்.',
    before_after: 'முன்பு செய்ய முடியாததை இப்போது என்ன செய்ய முடிகிறது என்று ஆலிக்குச் சொல்லுங்கள்.',
  },
};

const TE: BriefLocale = {
  greeting: 'నమస్తే {name}!',
  dayEvent: 'సీజన్ {season}, రోజు {day} — {event}: {prompt}',
  dayEventShort: 'సీజన్ {season}, రోజు {day} — {event}.',
  skillOnly: 'ఈరోజు {skill}.',
  skillFocus: 'ఈరోజు {skill} — {focus}.',
  streak: '{n} రోజుల వరుస.',
  fresh: 'ఈరోజు కొత్త ప్రారంభం.',
  states: {
    setup_crew: 'ఒక క్రూలో చేరి సాధన ప్రారంభించండి — నాతో మాట్లాడండి.',
    setup_skill: 'రండి, మీ మొదటి నైపుణ్యాన్ని కలిసి ఎంచుకుందాం — నాతో మాట్లాడండి.',
    ready: 'మీరు సిద్ధంగా ఉన్నారు — ఈరోజు సాధనను నమోదు చేసి నాకు చెప్పండి.',
    continue_checkin: 'సాధన నమోదైంది — ఇప్పుడు నాకు చిన్న రుజువు ఇవ్వండి.',
    bonus_in_progress: 'బోనస్ సాధన నమోదైంది — ఇప్పుడు నాకు చిన్న రుజువు ఇవ్వండి.',
    awaiting_answer: 'నా ఒక ప్రశ్న మీ సమాధానం కోసం ఎదురుచూస్తోంది.',
    scored: 'ఈరోజు రుజువు పూర్తయింది — {score}/10.',
    scored_bonus: 'బోనస్ రుజువు పూర్తయింది — {score}/10.',
    proof_in: 'ఈరోజు ర్యాంక్డ్ రుజువు ఇప్పటికే నమోదైంది.',
    needs_witness: 'ఈరోజు రుజువుకు క్రూమేట్ వౌచ్ కావాలి.',
    rest: 'విశ్రాంతి రోజు — విశ్రాంతి తీసుకోండి, లేదా బోనస్ సాధన చేయండి.',
    retry: 'ఈరోజు రుజువుకు మరో ప్రయత్నం కావాలి — మళ్లీ ప్రయత్నించండి.',
    technical: 'ఈరోజు రుజువులో సమస్య — తర్వాత ఏమి చేయాలో చూడండి.',
  },
  eventLabels: {
    teach_it: 'సాధన అప్‌డేట్',
    tricky_bit: 'కష్టమైన భాగం',
    from_memory: 'జ్ఞాపకం నుంచి',
    remix: 'కొత్త విధంగా',
    before_after: 'ముందు మరియు ఇప్పుడు',
  },
  eventPrompts: {
    teach_it: 'ఈరోజు ఏమి చేశారో, దానికి ఒక ఉదాహరణ ఒల్లీకి చెప్పండి.',
    tricky_bit: 'ఇంకా ఏమి కష్టంగా ఉందో, తర్వాత ఏమి మారుస్తారో ఒల్లీకి చెప్పండి.',
    from_memory: 'ముందు నేర్చుకున్న దాని గురించి ఒల్లీ మిమ్మల్ని ప్రశ్నిస్తాడు.',
    remix: 'ఈరోజు ఆలోచన కొత్త పరిస్థితిలో ఎలా పనిచేస్తుందో ఒల్లీకి చెప్పండి.',
    before_after: 'ముందు చేయలేనిది ఇప్పుడు ఏమి చేయగలరో ఒల్లీకి చెప్పండి.',
  },
};

const NATIVE_LOCALES: Record<Exclude<OllieLang, 'en-IN'>, BriefLocale> = {
  'hi-IN': HI,
  'bn-IN': BN,
  'gu-IN': GU,
  'kn-IN': KN,
  'ml-IN': ML,
  'mr-IN': MR,
  'od-IN': OD,
  'pa-IN': PA,
  'ta-IN': TA,
  'te-IN': TE,
};

/* ------------------------------------------------------------------ */
/* Composition                                                          */
/* ------------------------------------------------------------------ */

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => String(vars[key] ?? ''));
}

function charLength(value: string): number {
  return Array.from(value).length;
}

/** Collapse whitespace and clip to `max` code points at a word boundary (appends `…` when clipped). */
export function clipBriefText(value: string | null | undefined, max: number): string {
  const collapsed = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!collapsed || max <= 0) return '';
  const chars = Array.from(collapsed);
  if (chars.length <= max) return collapsed;
  const budget = Math.max(1, max - 1);
  const slice = chars.slice(0, budget).join('');
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(budget * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

function renderLocale(locale: BriefLocale, input: OllieBriefInput): string {
  const name = clipBriefText(input.displayName, 24) || 'there';
  const skill = clipBriefText(input.skillName, 28);
  /* Keep the whole can-do statement when it fits (drop/shorten the event prompt first); only
     clip the focus itself when even an otherwise-minimal brief would overflow 220 chars. */
  const focusSource = String(input.focus ?? '').replace(/\s+/g, ' ').trim();
  /* Every locale template adds its own sentence punctuation after {focus}. Trim the focus's
     trailing . ! ? … । for the sentence copy only so we never produce "parts.." or "day..";
     input.focus itself stays verbatim for callers/UI. */
  const focusCopySource = focusSource.replace(/[\s.!?…।]+$/u, '') || focusSource;
  const score =
    typeof input.proofScore === 'number' && Number.isFinite(input.proofScore)
      ? String(Math.round(input.proofScore * 10) / 10)
      : '';
  const eventLabel = locale.eventLabels[input.event];
  const eventPrompt = locale.eventPrompts[input.event];
  const stateLine = clipBriefText(fill(locale.states[input.state], { score: score || '—' }), 140);
  const streakLine = input.streak > 0 ? fill(locale.streak, { n: Math.floor(input.streak) }) : locale.fresh;
  const baseVars = { season: input.seasonNo, day: input.seasonDay, event: eventLabel };

  const hasFocus = Boolean(skill && focusSource);
  const build = (options: {
    promptMax: number;
    withFocus: boolean;
    nameMax?: number;
    skillMax?: number;
    focusMax?: number;
  }): string => {
    const greeting = fill(locale.greeting, { name: clipBriefText(name, options.nameMax ?? 24) });
    const prompt = options.promptMax > 0 ? clipBriefText(eventPrompt, options.promptMax) : '';
    const dayPart = prompt
      ? fill(locale.dayEvent, { ...baseVars, prompt })
      : fill(locale.dayEventShort, baseVars);
    const skillName = clipBriefText(skill, options.skillMax ?? 28);
    const focus = focusCopySource ? clipBriefText(focusCopySource, options.focusMax ?? 120) : '';
    const skillPart = skillName
      ? options.withFocus && focus
        ? fill(locale.skillFocus, { skill: skillName, focus })
        : fill(locale.skillOnly, { skill: skillName })
      : '';
    return [greeting, dayPart, skillPart, streakLine, stateLine]
      .filter(Boolean)
      .join(' ')
      .replace(/…\./g, '…');
  };

  // Keep the full focus clause ahead of prompt length: shorten or drop the prompt before
  // shortening focus, and only shorten focus at 120 → 64 → 40 code points when unavoidable.
  const candidates = [
    build({ promptMax: 90, withFocus: hasFocus, focusMax: 120 }),
    build({ promptMax: 44, withFocus: hasFocus, focusMax: 120 }),
    build({ promptMax: 0, withFocus: hasFocus, focusMax: 120 }),
    build({ promptMax: 90, withFocus: hasFocus, focusMax: 64 }),
    build({ promptMax: 44, withFocus: hasFocus, focusMax: 64 }),
    build({ promptMax: 0, withFocus: hasFocus, focusMax: 64 }),
    build({ promptMax: 90, withFocus: hasFocus, focusMax: 40 }),
    build({ promptMax: 44, withFocus: hasFocus, focusMax: 40 }),
    build({ promptMax: 0, withFocus: hasFocus, focusMax: 40 }),
    build({ promptMax: 90, withFocus: false }),
    build({ promptMax: 44, withFocus: false }),
    build({ promptMax: 0, withFocus: false }),
    build({ promptMax: 0, withFocus: false, nameMax: 14, skillMax: 16 }),
  ];
  for (const candidate of candidates) {
    if (charLength(candidate) <= OLLIE_BRIEF_MAX_CHARS) return candidate;
  }
  return clipBriefText(candidates[candidates.length - 1], OLLIE_BRIEF_MAX_CHARS);
}

/**
 * Build the deterministic daily brief copy for a learner. Same input → identical output.
 * English `text` is always present; `textNative` is added for the 10 Indic Ollie languages.
 */
export function buildOllieBriefCopy(input: OllieBriefInput): OllieBriefCopy {
  const text = renderLocale(EN, input);
  if (input.language === 'en-IN') {
    return { text, languageCode: 'en-IN' };
  }
  const locale = NATIVE_LOCALES[input.language];
  if (!locale) {
    return { text, languageCode: 'en-IN' };
  }
  const textNative = renderLocale(locale, input);
  return { text, textNative, languageCode: input.language };
}
