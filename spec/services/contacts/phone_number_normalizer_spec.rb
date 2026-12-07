require 'rails_helper'

RSpec.describe Contacts::PhoneNumberNormalizer do
  describe '.normalize' do
    {
      '11 98765-4321' => '+5511987654321',
      '(11) 98765-4321' => '+5511987654321',
      '11987654321' => '+5511987654321',
      '011 98765-4321' => '+5511987654321',
      '(11) 3456-7890' => '+551134567890',
      '11.3456.7890' => '+551134567890',
      '55 11 98765-4321' => '+5511987654321',
      '5511987654321' => '+5511987654321',
      '551134567890' => '+551134567890',
      '+55 (11) 98765-4321' => '+5511987654321',
      '+5511987654321' => '+5511987654321',
      '0044 20 7946 0958' => '+442079460958',
      '+1 (415) 555-2671' => '+14155552671',
      '+919999888877' => '+919999888877'
    }.each do |typed, expected|
      it "reads #{typed.inspect} as #{expected}" do
        expect(described_class.normalize(typed)).to eq(expected)
      end
    end

    ['abc+12312312321', '11 9876a-4321', '123', '4155552671000', '+0123456', '', nil, '+'].each do |typed|
      it "cannot read #{typed.inspect}" do
        expect(described_class.normalize(typed)).to be_nil
      end
    end

    context 'with a number without area code' do
      it 'is unreadable without a default area code' do
        with_modified_env PHONE_DEFAULT_AREA_CODE: nil do
          expect(described_class.normalize('98765-4321')).to be_nil
          expect(described_class.normalize('8765-4321')).to be_nil
        end
      end

      it 'uses PHONE_DEFAULT_AREA_CODE when it is a valid area code' do
        with_modified_env PHONE_DEFAULT_AREA_CODE: '21' do
          expect(described_class.normalize('98765-4321')).to eq('+5521987654321')
          expect(described_class.normalize('87654321')).to eq('+552187654321')
        end
      end

      it 'ignores an invalid PHONE_DEFAULT_AREA_CODE' do
        with_modified_env PHONE_DEFAULT_AREA_CODE: '01' do
          expect(described_class.normalize('987654321')).to be_nil
        end
      end
    end
  end

  describe '.brazil_variants' do
    it 'adds the mobile ninth digit when it is missing, and the other way round' do
      expect(described_class.brazil_variants('+551187654321')).to eq(['+551187654321', '+5511987654321'])
      expect(described_class.brazil_variants('+5511987654321')).to eq(['+5511987654321', '+551187654321'])
    end

    it 'leaves landlines and other countries alone' do
      expect(described_class.brazil_variants('+551134567890')).to eq(['+551134567890'])
      expect(described_class.brazil_variants('+14155552671')).to eq(['+14155552671'])
    end
  end
end
