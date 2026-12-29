const { fetchDoctors } = require('../utils/doctorQuery');

// Get all doctors (accessible to any authenticated user)
exports.getDoctors = async (req, res, next) => {
  try {
    // Every caller sees only their own clinic. fetchDoctors lists all clinics
    // when clinicId is empty, so refuse instead of passing that through.
    if (!req.clinicId) {
      return res.status(403).json({ success: false, message: 'No clinic associated with this account.' });
    }

    const { page, limit, search } = req.query;
    const result = await fetchDoctors({ page, limit, search, clinicId: req.clinicId });

    res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};
