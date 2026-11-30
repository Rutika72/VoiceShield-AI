const { hazardCategoriesQuerySchema } = require('../validation/hazardCategories.validation');

function createHazardCategoriesController(service) {
  return {
    list(request, response, next) {
      try {
        const { locale } = hazardCategoriesQuerySchema.parse(request.query);
        const data = service.list(request.tenantContext, locale);
        response.status(200).json({ success: true, data });
      } catch (error) {
        next(error);
      }
    },
  };
}

module.exports = { createHazardCategoriesController };
