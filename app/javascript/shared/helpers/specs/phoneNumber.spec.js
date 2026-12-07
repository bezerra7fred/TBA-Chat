import { DuplicateContactException } from 'shared/helpers/CustomErrors';
import {
  isPhoneNumberInput,
  isPhoneNumberRejection,
  normalizePhoneNumber,
  phoneNumberErrorKey,
  phoneNumberForDialCode,
} from '../phoneNumber';

describe('normalizePhoneNumber', () => {
  it.each([
    ['11 98765-4321', '+5511987654321'],
    ['(11) 98765-4321', '+5511987654321'],
    ['11987654321', '+5511987654321'],
    ['011 98765-4321', '+5511987654321'],
    ['11.3456.7890', '+551134567890'],
    ['55 11 98765-4321', '+5511987654321'],
    ['5511987654321', '+5511987654321'],
    ['+55 (11) 98765-4321', '+5511987654321'],
    ['0044 20 7946 0958', '+442079460958'],
    ['+1 (415) 555-2671', '+14155552671'],
  ])('reads %s as %s', (typed, expected) => {
    expect(normalizePhoneNumber(typed)).toBe(expected);
  });

  it.each([
    ['98765-4321'],
    ['8765-4321'],
    ['abc+12312312321'],
    ['123'],
    ['+0123456'],
    [''],
  ])('cannot read %s on its own', typed => {
    expect(normalizePhoneNumber(typed)).toBeNull();
  });
});

describe('phoneNumberForDialCode', () => {
  it('reads Brazilian formats under +55', () => {
    expect(phoneNumberForDialCode('11 98765-4321', '+55')).toBe(
      '+5511987654321'
    );
    expect(phoneNumberForDialCode('5511987654321', '+55')).toBe(
      '+5511987654321'
    );
  });

  it('keeps a number without area code as typed for the server', () => {
    expect(phoneNumberForDialCode('98765-4321', '+55')).toBe('98765-4321');
  });

  it('uses the selected dial code for other countries', () => {
    expect(phoneNumberForDialCode('020 7946 0958', '+44')).toBe(
      '+442079460958'
    );
  });

  it('respects a number typed with + whatever the dial code', () => {
    expect(phoneNumberForDialCode('+55 11 98765-4321', '+1')).toBe(
      '+5511987654321'
    );
  });

  it('accepts separators but not letters', () => {
    expect(isPhoneNumberInput('(11) 98765-4321')).toBe(true);
    expect(isPhoneNumberInput('11 9876a-4321')).toBe(false);
  });
});

describe('phoneNumberErrorKey', () => {
  it.each([
    ['98765-4321', 'PHONE_INPUT.MISSING_AREA_CODE'],
    ['987654321', 'PHONE_INPUT.MISSING_AREA_CODE'],
    ['8765-4321', 'PHONE_INPUT.MISSING_AREA_CODE'],
    ['+5511987654321', 'PHONE_INPUT.DUPLICATE'],
    ['+442079460958', 'PHONE_INPUT.DUPLICATE'],
    ['123', 'PHONE_INPUT.INVALID_NUMBER'],
    ['+0123456', 'PHONE_INPUT.INVALID_NUMBER'],
  ])('maps %s to %s', (sent, key) => {
    expect(phoneNumberErrorKey(sent)).toBe(key);
  });
});

describe('isPhoneNumberRejection', () => {
  it('is true only for a 422 that names the phone number', () => {
    expect(
      isPhoneNumberRejection(new DuplicateContactException(['phone_number']))
    ).toBe(true);
    expect(
      isPhoneNumberRejection(new DuplicateContactException(['email']))
    ).toBe(false);
    expect(isPhoneNumberRejection(new Error('boom'))).toBe(false);
  });
});
