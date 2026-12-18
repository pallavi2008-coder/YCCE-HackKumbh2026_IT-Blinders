/**
 * Verified Multilingual Alert & Field Instruction Dictionary
 * Languages: English (en), Hindi (hi), Marathi (mr)
 *
 * Rules:
 * - Never translate station IDs, timestamps, numeric measurements, or API codes.
 * - Always keep the original English technical explanation accessible alongside translations.
 */

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' },
];

const LABELS = {
  en: {
    pageTitle: 'Crisis & Early Warning Center',
    pageSubtitle: 'Track active threshold violations, acknowledge incidents, and coordinate Nagpur GSDA field responses',
    earlyWarningTitle: 'Predictive Early-Warning Intelligence (30-Day Horizon)',
    recommendedAction: 'Recommended Response',
    officerInstruction: 'Field Officer Instruction: Inspect station piezometer, verify water level reading, and submit geo-tagged evidence.',
    originalEnglishLabel: 'Original Technical Summary (EN)',
    acknowledge: 'Acknowledge',
    resolve: 'Resolve',
    riskLevels: {
      NORMAL: 'NORMAL',
      WATCH: 'WATCH',
      MODERATE: 'MODERATE',
      HIGH: 'HIGH',
      CRITICAL: 'CRITICAL',
      SENSOR_QUALITY_ISSUE: 'SENSOR QUALITY ISSUE',
      CONVENTION_UNCONFIRMED: 'CONVENTION UNCONFIRMED',
      INSUFFICIENT_DATA: 'INSUFFICIENT DATA',
    },
    categories: {
      AQUIFER_DEPLETION: 'Aquifer Depletion',
      SENSOR_QUALITY: 'Sensor Quality Fault',
      CONVENTION_UNCONFIRMED: 'Datum / Convention Unconfirmed',
    },
    statuses: {
      Active: 'Active',
      Acknowledged: 'Acknowledged',
      Resolved: 'Resolved',
    },
    guidanceByRisk: {
      CRITICAL: 'Urgent: Escalate crisis case to District Authority and perform immediate field verification.',
      HIGH: 'High Priority: Conduct field inspection, review local extraction pressure, and assess recharge options.',
      MODERATE: 'Moderate Stress: Verify local borewell abstraction and schedule field observation.',
      WATCH: 'Watch Advisory: Increase monitoring review cadence and inspect sensor status.',
      SENSOR_QUALITY_ISSUE: 'Sensor Maintenance Required: Verify DWLR calibration, battery, and telemetry uplink before acting on water level.',
      CONVENTION_UNCONFIRMED: 'Metadata Check: Confirm vertical measurement datum (m bgl vs m MSL) with GSDA station log.',
    },
  },
  hi: {
    pageTitle: 'संकट एवं पूर्व-चेतावनी केंद्र (Crisis & Early Warning)',
    pageSubtitle: 'नागपुर जिले के DWLR स्टेशनों की जल-स्तर चेतावनी, सेंसर जांच एवं क्षेत्रीय कार्यवाही समन्वय',
    earlyWarningTitle: 'पूर्वानुमान आधारित पूर्व-चेतावनी प्रणाली (30-दिवसीय)',
    recommendedAction: 'अनुशंसित कार्यवाही',
    officerInstruction: 'क्षेत्रीय अधिकारी निर्देश: स्टेशन पीज़ोमीटर की जांच करें, जल-स्तर सत्यापित करें और भू-टैग प्रमाण अपलोड करें।',
    originalEnglishLabel: 'मूल तकनीकी विवरण (English)',
    acknowledge: 'स्वीकार करें',
    resolve: 'निस्तारित करें',
    riskLevels: {
      NORMAL: 'सामान्य (NORMAL)',
      WATCH: 'निगरानी (WATCH)',
      MODERATE: 'मध्यम जोखिम (MODERATE)',
      HIGH: 'उच्च जोखिम (HIGH)',
      CRITICAL: 'अति गंभीर (CRITICAL)',
      SENSOR_QUALITY_ISSUE: 'सेंसर त्रुटि (SENSOR QUALITY)',
      CONVENTION_UNCONFIRMED: 'मापन मानक अपुष्ट (UNCONFIRMED)',
      INSUFFICIENT_DATA: 'अपर्याप्त डेटा',
    },
    categories: {
      AQUIFER_DEPLETION: 'भूजल स्तर में गिरावट',
      SENSOR_QUALITY: 'सेंसर तकनीकी खराबी',
      CONVENTION_UNCONFIRMED: 'मापन प्रणाली सत्यापन लंबित',
    },
    statuses: {
      Active: 'सक्रिय',
      Acknowledged: 'स्वीकृत',
      Resolved: 'निस्तारित',
    },
    guidanceByRisk: {
      CRITICAL: 'अति आवश्यक: जिला प्रशासन को तत्काल सूचित करें और क्षेत्रीय सत्यापन के बाद अनुमोदित कार्यवाही करें।',
      HIGH: 'उच्च प्राथमिकता: क्षेत्रीय निरीक्षण करें, भूजल दोहन की समीक्षा करें और पुनर्भरण विकल्प जांचें।',
      MODERATE: 'मध्यम दबाव: स्थानीय बोरवेल उपयोग की जांच करें और नियमित क्षेत्रीय अवलोकन करें।',
      WATCH: 'निगरानी सलाह: निगरानी आवृत्ति बढ़ाएं और सेंसर की स्थिति जांचें।',
      SENSOR_QUALITY_ISSUE: 'सेंसर मरम्मत आवश्यक: जल-स्तर संकट घोषित करने से पहले DWLR सेंसर व बैटरी की जांच करें।',
      CONVENTION_UNCONFIRMED: 'मानक सत्यापन: GSDA स्टेशन लॉग से मापन इकाई (m bgl या m MSL) की पुष्टि करें।',
    },
  },
  mr: {
    pageTitle: 'संकट व पूर्व-सूचना केंद्र (Crisis & Early Warning)',
    pageSubtitle: 'नागपूर जिल्ह्यातील DWLR केंद्रांच्या भूजल पातळी सूचना, सेन्सर तपासणी व क्षेत्रीय कार्यवाही समन्वय',
    earlyWarningTitle: 'अंदाज आधारित पूर्व-सूचना प्रणाली (३०-दिवसीय)',
    recommendedAction: 'शिफारस केलेली कार्यवाही',
    officerInstruction: 'क्षेत्रीय अधिकारी सूचना: केंद्रातील पीझोमीटर तपासा, भूजल पातळीची खात्री करा आणि जिओ-टॅग पुरावा सादर करा.',
    originalEnglishLabel: 'मूळ तांत्रिक तपशील (English)',
    acknowledge: 'स्वीकारा',
    resolve: 'निराकरण करा',
    riskLevels: {
      NORMAL: 'सामान्य (NORMAL)',
      WATCH: 'निरीक्षण (WATCH)',
      MODERATE: 'मध्यम धोका (MODERATE)',
      HIGH: 'उच्च धोका (HIGH)',
      CRITICAL: 'अतिगंभीर (CRITICAL)',
      SENSOR_QUALITY_ISSUE: 'सेन्सर बिघाड (SENSOR QUALITY)',
      CONVENTION_UNCONFIRMED: 'मोजमाप पद्धत अपुष्ट',
      INSUFFICIENT_DATA: 'अपुरा डेटा',
    },
    categories: {
      AQUIFER_DEPLETION: 'भूजल पातळी घट',
      SENSOR_QUALITY: 'सेन्सर तांत्रिक बिघाड',
      CONVENTION_UNCONFIRMED: 'मोजमाप मानक पडताळणी प्रलंबित',
    },
    statuses: {
      Active: 'सक्रिय',
      Acknowledged: 'स्वीकृत',
      Resolved: 'निराकरण झाले',
    },
    guidanceByRisk: {
      CRITICAL: 'तातडीचे: जिल्हा प्रशासनाला त्वरित कळवा आणि क्षेत्रीय पडताळणीनंतर मंजूर कार्यवाही सुरू करा.',
      HIGH: 'उच्च प्राधान्य: क्षेत्रीय तपासणी करा, स्थानिक उपशाचा आढावा घ्या आणि पुनर्भरण पर्याय तपासा.',
      MODERATE: 'मध्यम ताण: स्थानिक विंधन विहिरींचा वापर तपासा आणि क्षेत्रीय नोंद घ्या.',
      WATCH: 'निरीक्षण सूचना: निरीक्षण वारंवारता वाढवा आणि सेन्सरची स्थिती तपासा.',
      SENSOR_QUALITY_ISSUE: 'सेन्सर दुरुस्ती आवश्यक: भूजल संकट घोषित करण्यापूर्वी DWLR सेन्सर व बॅटरी तपासा.',
      CONVENTION_UNCONFIRMED: 'मानक पडताळणी: GSDA नोंदवहीनुसार मोजमाप पद्धत (m bgl किंवा m MSL) निश्चित करा.',
    },
  },
};

export function getAlertStrings(lang = 'en') {
  return LABELS[lang] || LABELS.en;
}
