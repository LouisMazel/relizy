/** Lines of the output of a command shown with its failure */
const MAX_OUTPUT_LINES = 15

/**
 * The lines of the output of a command worth showing, without the empty ones:
 * the first ones, or the last ones (`end`) when the command tells its errors last
 */
export function limitOutputLines(lines: string[], from: 'start' | 'end' = 'start'): string[] {
  const filled = lines.filter(line => line.trim())
  const hidden = filled.length - MAX_OUTPUT_LINES

  if (hidden <= 0) {
    return filled
  }

  return from === 'start'
    ? [
        ...filled.slice(0, MAX_OUTPUT_LINES),
        `… and ${hidden} more lines`,
      ]
    : [
        `… ${hidden} lines before`,
        ...filled.slice(-MAX_OUTPUT_LINES),
      ]
}
