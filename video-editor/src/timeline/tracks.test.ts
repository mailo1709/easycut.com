import { describe, it, expect } from 'vitest';
import type { Clip, ProjectData } from '../types';
import { emptyProjectData } from '../types';
import * as T from './tracks';

const mk = (id: string, track: Clip['track'], start: number, duration: number, extra: Partial<Clip> = {}): Clip =>
  ({ id, track, start, duration, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const proj = (...clips: Clip[]): ProjectData => ({ ...emptyProjectData(), clips });
const VID = (d: number) => ({ kind: 'video' as const, duration: d });

describe('Spuren', () => {
  it('ältere Projekte: überlappende Clips bekommen eigene Spuren', () => {
    const d = proj(mk('a', 'overlay', 0, 3), mk('b', 'overlay', 1, 3), mk('c', 'overlay', 5, 1), mk('v', 'video', 0, 4));
    T.ensureLanes(d);
    expect(d.clips.map((c) => [c.id, T.laneOf(c)])).toEqual([['a', 0], ['b', 1], ['c', 0], ['v', 0]]);
    expect(T.laneCount(d, 'overlay')).toBe(2);
    expect(T.laneCount(d, 'video')).toBe(1);
  });
  it('Überschneidung nach dem Verschieben: der gezogene Clip behält seine Spur', () => {
    const d = proj(mk('a', 'text', 0, 3, { lane: 0 }), mk('b', 'text', 2, 3, { lane: 0 }));
    T.settleLanes(d, 'b');
    expect(T.laneOf(d.clips[1])).toBe(0);
    expect(T.laneOf(d.clips[0])).toBe(1);
  });
  it('gesperrte Spuren werden übersprungen, Spuren hinzufügen/entfernen', () => {
    const d = proj(mk('a', 'sfx', 0, 2, { lane: 0 }));
    T.setTrackState(d, 'sfx', 1, { locked: true });
    expect(T.freeLane(d, 'sfx', 0, 1)).toBe(2);
    expect(T.addLane(d, 'sfx')).toBe(1);
    expect(T.addLane(d, 'sfx')).toBe(2);
    expect(T.laneCount(d, 'sfx')).toBe(3);
    expect(T.removeLane(d, 'sfx', 0)).toBe(false); // nicht leer
    expect(T.removeLane(d, 'sfx', 1)).toBe(true);
    expect(T.laneCount(d, 'sfx')).toBe(2);
    expect(T.trackState(d, 'sfx', 1).locked).toBeUndefined();
  });
  it('Ripple-Löschen schließt die Lücke nur in derselben Spur', () => {
    const d = proj(mk('a', 'music', 0, 2, { lane: 0 }), mk('b', 'music', 2, 3, { lane: 0 }), mk('c', 'music', 6, 1, { lane: 0 }), mk('x', 'music', 6, 1, { lane: 1 }));
    expect(T.deleteClips(d, ['b'], true)).toBe(1);
    expect(d.clips.find((c) => c.id === 'c')!.start).toBe(3);
    expect(d.clips.find((c) => c.id === 'x')!.start).toBe(6);
  });
  it('gesperrte Clips werden nicht gelöscht', () => {
    const d = proj(mk('a', 'text', 0, 2, { lane: 1 }));
    T.setTrackState(d, 'text', 1, { locked: true });
    expect(T.deleteClips(d, ['a'], false)).toBe(0);
    expect(d.clips.length).toBe(1);
  });
});

describe('Profi-Schnitt', () => {
  it('Roll: Schnittpunkt wandert, Gesamtlänge bleibt; begrenzt durch die Quelle', () => {
    const a = mk('a', 'video', 0, 4), b = mk('b', 'video', 4, 4, { inPoint: 1 });
    const d = proj({ ...a }, { ...b });
    expect(T.rollEdit(d, 'a', 'b', { ...a }, { ...b }, 1, VID(6), VID(10))).toBe(1);
    expect(d.clips[0].duration).toBe(5);
    expect(d.clips[1]).toMatchObject({ start: 5, duration: 3, inPoint: 2 });
    // nach links höchstens bis inPoint von B = 0
    expect(T.rollEdit(d, 'a', 'b', { ...a }, { ...b }, -3, VID(6), VID(10))).toBe(-1);
    // nach rechts höchstens bis Quelle von A zu Ende (6 s)
    expect(T.rollEdit(d, 'a', 'b', { ...a }, { ...b }, 5, VID(6), VID(10))).toBe(2);
  });
  it('Slip: anderer Ausschnitt, gleiche Position und Länge', () => {
    const c = mk('c', 'video', 2, 3, { inPoint: 4 });
    const d = proj(c);
    T.slipClip(d, 'c', { ...c }, -1.5, VID(10));
    expect(d.clips[0]).toMatchObject({ start: 2, duration: 3, inPoint: 5.5 });
    T.slipClip(d, 'c', { ...c }, -99, VID(10));
    expect(d.clips[0].inPoint).toBe(7); // 10 − 3
    T.slipClip(d, 'c', { ...c }, 99, VID(10));
    expect(d.clips[0].inPoint).toBe(0);
  });
  it('Slide: Nachbarn passen sich an, der Clip bleibt gleich', () => {
    const p = mk('p', 'video', 0, 3), c = mk('c', 'video', 3, 2, { inPoint: 1 }), n = mk('n', 'video', 5, 4, { inPoint: 2 });
    const d = proj({ ...p }, { ...c }, { ...n });
    const t = T.slideClip(d, 'c', { c: { ...c }, prev: { ...p }, next: { ...n } }, 1, { prev: VID(10), next: VID(10) });
    expect(t).toBe(1);
    expect(d.clips.map((x) => [x.start, x.duration, x.inPoint])).toEqual([[0, 4, 0], [4, 2, 1], [6, 3, 3]]);
    // nach links begrenzt durch inPoint des rechten Nachbarn (2 s)
    expect(T.slideClip(d, 'c', { c: { ...c }, prev: { ...p }, next: { ...n } }, -5, { prev: VID(10), next: VID(10) })).toBe(-2);
  });
  it('Sprung zum nächsten Schnitt- oder Markerpunkt', () => {
    const d = proj(mk('a', 'video', 0, 2), mk('b', 'video', 2, 3));
    d.markers = [{ id: 'm', t: 3.5 }];
    expect(T.nextPoint(d, 0, 1)).toBe(2);
    expect(T.nextPoint(d, 2, 1)).toBe(3.5);
    expect(T.nextPoint(d, 3.5, -1)).toBe(2);
  });
});

describe('Lücken und Ausrichten', () => {
  const mk = (id: string, track: any, start: number, duration: number, lane = 0) => ({ id, track, start, duration, lane, assetId: 'a', in: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 }) as any;
  it('findet und schließt Lücken nur in einer Spur', () => {
    const d = { clips: [mk('a', 'music', 0, 2), mk('b', 'music', 3, 1), mk('c', 'music', 5, 1), mk('x', 'sfx', 0, 1)] } as any;
    expect(T.findGaps(d, 'music', 0)).toEqual([{ start: 2, end: 3 }, { start: 4, end: 5 }]);
    expect(T.closeGap(d, 'music', 0, 2)).toBe(1);
    expect(d.clips.map((c: any) => c.start)).toEqual([0, 2, 4, 0]);
    expect(T.findGaps(d, 'music', 0)).toEqual([{ start: 3, end: 4 }]);
  });
  it('richtet aus: gleichzeitig (verschiedene Spuren) und nacheinander', () => {
    const d = { clips: [mk('a', 'music', 1, 2), mk('b', 'sfx', 4, 1), mk('c', 'voice', 2.5, 1)] } as any;
    expect(T.alignClips(d, ['a', 'b', 'c'], 'start')).toBe(true);
    expect(d.clips.map((c: any) => c.start)).toEqual([1, 1, 1]);
    const e = { clips: [mk('a', 'music', 0, 2), mk('b', 'music', 5, 1), mk('c', 'sfx', 9, 1)] } as any;
    expect(T.alignClips(e, ['a', 'b', 'c'], 'chain')).toBe(true);
    expect(e.clips.map((c: any) => c.start)).toEqual([0, 2, 3]);
  });
  it('bricht ab, wenn sich Clips überschneiden würden', () => {
    const d = { clips: [mk('a', 'music', 0, 2), mk('b', 'music', 5, 1)] } as any;
    expect(T.alignClips(d, ['a', 'b'], 'start')).toBe(false);
    expect(d.clips.map((c: any) => c.start)).toEqual([0, 5]);
  });
});
