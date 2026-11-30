function createDashboardController(service) {
  return {
    summary(request, response, next) {
      try {
        const data = service.summary(request.tenantContext);
        response.status(200).json({ success: true, data });
      } catch (error) {
        next(error);
      }
    },
  };
}

module.exports = { createDashboardController };
