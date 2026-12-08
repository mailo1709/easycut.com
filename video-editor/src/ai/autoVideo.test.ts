import { describe, it, expect } from 'vitest';
import { parseAutoVideo, draftToPlan, autoVideoPrompt, sceneCount, materialWords } from './autoVideo';

describe('Video aus einem Satz', () => {
  it('liest das Format TITEL/STIMMUNG/SZENE | BILD', () => {
    const d = parseAutoVideo('**TITEL:** Herbst im Wald\nSTIMMUNG: ruhig\n1. SZENE: Die Blätter fallen leise. | BILD: wald, herbst, forest\nSZENE 2: Nebel liegt über dem Bach. | BILD: nebel, bach, fog');
    expect(d.title).toBe('Herbst im Wald');
    expect(d.mood).toBe('ruhig');
    expect(d.scenes).toHaveLength(2);
    expect(d.scenes[0]).toEqual({ text: 'Die Blätter fallen leise.', search: ['wald', 'herbst', 'forest'] });
  });
  it('kommt mit Fließtext ohne Format zurecht', () => {
    const d = parseAutoVideo('Der Morgen beginnt. Die Sonne steigt. Vögel singen. Ein neuer Tag.', 'Morgen');
    expect(d.title).toBe('Morgen');
    expect(d.scenes.length).toBe(2);
    expect(d.mood).toBe('ausgewogen');
  });
  it('baut einen Story-Plan mit KI- und Material-Suchwörtern und passender Musik', () => {
    const p = draftToPlan({ title: 'Stadt', mood: 'dynamisch', scenes: [{ text: 'Die Stadt erwacht.', search: ['city', 'morgen'] }, { text: 'Autos rauschen vorbei.', search: [] }] }, { material: 'Drohne, Nacht' });
    expect(p.title).toBe('Stadt');
    expect(p.scenes).toHaveLength(2);
    expect(p.scenes[0].search.slice(0, 4)).toEqual(['city', 'morgen', 'drohne', 'nacht']);
    expect(p.scenes[1].search).toContain('drohne');
    expect(p.scenes.every((s) => s.mood === 'elektronisch')).toBe(true);
  });
  it('Prompt nennt Länge, Szenenzahl und Material', () => {
    const m = autoVideoPrompt({ brief: 'Ein Tag am Meer', seconds: 30, material: 'Strand' });
    expect(m[1].content).toContain('30 Sekunden');
    expect(m[1].content).toContain(`${sceneCount(30)} Szenen`);
    expect(m[1].content).toContain('Strand');
    expect(materialWords('Natur, Drohne / ruhig')).toEqual(['natur', 'drohne', 'ruhig']);
  });
});
