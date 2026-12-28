jest.mock('../../models/Notification');

const Notification = require('../../models/Notification');
const { markAsRead } = require('../notificationController');

test('markAsRead only touches the requester\'s own notification', async () => {
  Notification.findOneAndUpdate.mockResolvedValue(null);
  const res = { json: jest.fn() };

  await markAsRead({ params: { id: 'n1' }, user: { _id: 'user-a' } }, res, jest.fn());

  expect(Notification.findOneAndUpdate).toHaveBeenCalledWith(
    { _id: 'n1', user: 'user-a' },
    { read: true }
  );
  expect(Notification.findByIdAndUpdate).not.toHaveBeenCalled();
});
