import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { attachWorkerLogging } from './worker';

describe('attachWorkerLogging', () => {
  it('logs failed jobs with queue, job id, attempt, message and stack', () => {
    const emitter = new EventEmitter();
    const log = vi.fn();
    attachWorkerLogging(emitter, 'orqafy-ocr', log);
    const err = new Error('fetch failed');
    emitter.emit('failed', { id: 'j1', attemptsMade: 2 }, err);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain('orqafy-ocr');
    expect(line).toContain('j1');
    expect(line).toContain('attempt=2');
    expect(line).toContain('fetch failed');
    expect(line).toContain('Error: fetch failed');
  });

  it('handles an undefined job on failed', () => {
    const emitter = new EventEmitter();
    const log = vi.fn();
    attachWorkerLogging(emitter, 'q', log);
    emitter.emit('failed', undefined, new Error('boom'));
    expect(String(log.mock.calls[0]?.[0])).toContain('boom');
  });

  it('logs worker-level error events', () => {
    const emitter = new EventEmitter();
    const log = vi.fn();
    attachWorkerLogging(emitter, 'q', log);
    emitter.emit('error', new Error('redis down'));
    expect(String(log.mock.calls[0]?.[0])).toContain('redis down');
  });
});
