const { getDoctors } = require('../doctorController');
const { fetchDoctors } = require('../../utils/doctorQuery');

jest.mock('../../utils/doctorQuery');

function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

describe('doctorController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns doctors with count and pagination', async () => {
    const result = {
      data: [
        { _id: 'doc-1', name: 'Dr. Rajesh Sharma', email: 'doctor@vaidya.com', phone: '+91-9000000000' },
      ],
      count: 1,
      pagination: { total: 1, page: 1, pages: 1, limit: 50 },
    };
    fetchDoctors.mockResolvedValue(result);

    const req = { query: {}, clinicId: 'clinic-a' };
    const res = createRes();
    const next = jest.fn();

    await getDoctors(req, res, next);

    expect(fetchDoctors).toHaveBeenCalledWith({ page: undefined, limit: undefined, search: undefined, clinicId: 'clinic-a' });
    expect(res.json).toHaveBeenCalledWith({ success: true, ...result });
    expect(next).not.toHaveBeenCalled();
  });

  it('passes query params to fetchDoctors', async () => {
    fetchDoctors.mockResolvedValue({ data: [], count: 0, pagination: { total: 0, page: 2, pages: 0, limit: 10 } });

    const req = { query: { page: '2', limit: '10', search: 'Rajesh' }, clinicId: 'clinic-a' };
    const res = createRes();
    const next = jest.fn();

    await getDoctors(req, res, next);

    expect(fetchDoctors).toHaveBeenCalledWith({ page: '2', limit: '10', search: 'Rajesh', clinicId: 'clinic-a' });
    expect(res.json).toHaveBeenCalled();
  });

  it('calls next on error', async () => {
    const error = new Error('DB failure');
    fetchDoctors.mockRejectedValue(error);

    const req = { query: {}, clinicId: 'clinic-a' };
    const res = createRes();
    const next = jest.fn();

    await getDoctors(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
  });

  it('does not let a doctor account list other clinics', async () => {
    fetchDoctors.mockResolvedValue({ data: [] });

    const req = { query: {}, clinicId: 'clinic-a', user: { role: { slug: 'doctor' } } };

    await getDoctors(req, createRes(), jest.fn());

    expect(fetchDoctors.mock.calls[0][0].clinicId).toBe('clinic-a');
  });

  it('refuses a request with no clinic', async () => {
    const res = createRes();

    await getDoctors({ query: {} }, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(403);
    expect(fetchDoctors).not.toHaveBeenCalled();
  });
});
