const CATEGORIES = [
  ['ELECTRICAL_HAZARD', 'Electrical hazard', true, 'Electrical hazard', 'बिजली से खतरा', 'विद्युत धोका'],
  ['FIRE_SMOKE', 'Fire and smoke', true, 'Fire or smoke', 'आग या धुआँ', 'आग किंवा धूर'],
  ['GAS_CHEMICAL_LEAK', 'Gas or chemical leak', false, 'Gas or chemical leak', 'गैस या रसायन का रिसाव', 'वायू किंवा रसायनाची गळती'],
  ['MACHINE_MALFUNCTION', 'Machine malfunction', false, 'Machine malfunction', 'मशीन में खराबी', 'यंत्रातील बिघाड'],
  ['OIL_LEAKAGE', 'Oil leakage', false, 'Oil leakage', 'तेल का रिसाव', 'तेलाची गळती'],
  ['SLIP_TRIP_FALL', 'Slippery floor', true, 'Slip, trip or fall', 'फिसलना, ठोकर लगना या गिरना', 'घसरणे, अडखळणे किंवा पडणे'],
  ['STRUCTURAL_DAMAGE', 'Structural damage', false, 'Structural damage', 'संरचनात्मक क्षति', 'संरचनात्मक नुकसान'],
  ['EMERGENCY_EGRESS', 'Blocked emergency exit', true, 'Blocked emergency exit', 'आपातकालीन निकास अवरुद्ध', 'आपत्कालीन बाहेर पडण्याचा मार्ग अडलेला'],
  ['PPE_NONCOMPLIANCE', 'PPE violation', true, 'Personal protective equipment issue', 'व्यक्तिगत सुरक्षा उपकरण से जुड़ी समस्या', 'वैयक्तिक सुरक्षा उपकरणांशी संबंधित समस्या'],
  ['ERGONOMIC_STRAIN', null, true, 'Ergonomic strain', 'शरीर की मुद्रा या दोहराव से तनाव', 'शरीरस्थिती किंवा पुनरावृत्तीमुळे ताण'],
  ['VIOLENCE_SECURITY', null, true, 'Violence or security concern', 'हिंसा या सुरक्षा संबंधी चिंता', 'हिंसा किंवा सुरक्षेविषयी चिंता'],
  ['OTHER', 'Other', true, 'Other hazard', 'अन्य खतरा', 'इतर धोका'],
  ['MACHINE_GUARDING', null, false, 'Machine guarding hazard', 'मशीन सुरक्षा कवच से जुड़ा खतरा', 'यंत्राच्या संरक्षक कवचाशी संबंधित धोका'],
  ['INDUSTRIAL_NOISE', null, false, 'Hazardous noise exposure', 'हानिकारक शोर का संपर्क', 'हानिकारक आवाजाचा संपर्क'],
  ['WORK_AT_HEIGHT', null, false, 'Fall from height', 'ऊँचाई से गिरने का खतरा', 'उंचीवरून पडण्याचा धोका'],
  ['FALLING_OBJECT', null, false, 'Falling object hazard', 'गिरती वस्तु का खतरा', 'पडणाऱ्या वस्तूचा धोका'],
  ['EXCAVATION_TRENCH', null, false, 'Excavation or trench hazard', 'खुदाई या खाई से जुड़ा खतरा', 'खोदकाम किंवा खंदकाशी संबंधित धोका'],
  ['MOBILE_PLANT', null, false, 'Mobile plant or vehicle hazard', 'चल मशीन या वाहन से खतरा', 'चल यंत्र किंवा वाहनाचा धोका'],
  ['BIOLOGICAL_EXPOSURE', null, false, 'Biological or infectious exposure', 'जैविक या संक्रामक पदार्थ के संपर्क में आना', 'जैविक किंवा संसर्गजन्य घटकांचा संपर्क'],
  ['SHARPS_NEEDLESTICK', null, false, 'Sharps or needlestick injury', 'नुकीली वस्तु या सुई से चोट', 'टोकदार वस्तू किंवा सुईची इजा'],
  ['PATIENT_HANDLING', null, false, 'Patient handling injury risk', 'मरीज को संभालने से चोट का खतरा', 'रुग्णाला हाताळताना इजेचा धोका'],
  ['HAZARDOUS_DRUGS', null, false, 'Hazardous drug exposure', 'खतरनाक दवाओं का संपर्क', 'धोकादायक औषधांचा संपर्क'],
  ['MEDICAL_GAS', null, false, 'Medical gas hazard', 'चिकित्सा गैस से खतरा', 'वैद्यकीय वायूचा धोका'],
  ['INDOOR_ENVIRONMENT', null, false, 'Indoor air or environment concern', 'इनडोर वायु या वातावरण संबंधी चिंता', 'घरातील हवा किंवा वातावरणाविषयी चिंता'],
  ['FORKLIFT_COLLISION', null, false, 'Forklift or pedestrian collision', 'फोर्कलिफ्ट या पैदल व्यक्ति की टक्कर', 'फोर्कलिफ्ट किंवा पादचाऱ्याची धडक'],
  ['LOADING_DOCK', null, false, 'Loading dock hazard', 'लोडिंग डॉक से जुड़ा खतरा', 'लोडिंग डॉकशी संबंधित धोका'],
  ['FALLING_GOODS', null, false, 'Falling or unsecured goods', 'गिरते या असुरक्षित सामान का खतरा', 'पडणाऱ्या किंवा असुरक्षित मालाचा धोका'],
  ['CONVEYOR_HAZARD', null, false, 'Conveyor hazard', 'कन्वेयर से जुड़ा खतरा', 'कन्व्हेयरशी संबंधित धोका'],
  ['MANUAL_HANDLING', null, false, 'Manual handling injury risk', 'हाथ से सामान उठाने या ले जाने से चोट का खतरा', 'हाताने सामान उचलताना किंवा नेताना इजेचा धोका'],
  ['GROUND_ROCK_FALL', null, false, 'Ground instability or rock fall', 'जमीन अस्थिरता या चट्टान गिरने का खतरा', 'जमिनीची अस्थिरता किंवा दगड पडण्याचा धोका'],
  ['DUST_SILICA', null, false, 'Dust or silica exposure', 'धूल या सिलिका का संपर्क', 'धूळ किंवा सिलिकाचा संपर्क'],
  ['BLASTING_EXPLOSIVES', null, false, 'Blasting or explosives hazard', 'ब्लास्टिंग या विस्फोटक से खतरा', 'स्फोटकाम किंवा स्फोटकांचा धोका'],
  ['UNDERGROUND_GAS', null, false, 'Underground gas or ventilation hazard', 'भूमिगत गैस या वेंटिलेशन का खतरा', 'भूमिगत वायू किंवा वायुवीजनाचा धोका'],
  ['HEAVY_EQUIPMENT', null, false, 'Heavy equipment hazard', 'भारी उपकरण से खतरा', 'जड उपकरणाचा धोका'],
  ['BURNS_SCALDS', null, false, 'Burn or scald hazard', 'जलने या गर्म तरल से चोट का खतरा', 'भाजणे किंवा गरम द्रवामुळे इजेचा धोका'],
  ['KITCHEN_CUT_EQUIPMENT', null, false, 'Kitchen cutting or equipment hazard', 'रसोई के काटने वाले उपकरण से खतरा', 'स्वयंपाकघरातील कापण्याच्या उपकरणाचा धोका'],
  ['CLEANING_CHEMICAL', null, false, 'Cleaning chemical exposure', 'सफाई के रसायन का संपर्क', 'स्वच्छतेच्या रसायनांचा संपर्क'],
  ['ROAD_COLLISION', null, false, 'Road traffic collision', 'सड़क यातायात दुर्घटना', 'रस्त्यावरील वाहतूक अपघात'],
  ['DRIVER_FATIGUE', null, false, 'Driver fatigue', 'चालक की थकान', 'चालकाचा थकवा'],
  ['CARGO_SECUREMENT', null, false, 'Unsecured cargo hazard', 'असुरक्षित माल से खतरा', 'असुरक्षित मालाचा धोका'],
  ['VEHICLE_MAINTENANCE', null, false, 'Vehicle maintenance hazard', 'वाहन रखरखाव से जुड़ा खतरा', 'वाहन देखभालीशी संबंधित धोका'],
  ['HAZMAT_TRANSPORT', null, false, 'Hazardous materials transport', 'खतरनाक सामग्री के परिवहन से खतरा', 'धोकादायक पदार्थांच्या वाहतुकीचा धोका'],
];

