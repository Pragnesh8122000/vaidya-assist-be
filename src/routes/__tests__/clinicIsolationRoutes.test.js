const express = require('express');

// Every request is signed in as a doctor account, the kind public sign-up creates.
let mockUser;
jest.mock('../../middleware/auth', () => ({
  auth: (req, res, next) => {
    req.user = mockUser;
    req.clinicId = 'clinic-a';
    next();
  },
  checkPermission: () => (req, res, next) => next(),
}));
jest.mock('../../controllers/userController');
jest.mock('../../controllers/patientAppointmentController');
jest.mock('../../middleware/rateLimit', () => ({
  portalReadLimiter: (req, res, next) => next(),
  portalWriteLimiter: (req, res, next) => next(),
}));

const userController = require('../../controllers/userController');
const portalController = require('../../controllers/patientAppointmentController');

const ok = (req, res) => res.json({ success: true });

describe('clinic isolation routes', () => {
  let server;
  let base;

  beforeAll((done) => {
    const app = express();
    app.use('/api/users', require('../userRoutes'));
    app.use('/api/patient-portal', require('../patientAppointmentRoutes'));
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}/api`;
      done();
    });
  });

  afterAll((done) => {
    server.close(done);
  });

  beforeEach(() => {
    mockUser = { _id: 'doctor-a', role: { slug: 'doctor' } };
    for (const fn of Object.values(userController)) fn.mockImplementation(ok);
    for (const fn of Object.values(portalController)) fn.mockImplementation(ok);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['POST', '/users/roles'],
    ['PUT', '/users/roles/r1'],
    ['DELETE', '/users/roles/r1'],
  ])('%s %s is refused because roles are shared by all clinics', async (method, path) => {
    const res = await fetch(base + path, { method });

    expect(res.status).toBe(403);
    expect(userController.createRole).not.toHaveBeenCalled();
    expect(userController.updateRole).not.toHaveBeenCalled();
    expect(userController.deleteRole).not.toHaveBeenCalled();
  });

  it('GET /users/roles still works', async () => {
    const res = await fetch(`${base}/users/roles`);

    expect(res.status).toBe(200);
  });

  it.each([
    '/patient-portal/doctors',
    '/patient-portal/doctors/d1/slots',
  ])('GET %s is refused for an account with no patient profile', async (path) => {
    const res = await fetch(base + path);

    expect(res.status).toBe(404);
    expect(portalController.getDoctors).not.toHaveBeenCalled();
    expect(portalController.getAvailableSlots).not.toHaveBeenCalled();
  });

  it.each([
    '/patient-portal/doctors',
    '/patient-portal/doctors/d1/slots',
  ])('GET %s still works for a patient', async (path) => {
    mockUser = { _id: 'patient-1', role: { slug: 'patient' }, patientProfile: 'p1' };

    const res = await fetch(base + path);

    expect(res.status).toBe(200);
  });
});
