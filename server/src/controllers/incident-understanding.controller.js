const {
  incidentUnderstandingRequestSchema,
} = require('../intelligence/incident-understanding.schema');

function createIncidentUnderstandingController(service) {
  return async function understandIncident(request, response, next) {
    try {
      const values = incidentUnderstandingRequestSchema.parse(request.body);
      const data = await service.understand(values, request.tenantContext);
      response.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { createIncidentUnderstandingController };