const INDUSTRY_MAPPINGS = {
  MANUFACTURING: [
    'GAS_CHEMICAL_LEAK', 'MACHINE_MALFUNCTION', 'OIL_LEAKAGE',
    'STRUCTURAL_DAMAGE', 'MACHINE_GUARDING', 'INDUSTRIAL_NOISE',
    'FORKLIFT_COLLISION', 'CONVEYOR_HAZARD', 'MANUAL_HANDLING',
    'HEAVY_EQUIPMENT', 'BURNS_SCALDS',
  ],
  CONSTRUCTION: [
    'GAS_CHEMICAL_LEAK', 'OIL_LEAKAGE', 'STRUCTURAL_DAMAGE',
    'WORK_AT_HEIGHT', 'FALLING_OBJECT', 'EXCAVATION_TRENCH',
    'MOBILE_PLANT', 'INDUSTRIAL_NOISE', 'MANUAL_HANDLING',
    'DUST_SILICA', 'BLASTING_EXPLOSIVES', 'HEAVY_EQUIPMENT',
    'VEHICLE_MAINTENANCE',
  ],
  HEALTHCARE: [
    'GAS_CHEMICAL_LEAK', 'STRUCTURAL_DAMAGE', 'BIOLOGICAL_EXPOSURE',
    'SHARPS_NEEDLESTICK', 'PATIENT_HANDLING', 'HAZARDOUS_DRUGS',
    'MEDICAL_GAS', 'MANUAL_HANDLING', 'CLEANING_CHEMICAL',
  ],
  IT_CORPORATE: ['STRUCTURAL_DAMAGE', 'INDOOR_ENVIRONMENT'],
  WAREHOUSING_LOGISTICS: [
    'GAS_CHEMICAL_LEAK', 'MACHINE_MALFUNCTION', 'OIL_LEAKAGE',
    'STRUCTURAL_DAMAGE', 'WORK_AT_HEIGHT', 'FALLING_OBJECT',
    'MOBILE_PLANT', 'FORKLIFT_COLLISION', 'LOADING_DOCK',
    'FALLING_GOODS', 'CONVEYOR_HAZARD', 'MANUAL_HANDLING',
    'CARGO_SECUREMENT', 'HAZMAT_TRANSPORT',
  ],
  MINING: [
    'GAS_CHEMICAL_LEAK', 'MACHINE_MALFUNCTION', 'OIL_LEAKAGE',
    'STRUCTURAL_DAMAGE', 'MACHINE_GUARDING', 'INDUSTRIAL_NOISE',
    'WORK_AT_HEIGHT', 'FALLING_OBJECT', 'EXCAVATION_TRENCH',
    'MOBILE_PLANT', 'GROUND_ROCK_FALL', 'DUST_SILICA',
    'BLASTING_EXPLOSIVES', 'UNDERGROUND_GAS', 'HEAVY_EQUIPMENT',
  ],
  HOSPITALITY: [
    'GAS_CHEMICAL_LEAK', 'MACHINE_MALFUNCTION', 'STRUCTURAL_DAMAGE',
    'BIOLOGICAL_EXPOSURE', 'INDOOR_ENVIRONMENT', 'MANUAL_HANDLING',
    'BURNS_SCALDS', 'KITCHEN_CUT_EQUIPMENT', 'CLEANING_CHEMICAL',
  ],
  TRANSPORTATION: [
    'GAS_CHEMICAL_LEAK', 'MACHINE_MALFUNCTION', 'OIL_LEAKAGE',
    'STRUCTURAL_DAMAGE', 'WORK_AT_HEIGHT', 'MOBILE_PLANT',
    'MANUAL_HANDLING', 'ROAD_COLLISION', 'DRIVER_FATIGUE',
    'CARGO_SECUREMENT', 'VEHICLE_MAINTENANCE', 'HAZMAT_TRANSPORT',
  ],
  OTHER: [],
};

