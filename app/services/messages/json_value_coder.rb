# frozen_string_literal: true

# A JSON/JSONB column already hands Rails a decoded Hash. Parsing that Hash
# again with JSON.parse raises TypeError and takes the whole conversation
# payload down, so this coder accepts both the raw String and the Hash.
module Messages::JsonValueCoder
  def self.load(value)
    return value unless value.is_a?(String)
    return nil if value.strip.empty?

    JSON.parse(value)
  end

  def self.dump(value)
    JSON.dump(value)
  end
end
