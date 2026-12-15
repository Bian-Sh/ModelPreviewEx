import { wrapCoordinate } from '../src/continuous-drag.js';

test.each([[1, -4, 100, 97], [98, 7, 100, 5], [50, -351, 100, 99], [98, 2, 100, 0], [4, 12, 0, 0]])(
  'wraps %s by %s over extent %s without discarding overshoot', (origin, delta, extent, expected) => {
    expect(wrapCoordinate(origin, delta, extent)).toBe(expected);
  },
);
