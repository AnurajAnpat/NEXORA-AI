import { EventEmitter } from 'node:events';
import type { ExecutionTraceEvent, NexusTask } from '../../src/shared/types.ts';

export interface TaskStreamEvent {
  ownerKey: string;
  taskId: string;
  eventType: ExecutionTraceEvent['type'];
  timestamp: string;
  message: string;
  taskSnapshot?: NexusTask;
}

class TaskEventBus {
  private readonly emitter = new EventEmitter();
  private subscriberCount = 0;

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  getActiveSubscriberCount(): number {
    return this.subscriberCount;
  }

  emit(event: TaskStreamEvent): void {
    this.emitter.emit('task_event', event);
  }

  subscribe(
    ownerKey: string,
    listener: (event: TaskStreamEvent) => void,
    filterTaskId?: string,
  ): () => void {
    const wrapped = (event: TaskStreamEvent) => {
      if (event.ownerKey !== ownerKey) {
        return;
      }
      if (filterTaskId && event.taskId !== filterTaskId) {
        return;
      }
      listener(event);
    };

    this.emitter.on('task_event', wrapped);
    this.subscriberCount += 1;
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.emitter.off('task_event', wrapped);
      this.subscriberCount = Math.max(0, this.subscriberCount - 1);
    };
  }
}

export const taskEventBus = new TaskEventBus();
