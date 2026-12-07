// Keyframes einfügen (reine Funktion): kopierte Folge ab Zeitpunkt `at` einsetzen, ersetzt Keyframes in diesem Bereich
import type { Keyframe } from '../types';

export function pasteKeyframes(existing: Keyframe[] | undefined, board: Keyframe[], at: number, duration: number): { keyframes: Keyframe[]; added: number; cut: number } {
  if (!board.length) return { keyframes: existing ?? [], added: 0, cut: 0 };
  const span = board[board.length - 1].t - board[0].t;
  const end = at + span;
  const keep = (existing ?? []).filter((k) => k.t < at - 1 / 60 || k.t > end + 1 / 60);
  const moved = board.map((k) => ({ ...k, t: Math.round((at + k.t - board[0].t) * 1000) / 1000 }));
  const fit = moved.filter((k) => k.t <= duration + 1e-6);
  return { keyframes: [...keep, ...fit].sort((a, b) => a.t - b.t), added: fit.length, cut: moved.length - fit.length };
}
