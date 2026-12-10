class Conversations::UnreadCounts::MessageCountStore
  extend ::Conversations::UnreadCounts::MessageCountStoreKeys

  LOCK_TTL = 5.seconds.to_i
  LOCK_RETRIES = 20
  LOCK_RETRY_INTERVAL = 0.005

  class << self
    def ready?(account_id)
      Redis::Alfred.exists?(message_ready_key(account_id))
    end

    def mark_ready!(account_id)
      Redis::Alfred.set(message_ready_key(account_id), Time.current.to_i, ex: Conversations::UnreadCounts::READY_TTL)
    end

    def clear_account!(account_id)
      Redis::Alfred.scan_each(match: "#{message_account_prefix(account_id)}::*", count: 1000) do |key|
        Redis::Alfred.delete(key)
      end
    end

    # Keeps the per-conversation entry as "<count>|<field,field>". Every update removes the
    # previous contribution from all its scopes and adds the new one, so the operation is
    # idempotent and a rebuild can replay dirty conversations without double counting.
    # A short per-conversation lock serializes read-modify-write; HINCRBY itself is atomic.
    def sync_conversation(account_id:, conversation_id:, new_total:, fields:, track_dirty: true)
      fields = Array(fields).compact_blank.uniq
      return false if conversation_id.blank?
      return false if new_total.to_i.positive? && fields.blank?

      with_conversation_lock(account_id, conversation_id) do
        apply_total(account_id, conversation_id, new_total.to_i, fields, track_dirty)
      end
    end

    def totals(account_id:, fields:)
      fields = Array(fields).compact_blank.uniq
      return {} if fields.blank?

      values = Redis::Alfred.hmget(message_totals_key(account_id), fields)
      fields.zip(values.map { |value| value.to_i.positive? ? value.to_i : nil }).to_h
    end

    def inbox_total(account_id)
      entries = Redis::Alfred.with { |connection| connection.hgetall(message_totals_key(account_id)) }
      entries.sum { |field, value| field.match?(/\AINBOX::\d+\z/) ? value.to_i : 0 }
    end

    def dirty_members(account_id:, limit:)
      key = message_dirty_key(account_id)
      Array.new(limit) { Redis::Alfred.with { |connection| connection.spop(key) } }.compact
    end

    def clear_dirty!(account_id)
      Redis::Alfred.delete(message_dirty_key(account_id))
    end

    # Counts consecutive hourly detections. A green run resets the failure streak and a
    # failing run resets the green one, so activation needs two green readings in a row.
    def record_detection!(account_id:, green:)
      green_key = message_green_streak_key(account_id)
      failure_key = message_failure_streak_key(account_id)

      Redis::Alfred.with do |connection|
        connection.multi do |transaction|
          if green
            transaction.incr(green_key)
            transaction.expire(green_key, Conversations::UnreadCounts::SET_TTL)
            transaction.del(failure_key)
          else
            transaction.incr(failure_key)
            transaction.expire(failure_key, Conversations::UnreadCounts::SET_TTL)
            transaction.del(green_key)
          end
        end
      end
    end

    def green_streak(account_id)
      Redis::Alfred.get(message_green_streak_key(account_id)).to_i
    end

    def failure_streak(account_id)
      Redis::Alfred.get(message_failure_streak_key(account_id)).to_i
    end

    def audit_cursor(account_id)
      Redis::Alfred.get(message_audit_cursor_key(account_id)).to_i
    end

    def write_audit_cursor!(account_id:, value:)
      Redis::Alfred.set(message_audit_cursor_key(account_id), value.to_i, ex: Conversations::UnreadCounts::SET_TTL)
    end

    # Redis drops a hash as soon as its last field is removed, so a build with no unread
    # messages has no source key to rename. Both keys swap inside one MULTI: the build key
    # is renamed when it exists and the live key is deleted when the snapshot is empty.
    # The existence check runs before MULTI, but only the build (under its lock) writes them.
    def rename_build!(account_id:, token:)
      swaps = [
        [message_build_conversations_key(account_id, token), message_conversations_key(account_id)],
        [message_build_totals_key(account_id, token), message_totals_key(account_id)]
      ]
      present = swaps.to_h { |source, _destination| [source, Redis::Alfred.exists?(source)] }

      Redis::Alfred.with do |connection|
        connection.multi do |transaction|
          swaps.each do |source, destination|
            present[source] ? transaction.rename(source, destination) : transaction.del(destination)
          end
        end
      end
    end

    def write_build_totals(account_id:, token:, entries:)
      return if entries.blank?

      Redis::Alfred.pipelined do |pipeline|
        entries.each do |entry|
          entry[:fields].each do |field|
            pipeline.hincrby(message_build_totals_key(account_id, token), field, entry[:count])
          end
          pipeline.hset(
            message_build_conversations_key(account_id, token),
            entry[:conversation_id],
            "#{entry[:count]}|#{entry[:fields].join(',')}"
          )
        end
        pipeline.expire(message_build_totals_key(account_id, token), Conversations::UnreadCounts::SET_TTL)
        pipeline.expire(message_build_conversations_key(account_id, token), Conversations::UnreadCounts::SET_TTL)
      end
    end

    def read_conversation_entry(account_id:, conversation_id:)
      Redis::Alfred.hget(message_conversations_key(account_id), conversation_id)
    end

    def read_conversation_entries(account_id:, conversation_ids:)
      ids = Array(conversation_ids)
      return {} if ids.blank?

      values = Redis::Alfred.hmget(message_conversations_key(account_id), ids)
      ids.map(&:to_s).zip(values).to_h
    end

    private

    def with_conversation_lock(account_id, conversation_id)
      lock_manager = Redis::LockManager.new
      lock_key = message_conversation_lock_key(account_id, conversation_id)

      LOCK_RETRIES.times do
        next sleep(LOCK_RETRY_INTERVAL) unless lock_manager.lock(lock_key, LOCK_TTL)

        begin
          return yield
        ensure
          lock_manager.unlock(lock_key)
        end
      end

      false
    end

    # rubocop:disable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/PerceivedComplexity
    def apply_total(account_id, conversation_id, new_total, fields, track_dirty)
      previous, old_fields = parse_entry(read_conversation_entry(account_id: account_id, conversation_id: conversation_id))
      return false if previous == new_total && old_fields.sort == fields.sort

      conversations_key = message_conversations_key(account_id)
      totals_key = message_totals_key(account_id)
      dirty_key = message_dirty_key(account_id)

      Redis::Alfred.pipelined do |pipeline|
        old_fields.each { |field| pipeline.hincrby(totals_key, field, -previous) } if previous.positive?
        fields.each { |field| pipeline.hincrby(totals_key, field, new_total) } if new_total.positive?

        if new_total.positive?
          pipeline.hset(conversations_key, conversation_id, "#{new_total}|#{fields.join(',')}")
        else
          pipeline.hdel(conversations_key, conversation_id)
        end

        pipeline.sadd(dirty_key, conversation_id) if track_dirty
        pipeline.expire(conversations_key, Conversations::UnreadCounts::SET_TTL)
        pipeline.expire(totals_key, Conversations::UnreadCounts::SET_TTL)
        pipeline.expire(dirty_key, Conversations::UnreadCounts::SET_TTL)
      end

      clamp_negative_totals(account_id, (old_fields + fields).uniq)
      true
    end
    # rubocop:enable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/PerceivedComplexity

    def clamp_negative_totals(account_id, fields)
      return if fields.blank?

      totals_key = message_totals_key(account_id)
      values = Redis::Alfred.hmget(totals_key, fields)
      Redis::Alfred.pipelined do |pipeline|
        fields.zip(values).each do |field, value|
          next unless value.to_i <= 0

          pipeline.hdel(totals_key, field)
        end
      end
    end

    def parse_entry(entry)
      return [0, []] if entry.blank?

      count, fields = entry.split('|', 2)
      [count.to_i, fields.to_s.split(',').compact_blank]
    end

    def message_conversation_lock_key(account_id, conversation_id)
      "#{message_account_prefix(account_id)}::LOCK::#{conversation_id}"
    end
  end
end
