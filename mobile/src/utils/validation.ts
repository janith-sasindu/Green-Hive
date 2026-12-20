export const EMAIL_VALIDATION_MESSAGE =
  'Please enter a valid email address (e.g. user@example.com).';

// Valid IANA generic, modern, and ISO 3166-1 country-code TLDs to reject typos like .cox or .con.
const VALID_EMAIL_TLDS = new Set<string>([
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'info', 'biz', 'name', 'pro',
  'coop', 'aero', 'museum', 'jobs', 'mobi', 'travel', 'tel', 'asia', 'cat', 'post',
  'io', 'co', 'ai', 'dev', 'app', 'me', 'tv', 'cc', 'ws', 'xyz', 'online', 'site',
  'store', 'shop', 'club', 'live', 'life', 'world', 'space', 'email', 'cloud',
  'digital', 'media', 'agency', 'studio', 'design', 'work', 'solutions', 'services',
  'systems', 'network', 'company', 'group', 'team', 'center', 'academy', 'school',
  'college', 'university', 'institute', 'news', 'blog', 'wiki', 'page', 'link',
  'top', 'vip', 'one', 'fun', 'zone', 'today', 'plus', 'care', 'health', 'farm',
  'green', 'eco', 'food', 'market', 'trade', 'logistics', 'express', 'global',
  'international', 'foundation', 'tech', 'gg', 'ly', 'fm', 'am', 'to', 'sh', 'so',
  'vc', 'nu', 'la', 'ms', 'bz', 'ag', 'gd', 'lc', 'sc', 'st', 'sx', 'pw',
  'ac', 'ad', 'ae', 'af', 'al', 'ao', 'aq', 'ar', 'as', 'at', 'au', 'aw', 'ax',
  'az', 'ba', 'bb', 'bd', 'be', 'bf', 'bg', 'bh', 'bi', 'bj', 'bm', 'bn', 'bo',
  'br', 'bs', 'bt', 'bw', 'by', 'ca', 'cd', 'cf', 'cg', 'ch', 'ci', 'ck', 'cl',
  'cm', 'cn', 'cr', 'cu', 'cv', 'cw', 'cx', 'cy', 'cz', 'de', 'dj', 'dk', 'dm',
  'do', 'dz', 'ec', 'ee', 'eg', 'er', 'es', 'et', 'eu', 'fi', 'fj', 'fk', 'fo',
  'fr', 'ga', 'gb', 'ge', 'gf', 'gh', 'gi', 'gl', 'gm', 'gn', 'gp', 'gq', 'gr',
  'gs', 'gt', 'gu', 'gw', 'gy', 'hk', 'hm', 'hn', 'hr', 'ht', 'hu', 'id', 'ie',
  'il', 'im', 'in', 'iq', 'ir', 'is', 'it', 'je', 'jm', 'jo', 'jp', 'ke', 'kg',
  'kh', 'ki', 'km', 'kn', 'kp', 'kr', 'kw', 'ky', 'kz', 'lb', 'li', 'lk', 'lr',
  'ls', 'lt', 'lu', 'lv', 'ma', 'mc', 'md', 'mg', 'mh', 'mk', 'ml', 'mm', 'mn',
  'mo', 'mp', 'mq', 'mr', 'mt', 'mu', 'mv', 'mw', 'mx', 'my', 'mz', 'na', 'nc',
  'ne', 'nf', 'ng', 'ni', 'nl', 'no', 'np', 'nr', 'nz', 'om', 'pa', 'pe', 'pf',
  'pg', 'ph', 'pk', 'pl', 'pm', 'pn', 'pr', 'ps', 'pt', 'py', 'qa', 're', 'ro',
  'rs', 'ru', 'rw', 'sa', 'sb', 'sd', 'se', 'sg', 'si', 'sk', 'sl', 'sm', 'sn',
  'sr', 'ss', 'su', 'sv', 'sy', 'sz', 'tc', 'td', 'tf', 'tg', 'th', 'tj', 'tk',
  'tl', 'tm', 'tn', 'tr', 'tt', 'tw', 'tz', 'ua', 'ug', 'uk', 'us', 'uy', 'uz',
  'va', 've', 'vg', 'vi', 'vn', 'vu', 'wf', 'ye', 'yt', 'za', 'zm', 'zw',
]);

/** Validates email syntax, domain label structure, and real TLD (rejecting typos like .cox). */
export const isValidEmail = (value: string): boolean => {
  if (typeof value !== 'string') return false;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254) return false;

  const atIndex = email.indexOf('@');
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) return false;

  const localPart = email.slice(0, atIndex);
  const domainPart = email.slice(atIndex + 1);
  if (localPart.length > 64 || domainPart.length > 253) return false;

  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(localPart)) {
    return false;
  }

  const domainLabels = domainPart.split('.');
  if (domainLabels.length < 2) return false;
  if (domainLabels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return false;
  }

  const tld = domainLabels[domainLabels.length - 1];
  return VALID_EMAIL_TLDS.has(tld);
};

/** Accepts Sri Lankan numbers such as "+94 71 234 5678" or "0712345678". */
export const isValidPhone = (value: string): boolean =>
  /^(?:\+94|0)\d{9}$/.test(value.replace(/[\s-]/g, ''));

/** Parses user input into a positive number, or returns null when it is not one. */
export const parsePositiveNumber = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return parsed > 0 ? parsed : null;
};
