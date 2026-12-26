/**
 * Emit a lightweight refresh signal to every staff socket in the same clinic.
 * The event carries no payload, so no PHI leaves the authenticated endpoints.
 * Defensively handles missing req.app (some tests don't provide it).
 *
 * @param {import('express').Request} req
 * @param {string} [clinicId]
 */
function emitDashboardRefresh(req, clinicId) {
  const io = req.app?.get('io');
  if (!io || !clinicId) return;
  io.to(`clinic:${clinicId}`).emit('dashboard:refresh');
}

module.exports = emitDashboardRefresh;
