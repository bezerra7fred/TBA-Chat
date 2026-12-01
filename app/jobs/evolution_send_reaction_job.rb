class EvolutionSendReactionJob < ApplicationJob
  queue_as :default

  # Normalized provider names: `evolution`, `evolutionapi` and `evolution_api`.
  EVOLUTION_PROVIDERS = %w[evolution evolutionapi].freeze

  def perform(message_id, emoji)
    message = Message.find_by(id: message_id)
    return unless message

    channel = message.inbox&.channel
    return unless channel.is_a?(Channel::Api)
    return unless evolution_provider?(channel)

    Evolution::SendReactionService.new(message: message, emoji: emoji).perform
  end

  private

  def evolution_provider?(channel)
    provider = channel.additional_attributes.to_h['provider'].to_s.downcase.delete('_-')
    EVOLUTION_PROVIDERS.include?(provider)
  end
end
