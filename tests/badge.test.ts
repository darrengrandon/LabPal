import { describe, expect, it } from 'vitest';
import { badgeSvg, clipText, textWidth, uptimeTone } from '@/lib/badge';
import { BADGE_COLORS } from '@/lib/theme-meta';

describe('badgeSvg', () => {
  it('renders label and value with an accessible name', () => {
    const svg = badgeSvg('Home Assistant', '99.95%', 'up');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('role="img" aria-label="Home Assistant: 99.95%"');
    expect(svg).toContain('<title>Home Assistant: 99.95%</title>');
    expect(svg).toContain(`fill="${BADGE_COLORS.up}"`);
    expect(svg).not.toMatch(/gradient|filter|<script|on\w+=/i);
  });
  it('escapes markup in names: no element or attribute injection', () => {
    const svg = badgeSvg('<script>alert(1)</script>" onload="x', 'up', 'down');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('" onload="');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg.match(/<svg/g)).toHaveLength(1);
  });
  it('clips long names and strips control characters, by code point', () => {
    expect(clipText('a'.repeat(100))).toHaveLength(40);
    expect(clipText('a\u0000b\u001fc\u007f')).toBe('abc');
    expect([...clipText('🙂'.repeat(50))]).toHaveLength(40);
    expect(badgeSvg('x'.repeat(500), 'up', 'up').length).toBeLessThan(1200);
  });
  it('width grows with text; tones by uptime', () => {
    expect(textWidth('mmm')).toBeGreaterThan(textWidth('iii'));
    expect([uptimeTone(100), uptimeTone(99), uptimeTone(97.5), uptimeTone(12), uptimeTone(null)]).toEqual(['up', 'up', 'degraded', 'down', 'none']);
  });
});
