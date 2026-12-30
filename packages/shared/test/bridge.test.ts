import { describe, expect, it } from 'vitest';
import { TUTOR_BRIDGE_PROTOCOL, TUTOR_BRIDGE_VERSION, parseSandboxMessage } from '../src/index.js';

const TOKEN = 'tok-12345678';

describe('TutorBridge protocol contract', () => {
  it('accepts valid sync_state and emit_milestone messages with matching channelToken', () => {
    const sync = parseSandboxMessage(
      {
        protocol: TUTOR_BRIDGE_PROTOCOL,
        version: TUTOR_BRIDGE_VERSION,
        channelToken: TOKEN,
        type: 'sync_state',
        reason: 'slider_drag',
        snapshot: { speed: 4, steps: 12 },
        timestamp: 1700000000000,
      },
      TOKEN,
    );
    expect(sync?.type).toBe('sync_state');

    const milestone = parseSandboxMessage(
      {
        protocol: TUTOR_BRIDGE_PROTOCOL,
        version: TUTOR_BRIDGE_VERSION,
        channelToken: TOKEN,
        type: 'emit_milestone',
        kind: 'stuck',
        summary: '用户对边松弛顺序产生疑问',
        snapshot: { steps: 5 },
        timestamp: 1700000000100,
      },
      TOKEN,
    );
    expect(milestone?.type).toBe('emit_milestone');
  });

  it('silently rejects messages with wrong protocol, version, token, or invalid shape', () => {
    expect(
      parseSandboxMessage(
        {
          protocol: 'other.protocol',
          version: TUTOR_BRIDGE_VERSION,
          channelToken: TOKEN,
          type: 'bridge_ready',
        },
        TOKEN,
      ),
    ).toBeNull();

    expect(
      parseSandboxMessage(
        {
          protocol: TUTOR_BRIDGE_PROTOCOL,
          version: 99,
          channelToken: TOKEN,
          type: 'bridge_ready',
        },
        TOKEN,
      ),
    ).toBeNull();

    expect(
      parseSandboxMessage(
        {
          protocol: TUTOR_BRIDGE_PROTOCOL,
          version: TUTOR_BRIDGE_VERSION,
          channelToken: 'wrong-token-999',
          type: 'bridge_ready',
        },
        TOKEN,
      ),
    ).toBeNull();

    expect(parseSandboxMessage('arbitrary string', TOKEN)).toBeNull();
    expect(parseSandboxMessage(null, TOKEN)).toBeNull();
  });
});
