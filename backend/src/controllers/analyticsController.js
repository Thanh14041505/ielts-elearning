'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

// Controller chỉ ánh xạ HTTP; mọi quy tắc nằm ở analyticsService (xem phân quyền ở đó).
function createAnalyticsController({ analyticsService: s }) {
  return {
    overview: h(async (req, res) => res.json({ data: await s.overview() })),
    classAnalytics: h(async (req, res) => res.json({ data: await s.classAnalytics(req.auth, req.params.classId) })),
    assessmentResults: h(async (req, res) => res.json({ data: await s.assessmentResults(req.auth, req.params.assessmentId) })),
    myDashboard: h(async (req, res) => res.json({ data: await s.myDashboard(req.auth) })),
  };
}

module.exports = { createAnalyticsController };
