const { departmentsQuerySchema } = require('../validation/incident.validation');

function createDepartmentsController(service) {
  return function getDepartments(request, response, next) {
    try {
      departmentsQuerySchema.parse(request.query);
      const data = service.list(request.tenantContext);
      response.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { createDepartmentsController };
