import { Book, Chapter } from '../types/publishing';

export type SupportedVoiceLang =
  | 'pt-BR'
  | 'en-US'
  | 'fr-FR'
  | 'es-ES'
  | 'ja-JP'
  | 'ko-KR'
  | 'ru-RU';

export interface VoiceLangMeta {
  code: SupportedVoiceLang;
  prefix: string;
  label: string;
  samplePhrase: string;
}

export const SUPPORTED_VOICE_LANGS: VoiceLangMeta[] = [
  {
    code: 'pt-BR',
    prefix: 'pt',
    label: 'Português',
    samplePhrase: 'Olá! Esta é uma prévia gratuita da narração contínua sem cortes.',
  },
  {
    code: 'en-US',
    prefix: 'en',
    label: 'Inglês',
    samplePhrase: 'Hello! This is a free preview of continuous audiobook narration.',
  },
  {
    code: 'fr-FR',
    prefix: 'fr',
    label: 'Francês',
    samplePhrase: 'Bonjour ! Voici un aperçu gratuit de la narration continue du livre.',
  },
  {
    code: 'es-ES',
    prefix: 'es',
    label: 'Espanhol',
    samplePhrase: '¡Hola! Esta es una vista previa gratuita de la narración continua.',
  },
  {
    code: 'ja-JP',
    prefix: 'ja',
    label: 'Japonês',
    samplePhrase: 'こんにちは。これは無料で途切れないオーディオブック朗読の試聴です。',
  },
  {
    code: 'ko-KR',
    prefix: 'ko',
    label: 'Coreano',
    samplePhrase: '안녕하세요! 끊김 없는 무료 오디오북 낭독 미리듣기입니다.',
  },
  {
    code: 'ru-RU',
    prefix: 'ru',
    label: 'Russo',
    samplePhrase: 'Привет! Это бесплатный предварительный просмотр непрерывного чтения аудиокниги.',
  },
];

export interface RankedVoice {
  voice: SpeechSynthesisVoice;
  uri: string;
  name: string;
  lang: string;
  langPrefix: string;
  score: number;
  tierLabel: 'Neural / Alta nitidez' | 'Google (Online)' | 'Sistema (básica)' | 'Padrão';
}

export interface FreeNeuralVoice {
  id: string;
  label: string;
  gender: 'Feminina' | 'Masculina';
  locale: string;
  langs: SupportedVoiceLang[];
  style: string;
}