function applyMigration6(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS hazard_categories (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      legacy_label TEXT,
      is_universal INTEGER NOT NULL DEFAULT 0 CHECK (is_universal IN (0, 1)),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ) STRICT;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_hazard_categories_legacy_label
      ON hazard_categories(legacy_label)
      WHERE legacy_label IS NOT NULL;

    CREATE TABLE IF NOT EXISTS industry_hazard_categories (
      industry_id INTEGER NOT NULL,
      hazard_category_id INTEGER NOT NULL,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (industry_id, hazard_category_id),
      FOREIGN KEY (industry_id)
        REFERENCES industries(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
      FOREIGN KEY (hazard_category_id)
        REFERENCES hazard_categories(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS hazard_category_localizations (
      hazard_category_id INTEGER NOT NULL,
      locale TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (hazard_category_id, locale),
      FOREIGN KEY (hazard_category_id)
        REFERENCES hazard_categories(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_industry_hazard_categories_category
      ON industry_hazard_categories(hazard_category_id, industry_id);
    CREATE INDEX IF NOT EXISTS idx_hazard_localizations_locale
      ON hazard_category_localizations(locale, hazard_category_id);
  `);

  const insertCategory = database.prepare(`
    INSERT INTO hazard_categories (code, legacy_label, is_universal)
    VALUES (?, ?, ?)
    ON CONFLICT(code) DO NOTHING
  `);
  const insertLocalization = database.prepare(`
    INSERT INTO hazard_category_localizations (
      hazard_category_id, locale, label
    ) VALUES (?, ?, ?)
    ON CONFLICT(hazard_category_id, locale) DO NOTHING
  `);
  const findCategory = database.prepare(
    'SELECT id FROM hazard_categories WHERE code = ?',
  );

  for (const [code, legacyLabel, isUniversal, english, hindi, marathi] of CATEGORIES) {
    insertCategory.run(code, legacyLabel, isUniversal ? 1 : 0);
    const category = findCategory.get(code);
    insertLocalization.run(category.id, 'en', english);
    insertLocalization.run(category.id, 'hi', hindi);
    insertLocalization.run(category.id, 'mr', marathi);
  }

  const findIndustry = database.prepare(
    'SELECT id FROM industries WHERE code = ?',
  );
  const insertMapping = database.prepare(`
    INSERT INTO industry_hazard_categories (
      industry_id, hazard_category_id, display_order
    ) VALUES (?, ?, ?)
    ON CONFLICT(industry_id, hazard_category_id) DO NOTHING
  `);

  for (const [industryCode, categoryCodes] of Object.entries(INDUSTRY_MAPPINGS)) {
    const industry = findIndustry.get(industryCode);
    if (!industry) {
      throw new Error(`Industry ${industryCode} is missing during migration 6`);
    }

    categoryCodes.forEach((categoryCode, index) => {
      const category = findCategory.get(categoryCode);
      if (!category) {
        throw new Error(`Hazard category ${categoryCode} is missing during migration 6`);
      }
      insertMapping.run(industry.id, category.id, index + 1);
    });
  }
}

module.exports = { applyMigration6, CATEGORIES, INDUSTRY_MAPPINGS };
