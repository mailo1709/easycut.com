import type { TextStyle } from '../../types';
import ColorField from '../color/ColorPicker';
import { updateText } from '../../store/actions';
import { useProject } from '../../store/projectStore';
import { useAllFonts } from '../../library/fonts';
import { TEXT_ANIMS, TEXT_LOOPS } from '../../engine/effects';
import { Row, Slider, Seg, pct } from './controls';
import { useState } from 'react';
import { saveTextStyle } from '../../library/userLib';
import { textToFile } from '../../engine/textTemplates';
import { shareOrDownload } from '../../ui/share';
import type { TextDeco } from '../../types';

const DECOS: { id: TextDeco; label: string }[] = [
  { id: 'none', label: 'Keine' }, { id: 'bar', label: '▌ Balken' }, { id: 'underline', label: '▁ Unterstrich' }, { id: 'callout', label: '💬 Sprechblase' }, { id: 'arrow', label: '➜ Pfeil' },
];
const DIRS: { id: 'left' | 'right' | 'up' | 'down'; label: string }[] = [{ id: 'left', label: '←' }, { id: 'right', label: '→' }, { id: 'up', label: '↑' }, { id: 'down', label: '↓' }];

const mk = (id: string) => (p: Partial<TextStyle>, live = false) => updateText(id, p, live);

export function TextContentSection({ id, t }: { id: string; t: TextStyle }) {
  const set = mk(id);
  const fonts = useAllFonts();
  return (
    <>
      <Row label="Text">
        <textarea className="field min-h-[80px]" value={t.content} onFocus={() => useProject.getState().beginGesture()} onChange={(e) => set({ content: e.target.value }, true)} data-testid="text-content" />
      </Row>
      <Row label="Schrift">
        <div className="flex gap-1.5 overflow-x-auto scroll-thin pb-1">
          {fonts.map((f) => (
            <button key={f.family} className={t.font === f.family ? 'opt-on' : 'opt'} style={{ fontFamily: `"${f.family}"` }} onClick={() => set({ font: f.family })}>{f.label}</button>
          ))}
        </div>
      </Row>
    </>
  );
}

export function TextStyleSection({ id, t }: { id: string; t: TextStyle }) {
  const set = mk(id);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <button className={t.bold ? 'opt-on' : 'opt'} onClick={() => set({ bold: !t.bold })}><b>B</b></button>
        <button className={t.italic ? 'opt-on' : 'opt'} onClick={() => set({ italic: !t.italic })}><i>I</i></button>
        <button className={t.uppercase ? 'opt-on' : 'opt'} onClick={() => set({ uppercase: !t.uppercase })}>AA</button>
        <button className={t.box ? 'opt-on' : 'opt'} onClick={() => set({ box: !t.box })}>▭ Box</button>
        {(['left', 'center', 'right'] as const).map((al) => <button key={al} className={t.align === al ? 'opt-on' : 'opt'} onClick={() => set({ align: al })}>{al === 'left' ? '⟸' : al === 'center' ? '≡' : '⟹'}</button>)}
      </div>
      <Row label="Größe"><Slider value={t.size} min={20} max={260} step={1} onChange={(v, l) => set({ size: v }, l)} /></Row>
      <div className="grid grid-cols-3 gap-2">
        <Row label="Farbe"><ColorField label="Textfarbe" value={t.color} onChange={(v, l) => set({ color: v }, l)} testid="color-text" /></Row>
        <Row label="Kontur"><ColorField label="Konturfarbe" value={t.outlineColor} onChange={(v, l) => set({ outlineColor: v }, l)} testid="color-outline" /></Row>
        <Row label="Box"><ColorField label="Boxfarbe" value={t.boxColor} onChange={(v, l) => set({ boxColor: v }, l)} testid="color-box" /></Row>
      </div>
      {t.highlightColor !== undefined && (
        <Row label="Highlight-Farbe (Wort-für-Wort)"><ColorField label="Highlight-Farbe" value={t.highlightColor} onChange={(v, l) => set({ highlightColor: v }, l)} testid="color-highlight" /></Row>
      )}
      <Row label="Konturstärke"><Slider value={t.outlineWidth} min={0} max={20} step={0.5} onChange={(v, l) => set({ outlineWidth: v }, l)} /></Row>
      <Row label="Schatten"><Slider value={t.shadowBlur} min={0} max={60} step={1} onChange={(v, l) => set({ shadowBlur: v, shadowOffset: v > 0 ? Math.max(2, t.shadowOffset) : 0 }, l)} /></Row>
      <div className="grid grid-cols-2 gap-2">
        <Row label="Position X"><Slider value={t.x} min={0} max={1} step={0.005} onChange={(v, l) => set({ x: v }, l)} fmt={pct} /></Row>
        <Row label="Position Y"><Slider value={t.y} min={0} max={1} step={0.005} onChange={(v, l) => set({ y: v }, l)} fmt={pct} /></Row>
      </div>
      <TextFineSection id={id} t={t} />
    </>
  );
}

