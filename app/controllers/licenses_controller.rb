# Public page with the third-party notices and the full license texts.
# Inherits from ActionController::Base so it needs no account, session, or
# locale setup, like HealthController.
#
# The public page leaves out exact package versions, so it does not advertise
# which dependency releases run in production. THIRD_PARTY_NOTICES.md in the
# repository keeps them. Both actions ask search engines not to index them.
class LicensesController < ActionController::Base # rubocop:disable Rails/ApplicationController
  LICENSES_ROOT = Rails.root.join('licenses')
  DOCUMENTS = Dir[LICENSES_ROOT.join('*.txt')].map { |path| File.basename(path, '.txt') }.sort.freeze
  HIDDEN_COLUMN = 'Version'.freeze

  layout false

  before_action :set_robots_header

  def show
    @notices = self.class.public_notices(Rails.root.join('THIRD_PARTY_NOTICES.md').read)
    @documents = DOCUMENTS
  end

  def document
    name = params[:document].delete_suffix('.txt')
    return head :not_found unless DOCUMENTS.include?(name)

    send_file LICENSES_ROOT.join("#{name}.txt"),
              type: 'text/plain; charset=utf-8',
              disposition: 'inline'
  end

  # Starts at the first section, so the file's intro about versions is left
  # out, and drops the Version column from every Markdown table.
  def self.public_notices(markdown)
    lines = markdown.lines.map(&:chomp)
    lines = lines.drop(lines.index { |line| line.start_with?('## ') } || 0)
    index, width = version_column(lines)
    return lines.join("\n") if index.nil?

    lines.map { |line| strip_column(line, index, width) }.join("\n")
  end

  # Position and width of the Version column, taken from the table header.
  def self.version_column(lines)
    header = lines.find { |line| table_cells(line)&.include?(HIDDEN_COLUMN) }
    return [nil, nil] unless header

    cells = table_cells(header)
    [cells.index(HIDDEN_COLUMN), cells.length]
  end

  # Only touches rows shaped like the header, so another table is left alone.
  def self.strip_column(line, index, width)
    cells = table_cells(line)
    return line if cells.nil? || cells.length != width

    "| #{cells.each_with_index.reject { |_cell, position| position == index }.map(&:first).join(' | ')} |"
  end

  def self.table_cells(line)
    stripped = line.strip
    return unless stripped.start_with?('|') && stripped.end_with?('|')

    stripped[1..-2].split('|', -1).map(&:strip)
  end
  private_class_method :table_cells, :version_column, :strip_column

  private

  def set_robots_header
    response.set_header('X-Robots-Tag', 'noindex, nofollow')
  end
end
