const { teamsQuerySchema } = require('../validation/incident.validation');

function createTeamsController(service) {
  return function getTeams(request, response, next) {
    try {
      const { departmentId } = teamsQuerySchema.parse(request.query);
      const data = service.list(request.tenantContext, departmentId);
      response.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { createTeamsController };
