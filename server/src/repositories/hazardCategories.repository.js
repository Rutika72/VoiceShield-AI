class HazardCategoriesRepository {
  constructor(database) {
    this.database = database;
  }

  listAvailable(industryId, locale) {
    return this.database.prepare(`
      SELECT category.id,
             category.code,
             category.legacy_label AS legacyLabel,
             category.is_universal AS isUniversal,
             COALESCE(localized.label, english.label, category.code) AS label,
             COALESCE(localized.description, english.description) AS description,
             COALESCE(mapping.display_order, 0) AS displayOrder
      FROM hazard_categories category
      LEFT JOIN hazard_category_localizations localized
        ON localized.hazard_category_id = category.id
       AND localized.locale = ?
      LEFT JOIN hazard_category_localizations english
        ON english.hazard_category_id = category.id
       AND english.locale = 'en'
      LEFT JOIN industry_hazard_categories mapping
        ON mapping.hazard_category_id = category.id
       AND mapping.industry_id = ?
      WHERE category.is_active = 1
        AND (
          category.is_universal = 1
          OR category.code = 'OTHER'
          OR mapping.industry_id IS NOT NULL
        )
      ORDER BY category.is_universal DESC, displayOrder, label COLLATE NOCASE ASC,
               category.code ASC
    `).all(locale, industryId);
  }

  findAvailableByCode(code, industryId) {
    return this.database.prepare(`
      SELECT category.id,
             category.code,
             category.legacy_label AS legacyLabel,
             category.is_universal AS isUniversal,
             english.label AS englishLabel
      FROM hazard_categories category
      LEFT JOIN hazard_category_localizations english
        ON english.hazard_category_id = category.id
       AND english.locale = 'en'
      WHERE category.code = ?
        AND category.is_active = 1
        AND (
          category.is_universal = 1
          OR category.code = 'OTHER'
          OR EXISTS (
            SELECT 1
            FROM industry_hazard_categories mapping
            WHERE mapping.industry_id = ?
              AND mapping.hazard_category_id = category.id
          )
        )
    `).get(code, industryId);
  }

  findAvailableByLegacyLabel(label, industryId) {
    return this.database.prepare(`
      SELECT category.id,
             category.code,
             category.legacy_label AS legacyLabel,
             category.is_universal AS isUniversal,
             english.label AS englishLabel
      FROM hazard_categories category
      LEFT JOIN hazard_category_localizations english
        ON english.hazard_category_id = category.id
       AND english.locale = 'en'
      WHERE category.is_active = 1
        AND (category.legacy_label = ? OR english.label = ?)
        AND (
          category.is_universal = 1
          OR category.code = 'OTHER'
          OR EXISTS (
            SELECT 1
            FROM industry_hazard_categories mapping
            WHERE mapping.industry_id = ?
              AND mapping.hazard_category_id = category.id
          )
        )
    `).get(label, label, industryId);
  }
}

module.exports = { HazardCategoriesRepository };
