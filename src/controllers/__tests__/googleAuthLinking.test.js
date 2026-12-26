/**
 * First Google sign-in on a password account, against the real User model so
 * the test sees what would be written to the database.
 */
const mockVerifyIdToken = jest.fn();
jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({ verifyIdToken: mockVerifyIdToken })),
}));
jest.mock('../../utils/token', () => ({
  generateToken: jest.fn().mockReturnValue('mock-jwt-token'),
  generateRefreshToken: jest.fn().mockReturnValue('mock-refresh-token'),
}));

const mongoose = require('mongoose');
const User = require('../../models/User');
const { googleAuth } = require('../googleAuthController');

function storedUser(overrides = {}) {
  // Loaded the way the controller loads it: password not selected.
  return User.hydrate({
    _id: new mongoose.Types.ObjectId(),
    name: 'Test Patient',
    email: 'patient@example.com',
    role: new mongoose.Types.ObjectId(),
    doctorId: 'd-1',
    clinicId: 'c-1',
    username: 'test.patient',
    isActive: true,
    authProvider: 'password',
    ...overrides,
  }, { password: 0 });
}

async function signInWithGoogle(user) {
  const writes = [];
  jest.spyOn(user, 'save').mockImplementation(async function save() {
    await this.validate();
    writes.push(this.getChanges());
    return this;
  });
  jest.spyOn(User, 'findOne').mockReturnValue({ populate: jest.fn().mockResolvedValue(user) });
  jest.spyOn(User, 'findById').mockReturnValue({
    select: () => ({ populate: jest.fn().mockResolvedValue(user) }),
  });
  mockVerifyIdToken.mockResolvedValue({
    getPayload: () => ({ sub: 'google-1', email: 'patient@example.com', email_verified: true }),
  });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  const next = jest.fn();

  await googleAuth({ body: { idToken: 'valid' } }, res, next);

  expect(next).not.toHaveBeenCalled();
  expect(res.status).toHaveBeenCalledWith(200);
  return writes[0];
}

describe('first Google sign-in on a password account', () => {
  it('removes the stored password and keeps only Google sign-in', async () => {
    const changes = await signInWithGoogle(storedUser());

    expect(changes.$unset).toHaveProperty('password');
    expect(changes.$set).toMatchObject({ authProvider: 'google', googleId: 'google-1' });
  });

  it('leaves an account that is already linked as it was', async () => {
    const changes = await signInWithGoogle(storedUser({ authProvider: 'both', googleId: 'google-1' }));

    expect(changes.$unset?.password).toBeUndefined();
    expect(changes.$set?.authProvider).toBeUndefined();
  });
});
