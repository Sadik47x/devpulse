import { EventEmitter } from 'node:events';
import type { PulseEvent } from '../types.js';

export class PulseEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    // Allow many concurrent dashboard SSE tabs without triggering memory-leak warnings.
    this.emitter.setMaxListeners(100);
  }

  emit(event: PulseEvent): void {
    this.emitter.emit('pulse', event);
  }

  subscribe(listener: (event: PulseEvent) => void): () => void {
    this.emitter.on('pulse', listener);
    return () => {
      this.emitter.off('pulse', listener);
    };
  }
}
