const setupSocket = require('..');

test('users:getOnline lists only the requester\'s clinic', () => {
  let onConnection;
  setupSocket({
    use: jest.fn(),
    on: (event, handler) => { onConnection = handler; },
    to: () => ({ emit: jest.fn() }),
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});

  const connect = (userId, clinicId) => {
    const handlers = {};
    const socket = {
      id: `socket-${userId}`,
      user: { _id: userId, name: userId, clinicId },
      join: jest.fn(),
      emit: jest.fn(),
      on: (event, handler) => { handlers[event] = handler; },
    };
    onConnection(socket);
    return { socket, handlers };
  };

  const mine = connect('doctor-a', 'clinic-a');
  connect('assistant-a', 'clinic-a');
  connect('doctor-b', 'clinic-b');
  mine.handlers['users:getOnline']();

  expect(mine.socket.emit).toHaveBeenCalledWith('users:online', ['doctor-a', 'assistant-a']);
});
