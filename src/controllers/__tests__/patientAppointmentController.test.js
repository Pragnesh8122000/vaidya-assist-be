const {
  getDoctors,
  bookAppointment,
  getPatientAppointments,
  getAppointmentDetails,
  cancelAppointment,
  rescheduleAppointment,
} = require('../patientAppointmentController');
const User = require('../../models/User');
const Patient = require('../../models/Patient');
const Appointment = require('../../models/Appointment');
const { fetchDoctors } = require('../../utils/doctorQuery');
const { isSlotTaken, SLOT_TAKEN_MESSAGE } = require('../../utils/appointmentSlots');

jest.mock('../../models/User');
jest.mock('../../models/Patient');
jest.mock('../../models/Appointment');
jest.mock('../../utils/doctorQuery');
jest.mock('../../utils/appointmentSlots', () => ({
  SLOT_TAKEN_MESSAGE: 'This time slot is already booked.',
  DEFAULT_SLOT_GRID: [],
  isSlotTaken: jest.fn(),
  getBookedTimes: jest.fn(),
}));

// A future date (today + 7 days, YYYY-MM-DD) used wherever a valid upcoming
// booking date is needed. Hardcoded dates rot as the clock advances and start
// hitting the past-date guard (audit FE/BE test rot).
function futureDate(daysAhead = 7) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

function createQueryChain(result, { populateCalls = 1, hasSort = false, hasSkipLimit = false } = {}) {
  let count = 0;
  // BE-12: the patient-appointments query is now
  //   find().populate().sort().skip().limit()
  // Each chained call returns the next link; the terminal call resolves.
  const limitChain = { limit: jest.fn().mockResolvedValue(result) };
  const skipChain = {
    skip: jest.fn().mockImplementation(() => (hasSkipLimit ? limitChain : Promise.resolve(result))),
  };
  const sortChain = {
    sort: jest.fn().mockImplementation(() => (hasSkipLimit ? skipChain : Promise.resolve(result))),
  };
  const chain = {
    populate: jest.fn().mockImplementation(() => {
      count += 1;
      return count === populateCalls
        ? (hasSort ? sortChain : Promise.resolve(result))
        : chain;
    }),
  };
  return chain;
}

