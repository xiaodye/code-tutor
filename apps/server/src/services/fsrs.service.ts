import type { MasteryStatus } from '@warm-tutor/shared';
import { createEmptyCard, fsrs, Rating, type Card, type Grade, type State } from 'ts-fsrs';

const scheduler = fsrs({ enable_fuzz: false });

/** FSRS 卡片持久态快照（用于在数据库行与 ts-fsrs Card 之间映射） */
export interface FsrsCardSnapshot {
  /** 记忆稳定性（单位：天） */
  stability: number;
  /** 难度系数（1~10） */
  difficulty: number;
  /** ts-fsrs 状态码（0=New, 1=Learning, 2=Review, 3=Relearning） */
  state: number;
  /** 累计复习次数 */
  reps: number;
  /** 遗忘重学次数 */
  lapses: number;
  /** 最近一次复习时间 */
  lastReviewAt: Date | null;
  /** 下次计划复习时间 */
  nextReviewAt: Date | null;
}

/**
 * 将数据库持久化的 FSRS 快照映射为 ts-fsrs 可计算的 Card 对象。
 */
function toTsFsrsCard(snapshot: FsrsCardSnapshot, now: Date): Card {
  const base = createEmptyCard(now);
  return {
    ...base,
    due: snapshot.nextReviewAt ?? now,
    stability: snapshot.stability,
    difficulty: snapshot.difficulty,
    reps: snapshot.reps,
    lapses: snapshot.lapses,
    state: snapshot.state as State,
    last_review: snapshot.lastReviewAt ?? undefined,
  };
}

/**
 * 基于 ts-fsrs 遗忘曲线计算概念节点当前的记忆可提取性百分比（0~100 整数）。
 */
export function computeRetrievabilityPercent(
  snapshot: FsrsCardSnapshot,
  now: Date = new Date(),
): number {
  if (!snapshot.lastReviewAt || snapshot.stability <= 0) {
    return snapshot.state === 2 ? 75 : 50;
  }
  const card = toTsFsrsCard(snapshot, now);
  const raw = scheduler.retrievability(card, now);
  const clamped = Math.max(0, Math.min(1, Number.isFinite(raw) ? raw : 0));
  return Math.round(clamped * 100);
}

/**
 * 将学习者在图谱中的手动掌握度覆盖同步为一次 ts-fsrs 调度评分，返回更新后的卡片参数。
 */
export function applyManualMasteryToFsrs(
  current: FsrsCardSnapshot,
  mastery: MasteryStatus,
  now: Date = new Date(),
): FsrsCardSnapshot {
  const gradeMap: Record<MasteryStatus, Grade> = {
    red: Rating.Again,
    amber: Rating.Hard,
    green: Rating.Easy,
  };
  const card = toTsFsrsCard(current, now);
  const outcome = scheduler.next(card, now, gradeMap[mastery]);
  const updated = outcome.card;

  return {
    stability: Number(updated.stability.toFixed(2)),
    difficulty: Number(updated.difficulty.toFixed(2)),
    state: Number(updated.state),
    reps: updated.reps,
    lapses: updated.lapses,
    lastReviewAt: now,
    nextReviewAt: updated.due,
  };
}
