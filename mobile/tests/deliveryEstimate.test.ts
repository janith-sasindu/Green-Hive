import { earliestDelivery } from '../src/utils/deliveryEstimate';
import { formatDateTime } from '../src/utils/format';

describe('transport offer delivery time', () => {
  const now = new Date(2027, 0, 2, 13, 7, 26);

  it.each([
    ['2027-01-03 at 08:00 AM', '3 Jan 2027, 8:01 AM'],
    ['2027-01-03 at 12:00 AM', '3 Jan 2027, 12:01 AM'],
    ['2027-01-03 · 12:00 PM', '3 Jan 2027, 12:01 PM'],
    ['2027-01-03 at 11:59 PM', '4 Jan 2027, 12:00 AM'],
    ['2027-01-02 at 08:00 AM', '2 Jan 2027, 1:08 PM'],
    ['', '2 Jan 2027, 1:08 PM'],
  ])('starts after pickup or the current minute for "%s"', (pickup, expected) => {
    expect(formatDateTime(earliestDelivery(pickup, now).toISOString())).toBe(expected);
  });
});
