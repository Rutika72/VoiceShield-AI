const { AppError } = require('../utils/AppError');

function createTenantContextMiddleware(
  database,
  { organizationCode = 'DEMO', worksiteCode = 'MAIN' } = {},
) {
  const findContext = database.prepare(`
    SELECT o.id AS organizationId,
           o.code AS organizationCode,
           o.name AS organizationName,
           w.id AS worksiteId,
           w.code AS worksiteCode,
           w.name AS worksiteName,
           w.industry_id AS industryId,
           i.code AS industryCode
    FROM organizations o
    JOIN worksites w ON w.organization_id = o.id
    JOIN industries i ON i.id = w.industry_id
    WHERE o.code = ? AND w.code = ? AND w.is_active = 1
  `);

  return function tenantContext(request, response, next) {
    try {
      const context = findContext.get(organizationCode, worksiteCode);
      if (!context) {
        throw new AppError(
          'Configured demo organization or worksite is unavailable',
          503,
          'TENANT_CONTEXT_UNAVAILABLE',
        );
      }
      request.tenantContext = context;
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { createTenantContextMiddleware };
