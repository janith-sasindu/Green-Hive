import {
  formatConversationTime,
  formatDateSeparator,
  formatLastSeen,
  formatMessageTime,
  getDayKey,
} from '../src/utils/chatFormat';

describe('chat formatting utilities', () => {
  it('formats Today and Yesterday date separators correctly', () => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    expect(formatDateSeparator(now.toISOString())).toBe('Today');
    expect(formatDateSeparator(yesterday.toISOString())).toBe('Yesterday');
    expect(formatConversationTime(yesterday.toISOString())).toBe('Yesterday');
  });

  it('produces consistent day keys and valid time strings', () => {
    const sample = '2026-12-20T09:15:00.000Z';
    expect(getDayKey(sample)).toMatch(/^\d{4}-\d{1,2}-\d{1,2}$/);
    expect(formatMessageTime(sample).length).toBeGreaterThan(0);
    expect(formatConversationTime('')).toBe('');
  });

  it('formats online and offline last-seen labels cleanly', () => {
    expect(formatLastSeen(true, null)).toBe('Online');
    expect(formatLastSeen(false, null)).toBe('Offline');
    const now = new Date();
    expect(formatLastSeen(false, now.toISOString())).toContain('Last seen today at');
  });
});
