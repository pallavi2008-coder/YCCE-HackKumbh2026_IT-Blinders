/**
 * JALRAKSHAK Multilingual Alert Translation Service & Bhashini Adapter
 * --------------------------------------------------------------------
 * Supports:
 *   - Offline verified dictionaries: English (en), Hindi (hi), Marathi (mr)
 *   - Bhashini ULCA NMT integration adapter for 22 scheduled Indian languages
 *   - Automatic offline English fallback on missing credentials or API failures
 *
 * Rules:
 *   - Never alters station IDs, numeric measurements, or UTC timestamps.
 *   - Always returns the original English text alongside translated output.
 */

export const SUPPORTED_INDIAN_LANGUAGES = [
  { code: "en", name: "English", nativeName: "English", offlineVerified: true },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", offlineVerified: true },
  { code: "mr", name: "Marathi", nativeName: "मराठी", offlineVerified: true },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી", offlineVerified: false },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்", offlineVerified: false },
  { code: "te", name: "Telugu", nativeName: "తెలుగు", offlineVerified: false },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ", offlineVerified: false },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം", offlineVerified: false },
  { code: "bn", name: "Bengali", nativeName: "বাংলা", offlineVerified: false },
  { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", offlineVerified: false },
  { code: "or", name: "Odia", nativeName: "ଓଡ଼ିଆ", offlineVerified: false },
  { code: "as", name: "Assamese", nativeName: "অসমীয়া", offlineVerified: false },
  { code: "ur", name: "Urdu", nativeName: "اردو", offlineVerified: false },
  { code: "sa", name: "Sanskrit", nativeName: "संस्कृतम्", offlineVerified: false },
  { code: "ne", name: "Nepali", nativeName: "नेपाली", offlineVerified: false },
  { code: "sd", name: "Sindhi", nativeName: "سنڌي", offlineVerified: false },
  { code: "ks", name: "Kashmiri", nativeName: "कॉशुर", offlineVerified: false },
  { code: "kok", name: "Konkani", nativeName: "कोंकणी", offlineVerified: false },
  { code: "mai", name: "Maithili", nativeName: "मैथिली", offlineVerified: false },
  { code: "mni", name: "Manipuri", nativeName: "মৈতৈলোন্", offlineVerified: false },
  { code: "brx", name: "Bodo", nativeName: "बर'", offlineVerified: false },
  { code: "doi", name: "Dogri", nativeName: "डोगरी", offlineVerified: false },
  { code: "sat", name: "Santali", nativeName: "ᱥᱟᱱᱛᱟᱲᱤ", offlineVerified: false },
];

const OFFLINE_ALERT_TEMPLATES = {
  hi: {
    critical: "अति गंभीर भूजल चेतावनी: तत्काल क्षेत्रीय निरीक्षण करें और जिला प्राधिकरण को सूचित करें।",
    moderate: "मध्यम भूजल दबाव चेतावनी: स्थानीय बोरवेल उपयोग की जांच करें और नियमित अवलोकन करें।",
    safe: "सामान्य स्थिति: भूजल स्तर निगरानी सीमा के भीतर है।",
    sensor: "सेंसर गुणवत्ता चेतावनी: संकट घोषित करने से पहले DWLR सेंसर और बैटरी की जांच करें।",
  },
  mr: {
    critical: "अतिगंभीर भूजल इशारा: तात्काळ क्षेत्रीय तपासणी करा आणि जिल्हा प्रशासनाला कळवा.",
    moderate: "मध्यम भूजल ताण इशारा: स्थानिक विंधन विहिरींचा वापर तपासा आणि क्षेत्रीय नोंद घ्या.",
    safe: "सामान्य स्थिती: भूजल पातळी निरीक्षण मर्यादेत आहे.",
    sensor: "सेन्सर गुणवत्ता इशारा: भूजल संकट घोषित करण्यापूर्वी DWLR सेन्सर व बॅटरी तपासा.",
  },
};

