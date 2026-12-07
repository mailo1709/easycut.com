import { describe, expect, it } from 'vitest';
import { cleanScript, parsePost, postPrompt, scriptPrompt } from './llmPrompts';

describe('llmPrompts', () => {
  it('liest echte Modellantwort (Qwen 1.5B) aus', () => {
    const r = parsePost('TITEL: Kabinentour Kreuzfahrtschiff\n\nTEXT: "Blick vom Balkon Deck 9 auf das Meer! 🌊 Traumhaft!"\n\nHASHTAGS: #Kreuzfahrtschiff #Balkonkabine #Meer #Travel');
    expect(r.title).toBe('Kabinentour Kreuzfahrtschiff');
    expect(r.caption).toBe('Blick vom Balkon Deck 9 auf das Meer! 🌊 Traumhaft!');
    expect(r.tags).toEqual(['Kreuzfahrtschiff', 'Balkonkabine', 'Meer', 'Travel']);
  });
  it('zieht Hashtags aus dem Text heraus und entfernt Sternchen', () => {
    const r = parsePost('**TITEL:** Sonnenuntergang Mallorca\n**TEXT:** Sonnenuntergang 🌅 #Mallorca #Sunset\n**HASHTAGS:** #travel #mallorca');
    expect(r.title).toBe('Sonnenuntergang Mallorca');
    expect(r.caption).toBe('Sonnenuntergang 🌅');
    expect(r.tags).toEqual(['travel', 'mallorca', 'Mallorca', 'Sunset']);
  });
  it('ohne Format: Text wird zur Beschreibung', () => {
    const r = parsePost('Ein schöner Tag am Meer 🌊 #urlaub');
    expect(r.title).toBe('');
    expect(r.caption).toBe('Ein schöner Tag am Meer 🌊');
    expect(r.tags).toEqual(['urlaub']);
  });
  it('baut Prompts mit Projektinfos', () => {
    const m = postPrompt({ name: 'Deck 9', caption: 'Kabinen-Tour', keywords: ['meer', 'kabine'], platforms: ['tiktok'] });
    expect(m[1].content).toContain('Kabinen-Tour');
    expect(m[1].content).toContain('meer, kabine');
    expect(m[1].content).toContain('TikTok');
    expect(scriptPrompt({ title: 'Tour', notes: 'Hook', seconds: 45 })[1].content).toContain('45-Sekunden');
  });
  it('kappt Wiederholungsschleifen im Skript', () => {
    expect(cleanScript('**HOOK:**\nHallo!\n\n**Notiz:**\n1. Hook\n**Notiz:**\n1. Hook\n\n\n\nEnde')).toBe('HOOK:\nHallo!\n\nNotiz:\n1. Hook\n\nEnde');
  });
});