describe('patientAppointmentController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getDoctors requires a patient profile and clinicId', async () => {
    Patient.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'pat-profile-id', clinicId: 'clinic-uuid' }),
    });
    const result = {
      data: [{ _id: 'doc-1', name: 'Dr. Rajesh', role: { slug: 'doctor' } }],
      count: 1,
      pagination: { total: 1, page: 1, pages: 1, limit: 50 },
    };
    fetchDoctors.mockResolvedValue(result);

    const req = { query: { search: 'Rajesh' }, user: { _id: 'pat-id', patientProfile: 'pat-profile-id' } };
    const res = createRes();
    const next = jest.fn();

    await getDoctors(req, res, next);

    expect(fetchDoctors).toHaveBeenCalledWith({ search: 'Rajesh', clinicId: 'clinic-uuid' });
    expect(res.json).toHaveBeenCalledWith({ success: true, ...result });
    expect(next).not.toHaveBeenCalled();
  });

  it('getDoctors rejects patients without a clinicId', async () => {
    Patient.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'pat-profile-id', clinicId: null }),
    });

    const req = { query: {}, user: { _id: 'pat-id', patientProfile: 'pat-profile-id' } };
    const res = createRes();
    const next = jest.fn();

    await getDoctors(req, res, next);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: false,
      message: expect.stringContaining('not assigned to a clinic'),
    }));
    expect(fetchDoctors).not.toHaveBeenCalled();
  });

  it('bookAppointment validates required fields', async () => {
    const req = {
      body: { doctorId: 'doc-id' },
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      clinicId: 'clinic-uuid',
    };
    const res = createRes();
    const next = jest.fn();

    await bookAppointment(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: false,
      message: 'Doctor, date and time are required.',
    }));
  });

  it('bookAppointment creates appointment with doctor clinicId', async () => {
    const doctor = {
      _id: 'doc-id',
      name: 'Dr. Rajesh',
      role: { slug: 'doctor' },
      clinicId: 'clinic-uuid',
    };
    const created = { _id: 'apt-id' };
    const populated = { _id: 'apt-id', doctor: { name: 'Dr. Rajesh' } };

    User.findById.mockReturnValue(createQueryChain(doctor));
    Patient.findById.mockResolvedValue({ _id: 'pat-profile-id', name: 'Test Patient', clinicId: 'clinic-uuid', dependents: [] });
    Appointment.findOne.mockResolvedValue(null);
    Appointment.create.mockResolvedValue(created);
    Appointment.findById.mockReturnValue(createQueryChain(populated));

    const req = {
      body: { doctorId: 'doc-id', date: futureDate(), time: '10:00', reason: 'Checkup' },
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      clinicId: 'clinic-uuid',
    };
    const res = createRes();
    const next = jest.fn();

    await bookAppointment(req, res, next);

    expect(Appointment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        patient: 'pat-profile-id',
        doctor: 'doc-id',
        time: '10:00',
        reason: 'Checkup',
        clinicId: 'clinic-uuid',
      }),
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('bookAppointment rejects past dates', async () => {
    const req = {
      body: { doctorId: 'doc-id', date: '2020-01-01', time: '10:00' },
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
    };
    const res = createRes();
    const next = jest.fn();

    await bookAppointment(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Cannot book an appointment in the past.',
    }));
  });

  it('bookAppointment emits dashboard:refresh to the doctor clinic', async () => {
    const doctor = {
      _id: 'doc-id',
      name: 'Dr. Rajesh',
      role: { slug: 'doctor' },
      clinicId: 'clinic-uuid',
    };
    const created = { _id: 'apt-id' };
    const populated = { _id: 'apt-id', doctor: { name: 'Dr. Rajesh' } };

    User.findById.mockReturnValue(createQueryChain(doctor));
    Patient.findById.mockResolvedValue({ _id: 'pat-profile-id', name: 'Test Patient', clinicId: 'clinic-uuid', dependents: [] });
    Appointment.findOne.mockResolvedValue(null);
    Appointment.create.mockResolvedValue(created);
    Appointment.findById.mockReturnValue(createQueryChain(populated));

    const ioEmit = jest.fn();
    const ioTo = jest.fn().mockReturnValue({ emit: ioEmit });

    const req = {
      body: { doctorId: 'doc-id', date: futureDate(), time: '10:00', reason: 'Checkup' },
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      app: { get: jest.fn().mockReturnValue({ to: ioTo }) },
    };
    const res = createRes();
    const next = jest.fn();

    await bookAppointment(req, res, next);

    expect(ioTo).toHaveBeenCalledWith('clinic:clinic-uuid');
    expect(ioEmit).toHaveBeenCalledWith('dashboard:refresh');
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('getPatientAppointments returns patient appointments', async () => {
    const appointments = [{ _id: 'apt-1' }];
    // BE-12: pagination now chains .sort().skip().limit() and calls countDocuments.
    Appointment.find.mockReturnValue(
      createQueryChain(appointments, { hasSort: true, hasSkipLimit: true }),
    );
    Appointment.countDocuments.mockResolvedValue(1);

    const req = {
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      query: {},
    };
    const res = createRes();
    const next = jest.fn();

    await getPatientAppointments(req, res, next);

    expect(Appointment.find).toHaveBeenCalledWith({ patient: 'pat-profile-id', deletedAt: null });
    expect(Appointment.countDocuments).toHaveBeenCalledWith({ patient: 'pat-profile-id', deletedAt: null });
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: appointments,
      pagination: {
        page: 1,
        limit: 50,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
      },
    });
  });

  it('getPatientAppointments honours page/limit query params (BE-12)', async () => {
    const appointments = [{ _id: 'apt-2' }];
    Appointment.find.mockReturnValue(
      createQueryChain(appointments, { hasSort: true, hasSkipLimit: true }),
    );
    Appointment.countDocuments.mockResolvedValue(25);

    const req = {
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      query: { page: '2', limit: '10' },
    };
    const res = createRes();
    const next = jest.fn();

    await getPatientAppointments(req, res, next);

    expect(Appointment.find).toHaveBeenCalledWith({ patient: 'pat-profile-id', deletedAt: null });
    expect(Appointment.countDocuments).toHaveBeenCalledWith({ patient: 'pat-profile-id', deletedAt: null });
    // page 2, limit 10, 25 total → 3 pages, no next page after page 2... actually
    // page 2 of 3 with limit 10 has a page 3, so hasNextPage is true.
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: appointments,
      pagination: expect.objectContaining({ page: 2, limit: 10, total: 25, totalPages: 3, hasNextPage: true }),
    }));
  });

  it('cancelAppointment sets status, audit trail and emits to rooms', async () => {
    const appointment = {
      _id: 'apt-id',
      patient: 'pat-profile-id',
      doctor: 'doc-id',
      clinicId: 'clinic-uuid',
      status: 'Waiting',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const populated = {
      _id: 'apt-id',
      status: 'Cancelled',
      clinicId: 'clinic-uuid',
      doctor: { _id: 'doc-id', name: 'Dr. Rajesh' },
      patient: { _id: 'pat-profile-id', name: 'Test Patient', phone: '+91-99999-99999' },
    };

    Appointment.findOne.mockResolvedValue(appointment);
    Appointment.findById.mockReturnValue(createQueryChain(populated, { populateCalls: 2 }));

    const ioEmit = jest.fn();
    const ioTo = jest.fn().mockReturnValue({ emit: ioEmit });

    const req = {
      params: { id: 'apt-id' },
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      app: { get: jest.fn().mockReturnValue({ to: ioTo }) },
    };
    const res = createRes();
    const next = jest.fn();

    await cancelAppointment(req, res, next);

    expect(appointment.status).toBe('Cancelled');
    expect(appointment.lastStatusChangedBy).toBe('pat-id');
    expect(appointment.lastStatusChangedAt).toBeInstanceOf(Date);
    expect(appointment.save).toHaveBeenCalled();
    expect(ioTo).toHaveBeenCalledWith('user:doc-id');
    expect(ioTo).toHaveBeenCalledWith('user:pat-id');
    expect(ioTo).toHaveBeenCalledWith('clinic:clinic-uuid');
    expect(ioEmit).toHaveBeenCalledWith('dashboard:refresh');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: populated }));
    expect(next).not.toHaveBeenCalled();
  });

  it('rescheduleAppointment updates date/time, audit trail and emits to rooms', async () => {
    const newDate = futureDate();
    const appointment = {
      _id: 'apt-id',
      patient: 'pat-profile-id',
      doctor: 'doc-id',
      clinicId: 'clinic-uuid',
      status: 'Waiting',
      date: new Date(),
      time: '10:00',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const populated = {
      _id: 'apt-id',
      clinicId: 'clinic-uuid',
      doctor: { _id: 'doc-id', name: 'Dr. Rajesh' },
      patient: { _id: 'pat-profile-id', name: 'Test Patient', phone: '+91-99999-99999' },
    };

    Appointment.findOne.mockResolvedValue(appointment);
    Appointment.findById.mockReturnValue(createQueryChain(populated, { populateCalls: 2 }));
    isSlotTaken.mockResolvedValue(false);

    const ioEmit = jest.fn();
    const ioTo = jest.fn().mockReturnValue({ emit: ioEmit });

    const req = {
      params: { id: 'apt-id' },
      body: { date: newDate, time: '14:30' },
      user: { _id: 'pat-id', patientProfile: 'pat-profile-id' },
      app: { get: jest.fn().mockReturnValue({ to: ioTo }) },
    };
    const res = createRes();
    const next = jest.fn();

    await rescheduleAppointment(req, res, next);

    expect(appointment.time).toBe('14:30');
    expect(appointment.lastStatusChangedBy).toBe('pat-id');
    expect(appointment.lastStatusChangedAt).toBeInstanceOf(Date);
    expect(appointment.save).toHaveBeenCalled();
    expect(isSlotTaken).toHaveBeenCalledWith('doc-id', newDate, '14:30', 'apt-id');
    expect(ioTo).toHaveBeenCalledWith('user:doc-id');
    expect(ioTo).toHaveBeenCalledWith('user:pat-id');
    expect(ioTo).toHaveBeenCalledWith('clinic:clinic-uuid');
    expect(ioEmit).toHaveBeenCalledWith('dashboard:refresh');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: populated }));
    expect(next).not.toHaveBeenCalled();
  });
});
