// Worker bootstrap. Real, typed queue/worker wiring; processor BODIES are
// stubs with explicit TODOs (Part 5+ implements OCR, matching, sync supervision,
// notification fan-out, reminders, and roll-ups). Swap any processor by passing
// your own into `createWorkers`.

import { Worker, type ConnectionOptions, type Processor } from 'bullmq';

import type { JobDeps } from './deps';
import { matchDocument, type ProjectRef } from './matching';
import { QUEUE_NAMES, type JobTypeMap, type QueueKey } from './queues';
import { runRetentionSweep } from './retention';

/** A processor per queue key, each typed to that queue's data/result. */
export type ProcessorMap = {
  [K in QueueKey]: Processor<JobTypeMap[K]['data'], JobTypeMap[K]['result'], string>;
};

/** A worker per queue key. */
export type WorkerRegistry = {
  [K in QueueKey]: Worker<JobTypeMap[K]['data'], JobTypeMap[K]['result']>;
};

/**
 * Default stub processors. Each resolves without doing the real work yet — the
 * queue/worker plumbing is production-shaped, the domain logic is Part 5+.
 */
export const defaultProcessors: ProcessorMap = {
  // TODO(part-5): pull the object via @orqafy/storage, run OCR, persist text +
  // ocrStatus, then enqueue a documentMatching job.
  ocr: () => Promise.resolve({ status: 'pending' as const }),

  // TODO(part-5): match OCR text to a project/category/party; write a
  // DocumentReview row for the review tray.
  documentMatching: () => Promise.resolve({ status: 'pending' as const }),

  // TODO(part-7): serialize one `nextcloudcmd` pass per folder behind a lock,
  // parse its exit code, apply capped back-off (R8 §3.2).
  syncOrchestration: () => Promise.resolve(),

  // TODO(part-5): fan the notification to its channels (in-app row already
  // exists; push via the native app; email via the SMTP transport).
  notificationDispatch: () => Promise.resolve(),

  // TODO(part-5): resolve the reminder target's current state and, if still
  // pending, dispatch a notification.
  scheduledReminders: () => Promise.resolve(),

  // TODO(part-5): recompute milestone % + task counts for the project and
  // cache the roll-up.
  progressRollup: () => Promise.resolve(),

  // Stub only used when no deps are injected (see `createProcessors` for the
  // real implementation in `./retention.ts`).
  retentionSweep: () => Promise.resolve({ mode: 'dry-run' as const, candidates: {}, deleted: {}, skipped: {} }),
};

/**
 * Build the real processor map from injected deps. `ocr` and `documentMatching`
 * are implemented in later tasks; the remaining four reuse the stubs until their
 * own parts land.
 */
