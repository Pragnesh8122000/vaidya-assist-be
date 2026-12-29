const {
  createRole,
  updateRole,
  deleteRole,
  getRoles,
  getUsers,
  createUser,
  updateUser,
  deleteUser,
} = require('../userController');
const User = require('../../models/User');
const Role = require('../../models/Role');

jest.mock('../../models/User');
jest.mock('../../models/Role');

function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

describe('userController role allowlists (SEC-7)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('createRole builds from allow-list only; strips _id / __v / timestamps', async () => {
    const created = { _id: 'role-id', name: 'Nurse', slug: 'nurse' };
    Role.create.mockResolvedValue(created);
    Role.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({ _id: 'role-id', name: 'Nurse' }),
    });

    const req = {
      body: {
        name: 'Nurse',
        slug: 'nurse',
        description: 'Ward nurse',
        permissions: ['perm-1'],
        _id: 'forged',
        __v: 0,
        createdAt: '2020-01-01',
        unknownField: 'evil',
      },
    };
    const res = createRes();
    const next = jest.fn();

    await createRole(req, res, next);

    expect(Role.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Nurse',
        slug: 'nurse',
        description: 'Ward nurse',
        permissions: ['perm-1'],
      }),
    );
    const payload = Role.create.mock.calls[0][0];
    expect(payload._id).toBeUndefined();
    expect(payload.__v).toBeUndefined();
    expect(payload.createdAt).toBeUndefined();
    expect(payload.unknownField).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('updateRole allow-lists the update payload', async () => {
    Role.findByIdAndUpdate.mockReturnValue({
      populate: jest.fn().mockResolvedValue({ _id: 'role-id', name: 'Nurse 2' }),
    });

    const req = {
      params: { id: 'role-id' },
      body: {
        name: 'Nurse 2',
        _id: 'forged',
        __v: 0,
        unknownField: 'evil',
      },
    };
    const res = createRes();
    const next = jest.fn();

    await updateRole(req, res, next);

    expect(Role.findByIdAndUpdate).toHaveBeenCalledWith(
      'role-id',
      { name: 'Nurse 2' },
      { new: true }
    );
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('deleteRole refuses when users are still assigned', async () => {
    User.countDocuments.mockResolvedValue(2);

    const req = { params: { id: 'role-id' } };
    const res = createRes();
    const next = jest.fn();

    await deleteRole(req, res, next);

    expect(User.countDocuments).toHaveBeenCalledWith({ role: 'role-id' });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(Role.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('getRoles returns all roles populated with permissions', async () => {
    Role.find.mockReturnValue({
      populate: jest.fn().mockResolvedValue([{ _id: 'role-id', name: 'Nurse' }]),
    });

    const req = {};
    const res = createRes();
    const next = jest.fn();

    await getRoles(req, res, next);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, data: [{ _id: 'role-id', name: 'Nurse' }] })
    );
  });
});

// A doctor account comes from public sign-up, so it must stay inside its clinic.
describe('userController clinic isolation', () => {
  const doctorA = (extra = {}) => ({
    query: {},
    params: { id: 'staff.of.b' },
    body: {},
    clinicId: 'clinic-a',
    user: { _id: 'doctor-a', role: { slug: 'doctor' } },
    ...extra,
  });

  const listChain = () => ({
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue([]),
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getUsers lists only the doctor\'s own clinic', async () => {
    User.countDocuments.mockResolvedValue(0);
    User.find.mockReturnValue(listChain());

    await getUsers(doctorA({ query: { clinicId: 'clinic-b' } }), createRes(), jest.fn());

    expect(User.countDocuments).toHaveBeenCalledWith({ clinicId: 'clinic-a' });
    expect(User.find).toHaveBeenCalledWith({ clinicId: 'clinic-a' });
  });

  it('createUser ignores a clinicId in the body', async () => {
    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue({ _id: 'new-id' });
    User.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue({ _id: 'new-id' }) });

    await createUser(doctorA({ body: { name: 'N', email: 'n@x.com', password: 'secret1', clinicId: 'clinic-b' } }), createRes(), jest.fn());

    expect(User.create.mock.calls[0][0].clinicId).toBe('clinic-a');
  });

  it('updateUser cannot reach another clinic\'s user', async () => {
    User.findOneAndUpdate.mockReturnValue({ populate: jest.fn().mockResolvedValue(null) });
    const res = createRes();

    await updateUser(doctorA({ body: { isActive: false } }), res, jest.fn());

    expect(User.findOneAndUpdate.mock.calls[0][0].clinicId).toBe('clinic-a');
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('deleteUser cannot reach another clinic\'s user', async () => {
    User.findOneAndDelete.mockResolvedValue(null);
    const res = createRes();

    await deleteUser(doctorA(), res, jest.fn());

    expect(User.findOneAndDelete.mock.calls[0][0].clinicId).toBe('clinic-a');
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it.each([
    ['getUsers', getUsers],
    ['createUser', createUser],
    ['updateUser', updateUser],
    ['deleteUser', deleteUser],
  ])('%s refuses a request with no clinic', async (name, handler) => {
    const res = createRes();

    await handler(doctorA({ clinicId: undefined }), res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(403);
    expect(User.find).not.toHaveBeenCalled();
    expect(User.create).not.toHaveBeenCalled();
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
    expect(User.findOneAndDelete).not.toHaveBeenCalled();
  });
});