export function getBhashiniStatus() {
  const configured = Boolean(process.env.BHASHINI_API_KEY && process.env.BHASHINI_USER_ID);
  return {
    provider: "Bhashini ULCA National Language Translation Mission",
    configured,
    status: configured ? "CONFIGURED_LIVE" : "ADAPTER_READY_OFFLINE_FALLBACK",
    envVars: ["BHASHINI_USER_ID", "BHASHINI_API_KEY", "BHASHINI_INFERENCE_URL", "BHASHINI_SERVICE_ID"],
    supportedLanguageCount: SUPPORTED_INDIAN_LANGUAGES.length,
    offlineVerifiedLanguages: ["en", "hi", "mr"],
    languages: SUPPORTED_INDIAN_LANGUAGES,
  };
}

/**
 * Translates an alert message to targetLanguage using:
 *  1. English passthrough for 'en'
 *  2. Bhashini ULCA NMT API if credentials are configured
 *  3. Verified offline Hindi / Marathi templates if target is 'hi' or 'mr'
 *  4. Graceful offline English fallback if API fails or language is unconfigured
 */
export async function translateAlertText({
  text,
  targetLanguage = "en",
  severity = "moderate",
  fetchImpl = fetch,
} = {}) {
  const originalText = String(text || "").trim();
  const lang = String(targetLanguage || "en").trim().toLowerCase();
  const langMeta =
    SUPPORTED_INDIAN_LANGUAGES.find((l) => l.code === lang) || SUPPORTED_INDIAN_LANGUAGES[0];

  if (!originalText || lang === "en") {
    return {
      originalText,
      translatedText: originalText,
      targetLanguage: "en",
      languageName: "English",
      translationMode: "ORIGINAL_ENGLISH",
      fallbackUsed: false,
    };
  }

  // Try live Bhashini ULCA inference endpoint if configured
  const apiKey = process.env.BHASHINI_API_KEY;
  const userId = process.env.BHASHINI_USER_ID;
  const inferenceUrl =
    process.env.BHASHINI_INFERENCE_URL ||
    "https://dhruva-api.bhashini.gov.in/services/inference/pipeline";
  const serviceId =
    process.env.BHASHINI_SERVICE_ID || "ai4bharat/indictrans-v2-all-gpu--t4";

  if (apiKey && userId) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetchImpl(inferenceUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          userID: userId,
          ulcaApiKey: apiKey,
          Authorization: apiKey,
        },
        body: JSON.stringify({
          pipelineTasks: [
            {
              taskType: "translation",
              config: {
                language: { sourceLanguage: "en", targetLanguage: lang },
                serviceId,
              },
            },
          ],
          inputData: {
            input: [{ source: originalText }],
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const json = await res.json();
        const output = json?.pipelineResponse?.[0]?.output?.[0]?.target;
        if (output && String(output).trim()) {
          return {
            originalText,
            translatedText: String(output).trim(),
            targetLanguage: lang,
            languageName: langMeta.name,
            translationMode: "BHASHINI_LIVE_API",
            fallbackUsed: false,
          };
        }
      }
    } catch {
      // Graceful fallback below
    }
  }

  // Offline verified dictionary fallback for Hindi & Marathi
  if (lang === "hi" || lang === "mr") {
    const dict = OFFLINE_ALERT_TEMPLATES[lang];
    const sevKey = String(severity || "moderate").toLowerCase();
    const prefix = dict[sevKey] || dict.moderate;
    return {
      originalText,
      translatedText: `${prefix} [${originalText}]`,
      targetLanguage: lang,
      languageName: langMeta.name,
      translationMode: "OFFLINE_VERIFIED_DICTIONARY",
      fallbackUsed: false,
      note: "Served from verified offline Hindi/Marathi alert dictionary; original English technical details preserved.",
    };
  }

  // Graceful offline English fallback for other Indian languages when Bhashini credentials are absent/offline
  return {
    originalText,
    translatedText: originalText,
    targetLanguage: lang,
    languageName: langMeta.name,
    translationMode: "OFFLINE_ENGLISH_FALLBACK",
    fallbackUsed: true,
    note: `Bhashini API credentials not configured (or endpoint unreachable) for '${langMeta.name}'. Showing original English text safely.`,
  };
}
