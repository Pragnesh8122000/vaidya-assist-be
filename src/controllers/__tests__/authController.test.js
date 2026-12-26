/**
 * Patient sign-up, against the real models so their validation rules apply.
 * Only the database calls are replaced.
 */
jest.mock('../../utils/token', () => ({
  generateToken: jest.fn().mockReturnValue('mock-jwt-token'),
  generateRefreshToken: jest.fn().mockReturnValue('mock-refresh-token'),
}));

const User = require('../../models/User');
const Role = require('../../models/Role');
const Patient = require('../../models/Patient');
const errorHandler = require('../../middleware/errorHandler');
const { registerPatient } = require('../authController');

const body = (extra = {}) => ({
  name: 'New Patient', email: 'new@example.com', password: 'secret123', phone: '555',
  age: '30', gender: 'Female', address: 'Street 1', bloodGroup: 'O+', ...extra,
});

function createRes() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
}

async function register(requestBody) {
  const res = createRes();
  const req = { body: requestBody };
  await registerPatient(req, res, (err) => errorHandler(err, req, res, jest.fn()));
  return res;
}

describe('registerPatient', () => {
  let createdUser;

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(User, 'findOne').mockResolvedValue(null);
    jest.spyOn(Role, 'findOne').mockResolvedValue({ _id: '507f1f77bcf86cd799439011' });
    jest.spyOn(User, 'create').mockImplementation(async (data) => {
      createdUser = { ...data, _id: data._id || '507f1f77bcf86cd799439012', save: jest.fn(), ensureIdFields: jest.fn() };
      return createdUser;
    });
    jest.spyOn(User, 'findById').mockReturnValue({ populate: jest.fn().mockResolvedValue({ name: 'New Patient' }) });
    jest.spyOn(Patient, 'deleteOne').mockResolvedValue({ deletedCount: 1 });
    jest.spyOn(Patient, 'create').mockResolvedValue({ _id: '507f1f77bcf86cd799439013' });
  });

  it('creates the login and the patient record', async () => {
    const res = await register(body());

    expect(res.status).toHaveBeenCalledWith(201);
    expect(Patient.create.mock.calls[0][0]).toMatchObject({ user: createdUser._id, createdBy: createdUser._id });
    expect(createdUser.patientProfile).toBe('507f1f77bcf86cd799439013');
  });

  it.each([['male', 'Male'], ['FEMALE', 'Female'], [' other ', 'Other']])('accepts gender %p', async (given, saved) => {
    const res = await register(body({ gender: given }));

    expect(res.status).toHaveBeenCalledWith(201);
    expect(Patient.create.mock.calls[0][0].gender).toBe(saved);
  });

  it('treats a blank gender as not given', async () => {
    const res = await register(body({ gender: '' }));

    expect(res.status).toHaveBeenCalledWith(201);
    expect(Patient.create.mock.calls[0][0].gender).toBeUndefined();
  });

  it.each([['gender', 'unknown'], ['age', 'thirty']])('rejects a bad %s before saving a login', async (field, value) => {
    const res = await register(body({ [field]: value }));

    expect(res.status).toHaveBeenCalledWith(400);
    expect(User.create).not.toHaveBeenCalled();
    expect(Patient.create).not.toHaveBeenCalled();
  });

  it('saves no login when the patient record cannot be saved', async () => {
    Patient.create.mockRejectedValue(new Error('write failed'));

    const res = await register(body());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(User.create).not.toHaveBeenCalled();
  });

  it('removes the patient record again when the login cannot be saved', async () => {
    User.create.mockRejectedValue(new Error('write failed'));

    const res = await register(body());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(Patient.deleteOne).toHaveBeenCalledWith({ _id: '507f1f77bcf86cd799439013' });
  });
});