export function createProcessors(deps: JobDeps): ProcessorMap {
  return {
    ...defaultProcessors,
    retentionSweep: async (job): Promise<JobTypeMap['retentionSweep']['result']> =>
      runRetentionSweep(deps.prisma, job.data.mode),
    ocr: async (job): Promise<JobTypeMap['ocr']['result']> => {
      const { documentId, storageKey } = job.data;
      const doc = await deps.prisma.document.findUnique({ where: { id: documentId } });
      if (doc === null) {
        return { status: 'skipped' as const };
      }
      const isOcrable = doc.mimeType.startsWith('image/') || doc.mimeType === 'application/pdf';
      if (!isOcrable) {
        await deps.prisma.document.update({ where: { id: documentId }, data: { ocrStatus: 'skipped' } });
        return { status: 'skipped' as const };
      }
      await deps.prisma.document.update({ where: { id: documentId }, data: { ocrStatus: 'processing' } });
      try {
        const obj = await deps.storage.getObject(storageKey);
        const extraction = await deps.ocr.extract({
          body: obj.body,
          contentType: doc.mimeType,
          filename: doc.name,
        });
        await deps.prisma.document.update({
          where: { id: documentId },
          data: { ocrText: extraction.text, ocrStatus: 'done' },
        });
        await deps.queues.documentMatching.add('document-matching', { documentId, ocrText: extraction.text });
        return { status: 'done' as const, text: extraction.text };
      } catch (err) {
        await deps.prisma.document.update({ where: { id: documentId }, data: { ocrStatus: 'failed' } });
        throw err;
      }
    },
    documentMatching: async (job): Promise<JobTypeMap['documentMatching']['result']> => {
      const { documentId, ocrText } = job.data;
      if (ocrText === undefined || ocrText.trim().length === 0) {
        await deps.prisma.documentReview.create({
          data: { fileId: documentId, confidence: 0, status: 'pending' },
        });
        return { status: 'pending' as const };
      }
      const projects: ProjectRef[] = await deps.prisma.project.findMany({
        select: { id: true, code: true, name: true, clientId: true },
      });
      const verdict = matchDocument({ text: ocrText, projects });

      if (verdict.kind === 'auto-file') {
        await deps.prisma.document.update({
          where: { id: documentId },
          data: {
            projectId: verdict.projectId,
            clientId: verdict.clientId,
            ...(verdict.category !== undefined ? { category: verdict.category } : {}),
          },
        });
        await deps.prisma.documentReview.create({
          data: {
            fileId: documentId,
            suggestedProjectId: verdict.projectId,
            suggestedClientId: verdict.clientId,
            confidence: verdict.confidence,
            status: 'confirmed',
            ...(verdict.category !== undefined ? { suggestedCategory: verdict.category } : {}),
          },
        });
        return { status: 'confirmed' as const, suggestedProjectId: verdict.projectId };
      }

      await deps.prisma.documentReview.create({
        data: {
          fileId: documentId,
          confidence: verdict.confidence,
          status: 'pending',
          ...(verdict.suggestedProjectId !== undefined ? { suggestedProjectId: verdict.suggestedProjectId } : {}),
          ...(verdict.suggestedClientId !== undefined ? { suggestedClientId: verdict.suggestedClientId } : {}),
          ...(verdict.suggestedCategory !== undefined ? { suggestedCategory: verdict.suggestedCategory } : {}),
        },
      });
      return {
        status: 'pending' as const,
        ...(verdict.suggestedProjectId !== undefined ? { suggestedProjectId: verdict.suggestedProjectId } : {}),
      };
    },
  };
}

type JobLike = { id?: string | undefined; attemptsMade?: number | undefined } | undefined;
type EventSource = {
  on(event: 'failed', cb: (job: JobLike, err: Error) => void): unknown;
  on(event: 'error', cb: (err: Error) => void): unknown;
};

/** Log failed jobs and worker-level errors (BullMQ is silent by default). */
export function attachWorkerLogging(
  worker: EventSource,
  queueName: string,
  log: (line: string) => void = console.error,
): void {
  worker.on('failed', (job, err) => {
    log(
      `[jobs] job failed queue=${queueName} id=${job?.id ?? 'unknown'} attempt=${job?.attemptsMade ?? 'unknown'} error=${err.message}\n${err.stack ?? ''}`,
    );
  });
  worker.on('error', (err) => {
    log(`[jobs] worker error queue=${queueName} error=${err.message}\n${err.stack ?? ''}`);
  });
}

/**
 * Start every worker against a shared connection. Returns the registry so the
 * host process can await graceful shutdown via {@link closeWorkers}.
 */
export function createWorkers(
  connection: ConnectionOptions,
  processors: ProcessorMap = defaultProcessors,
): WorkerRegistry {
  const make = <K extends QueueKey>(
    key: K,
  ): Worker<JobTypeMap[K]['data'], JobTypeMap[K]['result']> => {
    const worker = new Worker<JobTypeMap[K]['data'], JobTypeMap[K]['result']>(
      QUEUE_NAMES[key],
      processors[key],
      { connection },
    );
    attachWorkerLogging(worker, QUEUE_NAMES[key]);
    return worker;
  };

  return {
    ocr: make('ocr'),
    documentMatching: make('documentMatching'),
    syncOrchestration: make('syncOrchestration'),
    notificationDispatch: make('notificationDispatch'),
    scheduledReminders: make('scheduledReminders'),
    progressRollup: make('progressRollup'),
    retentionSweep: make('retentionSweep'),
  };
}

/** Gracefully close every worker (drain in-flight jobs, then disconnect). */
export async function closeWorkers(workers: WorkerRegistry): Promise<void> {
  await Promise.all(Object.values(workers).map((worker) => worker.close()));
}
