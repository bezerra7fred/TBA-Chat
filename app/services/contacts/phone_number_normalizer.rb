# Turns a phone number typed in any common Brazilian or international format
# into E.164 ("+5511987654321"). Returns nil when the value cannot be read as
# a phone number, so callers decide whether to reject or keep the old value.
#
#   "(11) 98765-4321", "11 98765-4321", "011987654321" => "+5511987654321"
#   "55 11 98765-4321", "+55 (11) 98765-4321"          => "+5511987654321"
#   "0044 20 7946 0958", "+44 20 7946 0958"            => "+442079460958"
#   "98765-4321" (no area code)                        => "+55<DDD>987654321" when
#                                                          PHONE_DEFAULT_AREA_CODE is set, else nil
class Contacts::PhoneNumberNormalizer
  E164 = /\A\+[1-9]\d{1,14}\z/
  BRAZIL = '55'.freeze
  # Digits plus the separators people type: space, dot, dash, slash and
  # parentheses. A leading plus is the only other character accepted, so text
  # like "abc+123" is never read as a number.
  ALLOWED = %r{\A\+?[\d\s().\-/]+\z}
  AREA_CODE = /\A[1-9][1-9]\z/

  def self.normalize(value)
    new(value).normalize
  end

  # The same number with and without the mobile ninth digit. WhatsApp ids of
  # older Brazilian mobiles come without it, so lookups try both forms.
  def self.brazil_variants(e164)
    return [e164] unless e164.to_s.start_with?("+#{BRAZIL}")

    national = e164.delete_prefix("+#{BRAZIL}")
    area = national[0, 2]
    local = national[2..]
    variants = [e164]
    variants << "+#{BRAZIL}#{area}9#{local}" if local.length == 8 && local.match?(/\A[6-9]/)
    variants << "+#{BRAZIL}#{area}#{local[1..]}" if local.length == 9 && local.start_with?('9')
    variants
  end

  def initialize(value)
    @raw = value.to_s.strip
  end

  def normalize
    return if @raw.blank? || !@raw.match?(ALLOWED)

    digits = @raw.gsub(/\D/, '')
    return if digits.empty?
    return international(digits) if @raw.start_with?('+')
    return international(digits.delete_prefix('00')) if digits.start_with?('00')

    national(digits.sub(/\A0+/, ''))
  end

  private

  def international(digits)
    candidate = "+#{digits}"
    candidate.match?(E164) ? candidate : nil
  end

  # Without a plus the number is read as Brazilian: area code + number, with
  # or without the 55 country code. Other countries must be typed with +.
  def national(digits)
    case digits.length
    when 10, 11 then "+#{BRAZIL}#{digits}"
    when 12, 13 then digits.start_with?(BRAZIL) ? "+#{digits}" : nil
    when 8, 9 then with_default_area_code(digits)
    end
  end

  def with_default_area_code(digits)
    area = ENV.fetch('PHONE_DEFAULT_AREA_CODE', '').to_s.strip
    return unless area.match?(AREA_CODE)

    "+#{BRAZIL}#{area}#{digits}"
  end
end
