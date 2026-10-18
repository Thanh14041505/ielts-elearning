'use strict';
const { asyncHandler } = require('../utils/asyncHandler');

function createHealthController({ healthService }) {
  return {
    check: asyncHandler(async (req, res) => {
      const { healthy, body } = await healthService.check();
      // 503 để load balancer / monitor nhận biết dịch vụ không sẵn sàng.
      res.status(healthy ? 200 : 503).json({ data: body });
    }),
  };
}

module.exports = { createHealthController };
