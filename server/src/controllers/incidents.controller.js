const {
  createIncidentSchema,
  incidentIdSchema,
  correctiveActionIdSchema,
  incidentQuerySchema,
  statusUpdateSchema,
  correctiveActionCreateSchema,
  correctiveActionStatusSchema,
} = require('../validation/incident.validation');
const { hazardCategoriesQuerySchema } = require('../validation/hazardCategories.validation');

function createIncidentsController(service) {
  return {
    async create(request, response, next) {
      try {
        const values = createIncidentSchema.parse(request.body);
        const data = service.create(values, request.tenantContext);
        response.status(201).json({
          success: true,
          message: 'Incident created',
          data,
        });
      } catch (error) {
        next(error);
      }
    },
    async list(request, response, next) {
      try {
        const filters = incidentQuerySchema.parse(request.query);
        const result = service.list(filters, request.tenantContext);
        response.status(200).json({
          success: true,
          data: result.data,
          pagination: result.pagination,
        });
      } catch (error) {
        next(error);
      }
    },
    async getById(request, response, next) {
      try {
        const id = incidentIdSchema.parse(request.params.id);
        const { locale } = hazardCategoriesQuerySchema.parse(request.query);
        const data = service.getById(id, request.tenantContext, locale);
        response.status(200).json({ success: true, data });
      } catch (error) {
        next(error);
      }
    },
    async updateStatus(request, response, next) {
      try {
        const id = incidentIdSchema.parse(request.params.id);
        const values = statusUpdateSchema.parse(request.body);
        const data = service.updateStatus(id, values, request.tenantContext);
        response.status(200).json({
          success: true,
          message: 'Incident status updated',
          data,
        });
      } catch (error) {
        next(error);
      }
    },
    async createCorrectiveAction(request, response, next) {
      try {
        const id = incidentIdSchema.parse(request.params.id);
        const values = correctiveActionCreateSchema.parse(request.body);
        const data = service.createCorrectiveAction(id, values, request.tenantContext);
        response.status(201).json({
          success: true,
          message: 'Corrective action created',
          data,
        });
      } catch (error) {
        next(error);
      }
    },
    async updateCorrectiveActionStatus(request, response, next) {
      try {
        const id = incidentIdSchema.parse(request.params.id);
        const actionId = correctiveActionIdSchema.parse(request.params.actionId);
        const values = correctiveActionStatusSchema.parse(request.body);
        const data = service.updateCorrectiveActionStatus(
          id,
          actionId,
          values.status,
          request.tenantContext,
        );
        response.status(200).json({
          success: true,
          message: 'Corrective action status updated',
          data,
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

module.exports = { createIncidentsController };
