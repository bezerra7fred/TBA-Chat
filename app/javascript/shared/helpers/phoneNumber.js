// Mirrors Contacts::PhoneNumberNormalizer on the server: reads the formats
// people type and returns E.164 ("+5511987654321"), or null when the value
// cannot be read without more context. The server has the last word (it can
// also complete a number without area code from its default DDD).
const E164 = /^\+[1-9]\d{1,14}$/;
const ALLOWED = /^\+?[\d\s().\-/]+$/;
const BRAZIL = '55';

const international = digits => {
  const candidate = `+${digits}`;
  return E164.test(candidate) ? candidate : null;
};

const national = digits => {
  if (digits.length === 10 || digits.length === 11)
    return `+${BRAZIL}${digits}`;
  if (
    (digits.length === 12 || digits.length === 13) &&
    digits.startsWith(BRAZIL)
  ) {
    return `+${digits}`;
  }
  return null;
};

export const normalizePhoneNumber = value => {
  const raw = String(value ?? '').trim();
  if (!raw || !ALLOWED.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (raw.startsWith('+')) return international(digits);
  if (digits.startsWith('00')) return international(digits.slice(2));
  return national(digits.replace(/^0+/, ''));
};

export const isPhoneNumberInput = value =>
  ALLOWED.test(String(value ?? '').trim());

// Value for the contact form. A number typed with + or 00, or under the
// Brazilian dial code, is read as above; under another country the national
// digits get that dial code. Anything else is sent as typed for the server to
// complete or reject with a clear message.
export const phoneNumberForDialCode = (value, dialCode) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const explicit =
    raw.startsWith('+') || raw.replace(/\D/g, '').startsWith('00');
  if (explicit || !dialCode || dialCode === `+${BRAZIL}`) {
    return normalizePhoneNumber(raw) || raw;
  }
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits || !isPhoneNumberInput(raw)) return raw;
  const candidate = `${dialCode}${digits}`;
  return E164.test(candidate) ? candidate : raw;
};

// The API answers 422 with "phone_number" among the attributes when it
// refuses the number. Its text follows the account locale, so the form shows
// its own translated message, chosen from what was sent.
export const isPhoneNumberRejection = error =>
  error?.name === 'DuplicateContactException' &&
  Array.isArray(error.data) &&
  error.data.includes('phone_number');

// 8 or 9 digits without + is a number without area code (DDD); a number that
// can be read was refused because another contact has it; anything else
// cannot be read.
export const phoneNumberErrorKey = value => {
  const raw = String(value ?? '').trim();
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (
    !raw.startsWith('+') &&
    isPhoneNumberInput(raw) &&
    (digits.length === 8 || digits.length === 9)
  ) {
    return 'PHONE_INPUT.MISSING_AREA_CODE';
  }
  return normalizePhoneNumber(raw)
    ? 'PHONE_INPUT.DUPLICATE'
    : 'PHONE_INPUT.INVALID_NUMBER';
};