/** Feinschliff: Laufweite, Zeilenabstand, Verlauf, Leuchten, Grafik-Element; als Vorlage sichern */
function TextFineSection({ id, t }: { id: string; t: TextStyle }) {
  const set = mk(id);
  const [name, setName] = useState('');
  const g = t.gradient ?? { on: false, from: '#22d3ee', to: '#e879f9', angle: 0 };
  const glow = t.glow ?? { color: '#a855f7', size: 0 };
  return (
    <div className="flex flex-col gap-2 border-t border-ink-700 pt-2" data-testid="text-fine">
      <div className="label">✨ Feinschliff</div>
      <div className="grid grid-cols-2 gap-2">
        <Row label="Laufweite"><Slider value={t.letterSpacing ?? 0} min={-10} max={60} step={1} onChange={(v, l) => set({ letterSpacing: v || undefined }, l)} fmt={(v) => (v > 0 ? '+' : '') + v} testid="text-ls" /></Row>
        <Row label="Zeilenabstand"><Slider value={t.lineHeight ?? 1.18} min={0.7} max={2.5} step={0.02} onChange={(v, l) => set({ lineHeight: v }, l)} fmt={(v) => v.toFixed(2) + '×'} testid="text-lh" /></Row>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <button className={g.on ? 'opt-on' : 'opt'} onClick={() => set({ gradient: { ...g, on: !g.on } })} data-testid="text-grad">🌈 Farbverlauf {g.on ? 'an' : 'aus'}</button>
        {g.on && (
          <>
            <div className="w-24"><ColorField label="Verlauf von" alpha={false} value={g.from} onChange={(v, l) => set({ gradient: { ...g, from: v } }, l)} testid="color-grad-from" /></div>
            <div className="w-24"><ColorField label="Verlauf bis" alpha={false} value={g.to} onChange={(v, l) => set({ gradient: { ...g, to: v } }, l)} testid="color-grad-to" /></div>
          </>
        )}
      </div>
      {g.on && <Row label="Richtung"><Slider value={g.angle} min={0} max={360} step={5} onChange={(v, l) => set({ gradient: { ...g, angle: v } }, l)} fmt={(v) => v + '°'} testid="text-grad-angle" /></Row>}
      <div className="grid grid-cols-[1fr_6rem] gap-2 items-end">
        <Row label="Leuchten"><Slider value={glow.size} min={0} max={100} step={1} onChange={(v, l) => set({ glow: v ? { ...glow, size: v } : undefined }, l)} fmt={(v) => (v ? String(v) : 'Aus')} testid="text-glow" /></Row>
        <ColorField label="Leuchtfarbe" alpha={false} value={glow.color} onChange={(v, l) => set({ glow: { ...glow, color: v, size: glow.size || 30 } }, l)} testid="color-glow" />
      </div>
      <Row label="Grafik (Bauchbinde, Sprechblase, Pfeil)"><Seg value={t.deco ?? 'none'} options={DECOS} onChange={(v) => set({ deco: v === 'none' ? undefined : v, decoColor: t.decoColor ?? '#facc15' })} testid="text-deco" /></Row>
      {t.deco && t.deco !== 'none' && (
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-28"><ColorField label="Grafikfarbe" value={t.decoColor ?? '#facc15'} onChange={(v, l) => set({ decoColor: v }, l)} testid="color-deco" /></div>
          {t.deco === 'arrow' && <Seg value={t.arrowDir ?? 'right'} options={DIRS} onChange={(v) => set({ arrowDir: v })} testid="text-arrow" />}
        </div>
      )}
      <div className="flex items-center gap-1.5 flex-wrap">
        <input className="field !py-1.5 !text-xs flex-1 min-w-[120px]" placeholder="Name der Vorlage" value={name} onChange={(e) => setName(e.target.value)} data-testid="text-tpl-name" />
        <button className="opt !min-h-[34px] !text-xs" data-testid="text-tpl-save" onClick={async () => { await saveTextStyle(name.trim() || t.content.replace(/\s+/g, ' ').slice(0, 24) || 'Meine Vorlage', t); }}>⭐ Als Vorlage</button>
        <button className="opt !min-h-[34px] !text-xs" data-testid="text-tpl-export" title="Als Datei sichern/teilen"
          onClick={() => { const n = name.trim() || t.content.replace(/\s+/g, ' ').slice(0, 24) || 'Text-Vorlage'; shareOrDownload(new File([textToFile(n, t)], `${n.replace(/[^\wäöüÄÖÜß -]/g, '').trim() || 'Text'}.easycut-text.json`, { type: 'application/json' })); }}>⤓ Datei</button>
      </div>
    </div>
  );
}

