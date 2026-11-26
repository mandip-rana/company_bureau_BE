/**
 * `stage_change` → `Stage Change` (underscore-separated words, title-cased).
 */
function formatSnakeCaseLabel(value) {
  return String(value ?? '')
    .trim()
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

module.exports = { formatSnakeCaseLabel };
