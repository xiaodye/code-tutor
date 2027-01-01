import { describe, expect, it } from 'vitest';
import { validateAndExtractLabHtml } from '../src/services/lab-html-validator.js';

const VALID_LAB_HTML =
  '<!DOCTYPE html><html><head><style>.plot { color: #111; }</style></head><body><div class="plot">Ready</div><script>const count = 1 + 2;</script></body></html>';

describe('validateAndExtractLabHtml stop reasons', () => {
  it.each(['stop', 'toolUse'] as const)(
    'accepts complete output when stopReason is %s',
    (stopReason) => {
      const result = validateAndExtractLabHtml(VALID_LAB_HTML, { stopReason });
      expect(result.ok).toBe(true);
    },
  );

  it.each(['length', 'pending', 'deferred', 'error', 'aborted'] as const)(
    'rejects unfinished output when stopReason is %s',
    (stopReason) => {
      const result = validateAndExtractLabHtml(VALID_LAB_HTML, { stopReason });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.join('\n')).toContain(`stopReason=${stopReason}`);
      }
    },
  );
});