export function TextAnimSection({ id, t }: { id: string; t: TextStyle }) {
  const set = mk(id);
  return (
    <>
      <Row label="Einblenden"><Seg value={t.animIn} options={TEXT_ANIMS} onChange={(v) => set({ animIn: v })} testid="anim-in" /></Row>
      <Row label="Ausblenden"><Seg value={t.animOut} options={TEXT_ANIMS.filter((x) => x.id !== 'typewriter' && x.id !== 'words')} onChange={(v) => set({ animOut: v })} testid="anim-out" /></Row>
      <div className="grid grid-cols-2 gap-2">
        <Row label="Dauer Einblenden"><Slider value={t.animDuration} min={0.1} max={2} step={0.05} onChange={(v, l) => set({ animDuration: v }, l)} fmt={(v) => v.toFixed(2) + 's'} testid="anim-dur" /></Row>
        <Row label="Dauer Ausblenden"><Slider value={t.animOutDuration ?? t.animDuration} min={0.1} max={2} step={0.05} onChange={(v, l) => set({ animOutDuration: v }, l)} fmt={(v) => v.toFixed(2) + 's'} testid="anim-out-dur" /></Row>
      </div>
      <Row label="Stärke der Bewegung (Weg, Drehung, Zoom)"><Slider value={t.animStrength ?? 1} min={0.2} max={3} step={0.05} onChange={(v, l) => set({ animStrength: v }, l)} fmt={(v) => Math.round(v * 100) + ' %'} testid="anim-strength" /></Row>
      <Row label="Dauer-Animation (die ganze Zeit)"><Seg value={t.loop ?? 'none'} options={TEXT_LOOPS} onChange={(v) => set({ loop: v })} testid="loop" /></Row>
      {t.loop && t.loop !== 'none' && (
        <Row label={t.loop === 'marquee' ? 'Lauftext-Tempo' : 'Tempo'}><Slider value={t.loopSpeed ?? 1} min={0.2} max={4} step={0.05} onChange={(v, l) => set({ loopSpeed: v }, l)} fmt={(v) => v.toFixed(2) + '×'} testid="loop-speed" /></Row>
      )}
    </>
  );
}
