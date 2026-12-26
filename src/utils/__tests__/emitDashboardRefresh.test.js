const emitDashboardRefresh = require('../emitDashboardRefresh');

describe('emitDashboardRefresh', () => {
  it('emits dashboard:refresh to the clinic room when io and clinicId are present', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const io = { to };
    const req = { app: { get: jest.fn().mockReturnValue(io) } };

    emitDashboardRefresh(req, 'clinic-1');

    expect(req.app.get).toHaveBeenCalledWith('io');
    expect(to).toHaveBeenCalledWith('clinic:clinic-1');
    expect(emit).toHaveBeenCalledWith('dashboard:refresh');
  });

  it('no-ops when io is missing', () => {
    const req = { app: { get: jest.fn().mockReturnValue(null) } };
    expect(() => emitDashboardRefresh(req, 'clinic-1')).not.toThrow();
    expect(req.app.get).toHaveBeenCalledWith('io');
  });

  it('no-ops when clinicId is missing', () => {
    const emit = jest.fn();
    const io = { to: jest.fn().mockReturnValue({ emit }) };
    const req = { app: { get: jest.fn().mockReturnValue(io) } };

    emitDashboardRefresh(req, undefined);

    expect(io.to).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