export const FREE_NEURAL_VOICES: FreeNeuralVoice[] = [
  // Português (Brasil / Portugal)
  { id: 'pt-BR-FranciscaNeural', label: 'Francisca Neural', gender: 'Feminina', locale: 'pt-BR', langs: ['pt-BR'], style: 'Natural e expressiva (Brasil)' },
  { id: 'pt-PT-DuarteNeural', label: 'Duarte Neural', gender: 'Masculina', locale: 'pt-PT', langs: ['pt-BR'], style: 'Narrativa e estável (Portugal)' },
  { id: 'pt-BR-AntonioNeural', label: 'Antônio Neural', gender: 'Masculina', locale: 'pt-BR', langs: ['pt-BR'], style: 'Grave e narrativa (Brasil)' },
  // Inglês
  { id: 'en-US-AriaNeural', label: 'Aria Neural', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Natural' },
  { id: 'en-US-JennyNeural', label: 'Jenny Neural', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Amigável e clara' },
  { id: 'en-US-GuyNeural', label: 'Guy Neural', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Narração profissional' },
  { id: 'en-US-ChristopherNeural', label: 'Christopher Neural', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Profunda e clássica' },
  { id: 'en-US-BrianMultilingualNeural', label: 'Brian Multilíngue', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Equilibrada e estável · Multilíngue' },
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma Multilíngue', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Clara e suave · Multilíngue' },
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava Multilíngue', gender: 'Feminina', locale: 'en-US', langs: ['en-US'], style: 'Ultra natural · Multilíngue' },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew Multilíngue', gender: 'Masculina', locale: 'en-US', langs: ['en-US'], style: 'Quente e envolvente · Multilíngue' },
  // Francês
  { id: 'fr-FR-YvetteNeural', label: 'Yvette Neural', gender: 'Feminina', locale: 'fr-FR', langs: ['fr-FR'], style: 'Expressiva (França)' },
  { id: 'fr-FR-YvesNeural', label: 'Yves Neural', gender: 'Masculina', locale: 'fr-FR', langs: ['fr-FR'], style: 'Narrativa (França)' },
  { id: 'fr-CA-SylvieNeural', label: 'Sylvie Neural', gender: 'Feminina', locale: 'fr-CA', langs: ['fr-FR'], style: 'Natural (Canadá)' },
  { id: 'fr-CA-AntoineNeural', label: 'Antoine Neural', gender: 'Masculina', locale: 'fr-CA', langs: ['fr-FR'], style: 'Calma (Canadá)' },
  // Espanhol
  { id: 'es-ES-ElviraNeural', label: 'Elvira Neural', gender: 'Feminina', locale: 'es-ES', langs: ['es-ES'], style: 'Natural (Espanha)' },
  { id: 'es-ES-AlvaroNeural', label: 'Álvaro Neural', gender: 'Masculina', locale: 'es-ES', langs: ['es-ES'], style: 'Narrativa (Espanha)' },
  { id: 'es-ES-XimenaNeural', label: 'Ximena Neural', gender: 'Feminina', locale: 'es-ES', langs: ['es-ES'], style: 'Suave (Espanha)' },
  { id: 'es-MX-DaliaNeural', label: 'Dalia Neural', gender: 'Feminina', locale: 'es-MX', langs: ['es-ES'], style: 'Expressiva (México)' },
  { id: 'es-MX-JorgeNeural', label: 'Jorge Neural', gender: 'Masculina', locale: 'es-MX', langs: ['es-ES'], style: 'Profunda (México)' },
  // Japonês
  { id: 'ja-JP-NanamiNeural', label: 'Nanami Neural', gender: 'Feminina', locale: 'ja-JP', langs: ['ja-JP'], style: 'Natural' },
  { id: 'ja-JP-KeitaNeural', label: 'Keita Neural', gender: 'Masculina', locale: 'ja-JP', langs: ['ja-JP'], style: 'Narrativa' },
  // Coreano
  { id: 'ko-KR-SunHiNeural', label: 'SunHi Neural', gender: 'Feminina', locale: 'ko-KR', langs: ['ko-KR'], style: 'Natural' },
  { id: 'ko-KR-InJoonNeural', label: 'InJoon Neural', gender: 'Masculina', locale: 'ko-KR', langs: ['ko-KR'], style: 'Narrativa' },
  { id: 'ko-KR-HyunsuMultilingualNeural', label: 'Hyunsu Multilíngue', gender: 'Masculina', locale: 'ko-KR', langs: ['ko-KR'], style: 'Multilíngue natural' },
  // Russo
  { id: 'ru-RU-DmitryNeural', label: 'Dmitry Neural', gender: 'Masculina', locale: 'ru-RU', langs: ['ru-RU'], style: 'Narrativa e estável' },
  { id: 'ru-RU-SvetlanaNeural', label: 'Svetlana Neural', gender: 'Feminina', locale: 'ru-RU', langs: ['ru-RU'], style: 'Natural' },
];

export function getNeuralVoicesForLang(lang: SupportedVoiceLang): FreeNeuralVoice[] {
  return FREE_NEURAL_VOICES.filter((v) => v.langs.includes(lang));
}

export function getDefaultNeuralVoice(lang: SupportedVoiceLang): FreeNeuralVoice {
  const list = getNeuralVoicesForLang(lang);
  const nativeSingle = list.find(
    (v) => v.locale === lang && !v.id.includes('Multilingual')
  );
  if (nativeSingle) return nativeSingle;
  const nativeAny = list.find((v) => v.locale === lang);
  return nativeAny || list[0] || FREE_NEURAL_VOICES[0];
}

export interface FreeVoiceEntry {
  id: string;
  label: string;
  gender: string;
  lang: SupportedVoiceLang;
}

export interface FreeVoiceBank {
  id: 'edge' | 'kokoro' | 'piper';
  name: string;
  license: string;
  quality: string;
  whereToRun: string;
  description: string;
  url: string;
  voices: FreeVoiceEntry[];
}

export const FREE_VOICE_BANKS: FreeVoiceBank[] = [
  {
    id: 'edge',
    name: 'Microsoft Edge Read Aloud (edge-tts)',
    license: 'Gratuito sem chave de API',
    quality: 'Alta nitidez neural',
    whereToRun: 'Navegador Edge ou script Python/Node',
    description:
      'Cobre todos os 7 idiomas permitidos: Português, Inglês, Francês, Espanhol, Japonês, Coreano e Russo. No navegador Edge as vozes aparecem no player com o selo "Online (Natural)".',
    url: 'https://github.com/rany2/edge-tts',
    voices: [
      // Português
      { id: 'pt-BR-FranciscaNeural', label: 'Francisca Neural', gender: 'Feminina', lang: 'pt-BR' },
      { id: 'pt-PT-DuarteNeural', label: 'Duarte Neural (PT)', gender: 'Masculina', lang: 'pt-BR' },
      { id: 'pt-BR-AntonioNeural', label: 'Antônio Neural', gender: 'Masculina', lang: 'pt-BR' },
      // Inglês
      { id: 'en-US-AriaNeural', label: 'Aria Neural', gender: 'Feminina', lang: 'en-US' },
      { id: 'en-US-JennyNeural', label: 'Jenny Neural', gender: 'Feminina', lang: 'en-US' },
      { id: 'en-US-GuyNeural', label: 'Guy Neural', gender: 'Masculina', lang: 'en-US' },
      { id: 'en-US-ChristopherNeural', label: 'Christopher Neural', gender: 'Masculina', lang: 'en-US' },
      { id: 'en-US-BrianMultilingualNeural', label: 'Brian Multilíngue', gender: 'Masculina', lang: 'en-US' },
      { id: 'en-US-EmmaMultilingualNeural', label: 'Emma Multilíngue', gender: 'Feminina', lang: 'en-US' },
      { id: 'en-US-AvaMultilingualNeural', label: 'Ava Multilíngue', gender: 'Feminina', lang: 'en-US' },
      { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew Multilíngue', gender: 'Masculina', lang: 'en-US' },
      // Francês
      { id: 'fr-FR-YvetteNeural', label: 'Yvette Neural', gender: 'Feminina', lang: 'fr-FR' },
      { id: 'fr-FR-YvesNeural', label: 'Yves Neural', gender: 'Masculina', lang: 'fr-FR' },
      { id: 'fr-CA-SylvieNeural', label: 'Sylvie Neural (CA)', gender: 'Feminina', lang: 'fr-FR' },
      { id: 'fr-CA-AntoineNeural', label: 'Antoine Neural (CA)', gender: 'Masculina', lang: 'fr-FR' },
      // Espanhol
      { id: 'es-ES-ElviraNeural', label: 'Elvira Neural', gender: 'Feminina', lang: 'es-ES' },
      { id: 'es-ES-AlvaroNeural', label: 'Álvaro Neural', gender: 'Masculina', lang: 'es-ES' },
      { id: 'es-ES-XimenaNeural', label: 'Ximena Neural', gender: 'Feminina', lang: 'es-ES' },
      { id: 'es-MX-DaliaNeural', label: 'Dalia Neural (MX)', gender: 'Feminina', lang: 'es-ES' },
      { id: 'es-MX-JorgeNeural', label: 'Jorge Neural (MX)', gender: 'Masculina', lang: 'es-ES' },
      // Japonês
      { id: 'ja-JP-NanamiNeural', label: 'Nanami Neural', gender: 'Feminina', lang: 'ja-JP' },
      { id: 'ja-JP-KeitaNeural', label: 'Keita Neural', gender: 'Masculina', lang: 'ja-JP' },
      // Coreano
      { id: 'ko-KR-SunHiNeural', label: 'SunHi Neural', gender: 'Feminina', lang: 'ko-KR' },
      { id: 'ko-KR-InJoonNeural', label: 'InJoon Neural', gender: 'Masculina', lang: 'ko-KR' },
      { id: 'ko-KR-HyunsuMultilingualNeural', label: 'Hyunsu Multilíngue', gender: 'Masculina', lang: 'ko-KR' },
      // Russo
      { id: 'ru-RU-SvetlanaNeural', label: 'Svetlana Neural', gender: 'Feminina', lang: 'ru-RU' },
      { id: 'ru-RU-DmitryNeural', label: 'Dmitry Neural', gender: 'Masculina', lang: 'ru-RU' },
    ],
  },
  {
    id: 'kokoro',
    name: 'Kokoro-82M v1.0 (Open-Source)',
    license: 'Código aberto (pesos livres)',
    quality: 'Muito alta e natural',
    whereToRun: 'WebGPU no navegador ou Python local',
    description:
      'Modelo neural leve com ótima cadência literária em português, inglês, francês, espanhol e japonês. Para coreano e russo, use edge-tts ou vozes do sistema.',
    url: 'https://kokoroweb.app',
    voices: [
      // Português
      { id: 'pf_dora', label: 'Dora (pf_dora)', gender: 'Feminina', lang: 'pt-BR' },
      { id: 'pm_alex', label: 'Alex (pm_alex)', gender: 'Masculina', lang: 'pt-BR' },
      { id: 'pm_santa', label: 'Santa (pm_santa)', gender: 'Masculina', lang: 'pt-BR' },
      // Inglês
      { id: 'af_heart', label: 'Heart (af_heart)', gender: 'Feminina', lang: 'en-US' },
      { id: 'af_bella', label: 'Bella (af_bella)', gender: 'Feminina', lang: 'en-US' },
      { id: 'am_adam', label: 'Adam (am_adam)', gender: 'Masculina', lang: 'en-US' },
      { id: 'bf_emma', label: 'Emma UK (bf_emma)', gender: 'Feminina', lang: 'en-US' },
      { id: 'bm_george', label: 'George UK (bm_george)', gender: 'Masculina', lang: 'en-US' },
      // Francês
      { id: 'ff_siwis', label: 'Siwis (ff_siwis)', gender: 'Feminina', lang: 'fr-FR' },
      // Espanhol
      { id: 'ef_dora', label: 'Dora (ef_dora)', gender: 'Feminina', lang: 'es-ES' },
      { id: 'em_alex', label: 'Alex (em_alex)', gender: 'Masculina', lang: 'es-ES' },
      // Japonês
      { id: 'jf_alpha', label: 'Alpha (jf_alpha)', gender: 'Feminina', lang: 'ja-JP' },
      { id: 'jm_kumo', label: 'Kumo (jm_kumo)', gender: 'Masculina', lang: 'ja-JP' },
    ],
  },
  {
    id: 'piper',
    name: 'Piper TTS (Open-Source)',
    license: 'Código aberto / offline',
    quality: 'Boa e ultra leve',
    whereToRun: 'Computador local / WebAssembly',
    description:
      'Modelos .onnx rápidos e leves para gerar áudio offline em CPUs comuns. Inclui pacotes abertos em português, inglês, francês, espanhol e russo.',
    url: 'https://github.com/rhasspy/piper',
    voices: [
      { id: 'pt_BR-faber-medium', label: 'Faber Medium', gender: 'Masculina', lang: 'pt-BR' },
      { id: 'en_US-lessac-medium', label: 'Lessac Medium', gender: 'Feminina', lang: 'en-US' },
      { id: 'fr_FR-siwis-medium', label: 'Siwis Medium', gender: 'Feminina', lang: 'fr-FR' },
      { id: 'es_ES-davefx-medium', label: 'Davefx Medium', gender: 'Masculina', lang: 'es-ES' },
      { id: 'ru_RU-dmitri-medium', label: 'Dmitri Medium', gender: 'Masculina', lang: 'ru-RU' },
      { id: 'ru_RU-irina-medium', label: 'Irina Medium', gender: 'Feminina', lang: 'ru-RU' },
    ],
  },
];

const ALLOWED_PREFIXES = new Set(SUPPORTED_VOICE_LANGS.map((l) => l.prefix));

const PREFERRED_KEYWORDS = [
  'natural',
  'neural',
  'online',
  'francisca',
  'antonio',
  'antônio',
  'thalita',
  'aria',
  'jenny',
  'denise',
  'henri',
  'elvira',
  'alvaro',
  'nanami',
  'keita',
  'sunhi',
  'injoon',
  'svetlana',
  'dmitry',
  'dmitri',
  'irina',
  'google',
  'enhanced',
  'premium',
];

export function normalizeSupportedLang(raw?: string): SupportedVoiceLang {
  const lower = (raw || '').toLowerCase();
  const matched = SUPPORTED_VOICE_LANGS.find(
    (l) => l.code.toLowerCase() === lower || lower.startsWith(l.prefix)
  );
  return matched ? matched.code : 'pt-BR';
}

export function getLangLabel(langCode: string): string {
  const lower = (langCode || '').toLowerCase();
  const found = SUPPORTED_VOICE_LANGS.find(
    (l) => l.code.toLowerCase() === lower || lower.startsWith(l.prefix)
  );
  return found ? found.label : langCode;
}

export function getRankedVoices(preferredLang: string = 'pt-BR'): RankedVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices() || [];
  const target = (preferredLang || 'pt-BR').toLowerCase();
  const targetPrefix = target.split('-')[0];

  const ranked = raw
    .map<RankedVoice>((voice) => {
      const lang = (voice.lang || '').toLowerCase();
      const langPrefix = lang.split('-')[0];
      const name = (voice.name || '').toLowerCase();
      let score = 0;

      if (lang === target) score += 70;
      else if (langPrefix === targetPrefix) score += 45;
      else if (ALLOWED_PREFIXES.has(langPrefix)) score += 15;

      const hasNeuralHint =
        name.includes('natural') ||
        name.includes('neural') ||
        name.includes('online');

      if (hasNeuralHint) score += 40;
      if (name.includes('google')) score += 22;
      if (name.includes('microsoft')) score += 18;
      if (name.includes('enhanced') || name.includes('premium')) score += 25;
      if (PREFERRED_KEYWORDS.some((kw) => name.includes(kw))) score += 8;
      if (!voice.localService && ALLOWED_PREFIXES.has(langPrefix)) score += 10;

      const tierLabel: RankedVoice['tierLabel'] =
        hasNeuralHint || name.includes('enhanced') || name.includes('premium')
          ? 'Neural / Alta nitidez'
          : name.includes('google') || !voice.localService
            ? 'Google (Online)'
            : ALLOWED_PREFIXES.has(langPrefix)
              ? 'Sistema (básica)'
              : 'Padrão';

      return {
        voice,
        uri: voice.voiceURI || voice.name,
        name: voice.name,
        lang: voice.lang,
        langPrefix,
        score,
        tierLabel,
      };
    })
    .filter((item) => ALLOWED_PREFIXES.has(item.langPrefix));

  // If browser has voices in the 7 allowed languages, return only those sorted by score
  if (ranked.length > 0) {
    return ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  // Emergency fallback if device only has an unlisted locale
  return raw.map((voice) => ({
    voice,
    uri: voice.voiceURI || voice.name,
    name: voice.name,
    lang: voice.lang,
    langPrefix: (voice.lang || '').toLowerCase().split('-')[0],
    score: 0,
    tierLabel: 'Padrão',
  }));
}

export function pickBestVoice(
  voices: RankedVoice[],
  voiceHint?: string,
  preferredLang?: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  if (voiceHint) {
    const hint = voiceHint.toLowerCase();
    const exact = voices.find(
      (v) => v.uri.toLowerCase() === hint || v.name.toLowerCase() === hint
    );
    if (exact) return exact.voice;
    const partial = voices.find((v) => v.name.toLowerCase().includes(hint));
    if (partial) return partial.voice;
  }
  if (preferredLang) {
    const prefix = preferredLang.toLowerCase().split('-')[0];
    const langMatch = voices.find((v) => v.langPrefix === prefix);
    if (langMatch) return langMatch.voice;
  }
  return voices[0].voice;
}

const SENTENCE_END_PUNCT_RE = /[.!?…:;。！？；,，、]$/;
const HARD_SENTENCE_END_RE = /[.!?…:;。！？；]$/;
const LOWERCASE_START_RE = /^[a-zà-öø-ÿ]/;
const DIALOGUE_OR_BULLET_START_RE = /^(?:[—–-]\s*|[•◦▪·*]\s+|\d+[.)]\s+)/;
const HEADING_LINE_RE =
  /^(?:cap[ií]tulo|parte|se[cç][aã]o|pr[oó]logo|ep[ií]logo|introdu[cç][aã]o|conclus[aã]o|pref[aá]cio|ap[eê]ndice|posf[aá]cio|agradecimentos|dedicat[oó]ria|sum[aá]rio|chapter|part|prologue|epilogue|section|introduction|conclusion|preface|appendix|cap[ií]tulo|libro|secci[oó]n|chapitre|partie|annexe)\b/i;

const DANGLING_CONNECTOR_WORDS = new Set([
  // Portuguese
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas',
  'de', 'do', 'da', 'dos', 'das', 'dum', 'duma',
  'em', 'no', 'na', 'nos', 'nas', 'num', 'numa',
  'por', 'pelo', 'pela', 'pelos', 'pelas', 'para', 'pra', 'pro',
  'com', 'sem', 'sob', 'sobre', 'entre', 'até', 'após', 'ante', 'contra', 'desde', 'durante',
  'ao', 'aos', 'à', 'às',
  'e', 'ou', 'mas', 'nem', 'que', 'se', 'como', 'quando', 'onde', 'porque', 'pois', 'enquanto', 'embora', 'caso',
  'seu', 'sua', 'seus', 'suas', 'meu', 'minha', 'meus', 'minhas', 'teu', 'tua', 'teus', 'tuas', 'nosso', 'nossa', 'nossos', 'nossas',
  'este', 'esta', 'estes', 'estas', 'esse', 'essa', 'esses', 'essas', 'aquele', 'aquela', 'aqueles', 'aquelas', 'todo', 'toda', 'todos', 'todas',
  'mais', 'menos', 'muito', 'muita', 'muitos', 'muitas', 'não', 'ja', 'já', 'bem', 'mal', 'só',
  // English
  'the', 'an', 'of', 'to', 'and', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'or', 'but', 'that', 'which', 'who', 'as', 'into', 'onto', 'upon', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  // Spanish / French
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'del', 'al', 'en', 'con', 'sin', 'y', 'o', 'pero', 'su', 'sus',
  'le', 'les', 'du', 'des', 'dans', 'avec', 'sans', 'pour', 'par', 'et', 'ou', 'mais', 'son', 'sa', 'ses', 'leur', 'leurs',
]);

function isLikelyStandaloneHeading(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 90) return false;
  if (HEADING_LINE_RE.test(trimmed)) return true;
  const letters = trimmed.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  if (letters.length >= 4 && letters === letters.toUpperCase() && trimmed.split(/\s+/).length <= 12) {
    return true;
  }
  return false;
}

function endsWithDanglingConnector(line: string): boolean {
  const lastWordMatch = line.trim().match(/([A-Za-zÀ-ÖØ-öø-ÿ]+)$/);
  if (!lastWordMatch) return false;
  return DANGLING_CONNECTOR_WORDS.has(lastWordMatch[1].toLowerCase());
}

function cleanSpeechLine(raw: string): string {
  return raw
    .replace(/^#{1,6}\s*/g, '')
    .replace(/^>\s*/g, '')
    .replace(/^[\-*•◦▪·]+\s+/g, '')
    .replace(/[*_`~]/g, '')
    .replace(/^\s*[-_=*~•·—–]{3,}\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shouldJoinWithoutPeriod(prevLine: string, nextLine: string, acrossParagraphBreak: boolean): boolean {
  if (!prevLine || !nextLine) return true;
  if (SENTENCE_END_PUNCT_RE.test(prevLine)) return true;
  if (DIALOGUE_OR_BULLET_START_RE.test(nextLine)) return false;
  if (isLikelyStandaloneHeading(prevLine)) return false;

  // Mid-sentence wrap: next line starts lowercase or previous line ends with a connector/article/possessive
  if (LOWERCASE_START_RE.test(nextLine) || endsWithDanglingConnector(prevLine)) {
    return true;
  }

  // Inside the same paragraph (single '\n'), assume PDF/editor soft line wrap unless it looks like a heading
  if (!acrossParagraphBreak) {
    return true;
  }

  // Across a blank line, only pause if it looks like a real paragraph/title break
  return false;
}

function splitLongClauseSmart(text: string, maxLen: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    const slices: string[] = [];
    for (let i = 0; i < text.length; i += maxLen) {
      slices.push(text.slice(i, i + maxLen));
    }
    return slices;
  }

  const out: string[] = [];
  let idx = 0;
  while (idx < words.length) {
    let end = idx;
    let len = 0;
    while (end < words.length) {
      const nextLen = len === 0 ? words[end].length : len + 1 + words[end].length;
      if (nextLen > maxLen && end > idx) break;
      len = nextLen;
      end += 1;
    }

    // Avoid ending a forced chunk right on a preposition/article/possessive ("de", "pela", "suas")
    if (end < words.length) {
      let back = end;
      let steps = 0;
      while (back > idx + 3 && steps < 5) {
        const prevWord = words[back - 1].replace(/[.,;:!?'"”’)\]]+$/g, '').toLowerCase();
        if (!DANGLING_CONNECTOR_WORDS.has(prevWord)) break;
        back -= 1;
        steps += 1;
      }
      if (back > idx + 1) end = back;
    }

    out.push(words.slice(idx, end).join(' '));
    idx = end;
  }
  return out;
}

/**
 * Picks an optimal speech chunk length per language:
 * - Russian stays at 260 chars for maximum Edge TTS stability
 * - CJK (ja/ko) stays at 300 chars because each character carries more speech duration
 * - Cross-language translation stays at 320 chars so free translators never truncate
 * - Same-language Latin narration uses 480 chars to minimize chunk transitions & keep natural cadence
 */
export function getSpeechChunkMaxLen(targetLang: SupportedVoiceLang, bookLang?: string): number {
  if (targetLang === 'ru-RU') return 260;
  if (targetLang === 'ja-JP' || targetLang === 'ko-KR') return 300;
  const targetPrefix = targetLang.split('-')[0].toLowerCase();
  const bookRaw = (bookLang || '').trim().toLowerCase();
  if (bookRaw) {
    const bookPrefix = bookRaw.includes('portug')
      ? 'pt'
      : bookRaw.includes('ingl') || bookRaw.includes('english')
        ? 'en'
        : bookRaw.includes('franc')
          ? 'fr'
          : bookRaw.includes('espan') || bookRaw.includes('spanish')
            ? 'es'
            : bookRaw.includes('japon') || bookRaw.includes('japan')
              ? 'ja'
              : bookRaw.includes('corean') || bookRaw.includes('korean')
                ? 'ko'
                : bookRaw.includes('russ')
                  ? 'ru'
                  : bookRaw.split('-')[0];
    if (bookPrefix && bookPrefix !== targetPrefix) {
      return 320;
    }
  }
  return 600;
}

function joinSpeechLines(prev: string, next: string, addPeriod: boolean): string {
  if (addPeriod) return `${prev}. ${next}`;
  if (/[A-Za-zÀ-ÖØ-öø-ÿ]-$/.test(prev) && LOWERCASE_START_RE.test(next)) {
    return `${prev}${next}`;
  }
  return `${prev} ${next}`;
}

/**
 * Splits long book text into natural spoken chunks preserving true sentence/paragraph
 * pauses while collapsing mid-sentence PDF/manuscript line wraps cleanly.
 */
export function splitTextIntoSpeechChunks(rawText: string, maxLen = 600): string[] {
  const decoded = (rawText || '')
    .replace(/\u00AD/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r\n?/g, '\n');

  const rawParagraphs = decoded
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block
        .split('\n')
        .map((line) => cleanSpeechLine(line))
        .filter(Boolean);
      if (lines.length === 0) return '';
      let merged = lines[0];
      for (let i = 1; i < lines.length; i += 1) {
        const next = lines[i];
        merged = joinSpeechLines(merged, next, !shouldJoinWithoutPeriod(merged, next, false));
      }
      return merged.trim();
    })
    .filter(Boolean);

  if (rawParagraphs.length === 0) return [];

  let joined = rawParagraphs[0];
  for (let i = 1; i < rawParagraphs.length; i += 1) {
    const next = rawParagraphs[i];
    if (shouldJoinWithoutPeriod(joined, next, true) || HARD_SENTENCE_END_RE.test(joined)) {
      joined = joinSpeechLines(joined, next, false);
    } else {
      joined = joinSpeechLines(joined, next, true);
    }
  }

  const cleaned = joined
    .replace(/\.{2,}/g, (m) => (m.length >= 3 ? '…' : '.'))
    .replace(/([!?…:;])\s*\./g, '$1')
    .replace(/,\s*\./g, '.')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return [];

  const sentences = cleaned.match(/[^.!?…;。！？；]+[.!?…;。！？；]*\s*/g) || [cleaned];
  const chunks: string[] = [];
  let buffer = '';

  for (const rawSentence of sentences) {
    const s = rawSentence.trim();
    if (!s) continue;

    if (s.length > maxLen) {
      if (buffer.trim()) {
        chunks.push(buffer.trim());
        buffer = '';
      }
      const clauses = s.match(/[^,，、:—–]+[,，、:—–]?\s*/g) || [s];
      let sub = '';
      for (const rawClause of clauses) {
        const c = rawClause.trim();
        if (!c) continue;
        if ((sub + ' ' + c).trim().length <= maxLen) {
          sub = (sub + ' ' + c).trim();
        } else {
          if (sub) chunks.push(sub);
          if (c.length > maxLen) {
            const pieces = splitLongClauseSmart(c, maxLen);
            for (let p = 0; p < pieces.length - 1; p += 1) {
              chunks.push(pieces[p]);
            }
            sub = pieces[pieces.length - 1] || '';
          } else {
            sub = c;
          }
        }
      }
      if (sub) chunks.push(sub);
      continue;
    }

    if ((buffer + ' ' + s).trim().length <= maxLen) {
      buffer = (buffer + ' ' + s).trim();
    } else {
      if (buffer.trim()) chunks.push(buffer.trim());
      buffer = s;
    }
  }

  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks;
}

function slugifyFile(value: string): string {
  return (
    (value || 'livro')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'livro'
  );
}

/**
 * Generates a free zero-API-key Python script using edge-tts for any of the 7 languages.
 */
export function downloadFreeNarrationScript(
  book: Book,
  chapters: Chapter[],
  voiceId = 'pt-BR-FranciscaNeural'
): void {
  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const safeChapters = sorted.map((ch, idx) => ({
    file: `${String(idx + 1).padStart(2, '0')}-${slugifyFile(ch.title)}.mp3`,
    text: `${ch.title}. ${(ch.content || '').replace(/^#{1,6}\s*/gm, '').replace(/^>\s*/gm, '')}`,
  }));

  const script = `# Script gratuito para gerar o audiolivro completo com vozes neurais (edge-tts)
# Idiomas suportados: PT-BR, EN-US, FR-FR, ES-ES, JA-JP, KO-KR, RU-RU
# Instalação (uma única vez): pip install edge-tts
# Execução: python gerar-audiolivro-${slugifyFile(book.title)}.py

import asyncio
import json
import os
import edge_tts

VOICE = ${JSON.stringify(voiceId)}
RATE = "+0%"
OUTPUT_DIR = ${JSON.stringify(`audiolivro-${slugifyFile(book.title)}`)}

CHAPTERS = json.loads(r'''${JSON.stringify(safeChapters, null, 2)}''')

async def main():
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    for item in CHAPTERS:
        out_path = os.path.join(OUTPUT_DIR, item["file"])
        print(f"Gerando {out_path} ({VOICE})...")
        comm = edge_tts.Communicate(item["text"], VOICE, rate=RATE)
        await comm.save(out_path)
    print("Concluído! Envie os arquivos MP3 na Etapa 4 do Estúdio.")

if __name__ == "__main__":
    asyncio.run(main())
`;

  const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `gerar-audiolivro-${slugifyFile(book.title)}.py`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
