const { AppError } = require('../utils/AppError');

class HazardCategoriesService {
  constructor(repository) {
    this.repository = repository;
  }

  list(tenant, locale = 'en') {
    return this.repository.listAvailable(tenant.industryId, locale);
  }

  resolveSelection(values, tenant) {
    const hasLegacyLabel = values.hazardCategory !== undefined;
    const hasCode = values.hazardCategoryCode !== undefined;
    const code = hasCode ? values.hazardCategoryCode : (!hasLegacyLabel ? 'OTHER' : undefined);

    const byCode = code
      ? this.repository.findAvailableByCode(code, tenant.industryId)
      : undefined;
    const byLegacyLabel = hasLegacyLabel
      ? this.repository.findAvailableByLegacyLabel(values.hazardCategory, tenant.industryId)
      : undefined;

    if ((code && !byCode) || (hasLegacyLabel && !byLegacyLabel)) {
      throw new AppError(
        'Hazard category is unknown, inactive, or unavailable for this industry',
        422,
        'HAZARD_CATEGORY_UNAVAILABLE',
      );
    }

    if (byCode && byLegacyLabel && byCode.id !== byLegacyLabel.id) {
      throw new AppError(
        'Hazard category code and legacy label do not match',
        422,
        'HAZARD_CATEGORY_MISMATCH',
      );
    }

    const category = byCode || byLegacyLabel;
    return {
      id: category.id,
      code: category.code,
      compatibilityLabel: category.legacyLabel || category.englishLabel || category.code,
    };
  }

  resolveFilter(filters, tenant) {
    if (filters.hazardCategory === undefined && filters.hazardCategoryCode === undefined) {
      return filters;
    }
    const category = this.resolveSelection(filters, tenant);
    return { ...filters, hazardCategoryId: category.id };
  }
}

module.exports = { HazardCategoriesService };
