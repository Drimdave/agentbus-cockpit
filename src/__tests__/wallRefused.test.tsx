// @vitest-environment jsdom
// Refused tool calls in the box (0.7.7, StaysUp/agentbus#866, cockpit#357):
// wall.refused matched by tool_id shows "refused" (with path when non-empty)
// or "possibly refused" when refused.unconfirmed is true, never a blank path.
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { ReplayDataSource } from '../data/ReplayDataSource';
import { callRefusal, pairToolCalls, toolRefusal } from '../data/turns';
import { CockpitEvent } from '../types';
import { click, ev, jsonl, openCall, render } from './helpers';

const q = (r: { container: HTMLElement }, sel: string) => r.container.querySelector(sel);
const tab = (r: { container: HTMLElement }, name: string) =>
  Array.from(r.container.querySelectorAll('#d-tabs .tab')).find((t) => t.textContent === name);

describe('wall.refused on tool calls (#357)', () => {
  it('pairs wall.refused by tool_id, skips unmatched and expected events, and strips blank paths', () => {
    const events: CockpitEvent[] = [
      ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 'toolu_1', tool_name: 'Bash', tool_input: { command: 'touch /etc/hosts' } }),
      ev({ kind: 'tool.completed', session: 's1', turn: 'T', exchange: 'x2', tool_id: 'toolu_1', tool_error: true, tool_output: 'Exit code 1\ntouch: /etc/hosts: Operation not permitted' }),
      ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 'toolu_2', tool_name: 'Bash', tool_input: { command: 'echo ok > /root/x' } }),
      ev({ kind: 'tool.completed', session: 's1', turn: 'T', exchange: 'x2', tool_id: 'toolu_2', tool_error: true, tool_output: 'Exit code 1\nOperation not permitted' }),
      ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 'toolu_3', tool_name: 'Bash', tool_input: { command: 'echo ok' } }),
      ev({ kind: 'tool.completed', session: 's1', turn: 'T', exchange: 'x2', tool_id: 'toolu_3', tool_error: false, tool_output: 'ok' }),
      // Confirmed write with path, plus a duplicate path and a second path.
      ev({ kind: 'wall.refused', session: 's1', turn: 'T', tool_id: 'toolu_1', tool_name: 'Bash', refused: { path: '/etc/hosts', operation: 'file-write-create', process: 'touch' } }),
      ev({ kind: 'wall.refused', session: 's1', turn: 'T', tool_id: 'toolu_1', tool_name: 'Bash', refused: { path: '/etc/hosts', operation: 'file-write-data', process: 'touch' } }),
      ev({ kind: 'wall.refused', session: 's1', turn: 'T', tool_id: 'toolu_1', tool_name: 'Bash', refused: { path: '   ', operation: '', process: '' } }),
      // Unconfirmed (Linux / wording only) with empty path.
      ev({ kind: 'wall.refused', session: 's1', turn: 'T', tool_id: 'toolu_2', tool_name: 'Bash', refused: { path: '', operation: '', process: '', unconfirmed: true } }),
      // Expected CLI-internal refusal and unmatched refusal stay off tool calls.
      ev({ kind: 'wall.refused', session: 's1', turn: 'T', tool_id: 'toolu_3', refused: { path: '/Users/a/.claude/cache', operation: 'file-write-create', process: 'claude', expected: true } }),
      ev({ kind: 'wall.refused', session: 's1', turn: 'T', refused: { path: '/tmp/unmatched', operation: 'file-write-create', process: 'node' } }),
    ];

    const pairs = pairToolCalls(events, events);
    expect(pairs).toHaveLength(3);
    expect(toolRefusal(pairs[0].refused)).toEqual({ unconfirmed: false, paths: ['/etc/hosts'] });
    expect(toolRefusal(pairs[1].refused)).toEqual({ unconfirmed: true, paths: [] });
    expect(pairs[2].refused).toBeUndefined();
    expect(toolRefusal(pairs[2].refused)).toBeUndefined();

    // callRefusal shares the same normalization: trimmed, deduplicated paths and expected filtering.
    expect(callRefusal(pairs[0].requested, events)).toEqual({ possible: false, paths: ['/etc/hosts'] });
    expect(callRefusal(pairs[1].requested, events)).toEqual({ possible: true, paths: [] });
    expect(callRefusal(pairs[2].requested, events)).toBeUndefined();
    const blankOnlyCall = ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 'toolu_blank', tool_name: 'Bash' });
    const blankOnlyRefusal = ev({ kind: 'wall.refused', session: 's1', turn: 'T', tool_id: 'toolu_blank', refused: { path: '   ', operation: '', process: '' } });
    expect(callRefusal(blankOnlyCall, [blankOnlyCall, blankOnlyRefusal])).toEqual({ possible: false, paths: [] });
    expect(toolRefusal([blankOnlyRefusal])).toEqual({ unconfirmed: false, paths: [] });
  });

  it('shows "refused" with path, "refused" without blank path, and "possibly refused" across Tools, Call, and Events', async () => {
    const events: CockpitEvent[] = [
      ev({ kind: 'turn.started', session: 's1', turn: 'T', exchange: 'x1', text: 'check writes', agent: 'claude', folder: '/w' }),
      ev({ kind: 'model.requested', session: 's1', turn: 'T', exchange: 'x1', model: 'claude-sonnet-4-6' }),
      ev({ kind: 'model.responded', session: 's1', turn: 'T', exchange: 'x1', status: 200, stop_reason: 'tool_use' }),
      // 1. Confirmed refusal with path (macOS).
      ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 't_path', tool_name: 'Bash', tool_input: { command: 'touch /etc/hosts' } }),
      // 2. Confirmed refusal with empty path (e.g. past 20 writes cap).
      ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 't_empty', tool_name: 'Bash', tool_input: { command: 'touch /var/out' } }),
      // 3. Unconfirmed refusal with empty path (Linux / system words only).
      ev({ kind: 'tool.requested', session: 's1', turn: 'T', exchange: 'x1', tool_id: 't_unconf', tool_name: 'Bash', tool_input: { command: 'touch /root/a' } }),
      ev({ kind: 'tool.completed', session: 's1', turn: 'T', exchange: 'x2', tool_id: 't_path', tool_error: true, tool_output: 'Exit code 1\nOperation not permitted' }),
      ev({ kind: 'tool.completed', session: 's1', turn: 'T', exchange: 'x2', tool_id: 't_empty', tool_error: false, tool_output: 'done' }),
      ev({ kind: 'tool.completed', session: 's1', turn: 'T', exchange: 'x2', tool_id: 't_unconf', tool_error: true, tool_output: 'Exit code 1\nRead-only file system' }),
      ev({
        kind: 'wall.refused',
        session: 's1',
        turn: 'T',
        tool_id: 't_path',
        tool_name: 'Bash',
        commands: ['touch /etc/hosts'],
        text: 'A write outside your folder was refused.',
        refused: { path: '/etc/hosts', operation: 'file-write-create', process: 'touch' },
      }),
      ev({
        kind: 'wall.refused',
        session: 's1',
        turn: 'T',
        tool_id: 't_empty',
        tool_name: 'Bash',
        refused: { path: '', operation: '', process: '' },
      }),
      ev({
        kind: 'wall.refused',
        session: 's1',
        turn: 'T',
        tool_id: 't_unconf',
        tool_name: 'Bash',
        commands: ['touch /root/a'],
        refused: { path: '', operation: '', process: '', unconfirmed: true },
      }),
      ev({ kind: 'turn.completed', session: 's1', turn: 'T', exchange: 'x2', outcome: 'completed' }),
    ];

    const r = await render(<App dataSource={new ReplayDataSource(jsonl(events))} />);
    await click(q(r, '#convo .tb'));

    // 1. Tools tab
    await click(tab(r, 'Tools'));
    expect(q(r, '#d-body .tab-sum')!.textContent).toBe('3 tool calls · 2 failed · 2 refused · 1 possibly refused');
    const cards = Array.from(r.container.querySelectorAll('#d-body .tcard'));
    expect(cards).toHaveLength(3);

    // Card 1: confirmed with path
    expect(cards[0].querySelector('.refused')!.textContent).toBe('refused · /etc/hosts');
    expect(cards[0].querySelector('.refused code')!.textContent).toBe('/etc/hosts');

    // Card 2: confirmed with empty path — no blank path, no trailing separator, no empty <code>
    expect(cards[1].querySelector('.refused')!.textContent).toBe('refused');
    expect(cards[1].querySelector('.refused code')).toBeNull();

    // Card 3: unconfirmed with empty path — "possibly refused", no blank path
    expect(cards[2].querySelector('.refused')!.textContent).toBe('possibly refused');
    expect(cards[2].querySelector('.refused code')).toBeNull();

    // 2. Events tab
    await click(tab(r, 'Events'));
    const reqRows = Array.from(r.container.querySelectorAll('tr.ev')).filter(
      (row) => row.querySelector('.ty')?.textContent === 'tool.requested'
    );
    expect(reqRows[0].querySelector('.sm .warn')!.textContent).toBe('refused');
    expect(Array.from(reqRows[0].querySelectorAll('.sm code')).map((c) => c.textContent)).toEqual(['Bash', '/etc/hosts']);
    expect(reqRows[1].querySelector('.sm .warn')!.textContent).toBe('refused');
    expect(reqRows[1].querySelectorAll('.sm code')).toHaveLength(1); // only tool_name, never a blank path
    expect(reqRows[2].querySelector('.sm .warn')!.textContent).toBe('possibly refused');
    expect(reqRows[2].querySelectorAll('.sm code')).toHaveLength(1);

    const wallRows = Array.from(r.container.querySelectorAll('tr.ev')).filter(
      (row) => row.querySelector('.ty')?.textContent === 'wall.refused'
    );
    expect(wallRows).toHaveLength(3);
    expect(wallRows[0].querySelector('.sm')!.textContent).toBe('refused · /etc/hosts');
    expect(wallRows[1].querySelector('.sm')!.textContent).toBe('refused · Bash');
    expect(wallRows[2].querySelector('.sm')!.textContent).toBe('possibly refused · Bash');

    // Expanding unconfirmed wall.refused never shows empty Path/Operation/Process rows.
    await click(wallRows[2]);
    const unconfDetail = r.container.querySelector('tr.ev-open')!.textContent!;
    expect(unconfDetail).toContain('possibly refused');
    expect(unconfDetail).toContain('touch /root/a');
    expect(unconfDetail).not.toContain('Path');
    expect(unconfDetail).not.toContain('Operation');
    expect(unconfDetail).not.toContain('Process');

    // Expanding confirmed wall.refused with path shows labeled Path, Operation, Process metadata and Note.
    await click(wallRows[0]);
    const confOpen = r.container.querySelector('tr.ev-open')!;
    const kvSpans = Array.from(confOpen.querySelectorAll('.kvs > span')).map((s) => s.textContent);
    const kv: Record<string, string> = {};
    for (let i = 0; i + 1 < kvSpans.length; i += 2) kv[kvSpans[i] ?? ''] = kvSpans[i + 1] ?? '';
    expect(kv['Box']).toBe('refused');
    expect(kv['Path']).toBe('/etc/hosts');
    expect(kv['Operation']).toBe('file-write-create');
    expect(kv['Process']).toBe('touch');
    expect(confOpen.textContent).toContain('A write outside your folder was refused.');

    // 3. CallPanel Reply tab
    await openCall(r.container);
    await click(tab(r, 'Reply'));
    const askedRows = Array.from(r.container.querySelectorAll('.asked tbody tr'));
    expect(askedRows).toHaveLength(3);
    expect(askedRows[0].querySelector('td:last-child')!.textContent).toBe('failedrefused · /etc/hosts');
    expect(askedRows[1].querySelector('td:last-child')!.textContent).toBe('okrefused');
    expect(askedRows[1].querySelector('td:last-child code')).toBeNull();
    expect(askedRows[2].querySelector('td:last-child')!.textContent).toBe('failedpossibly refused');
    expect(askedRows[2].querySelector('td:last-child code')).toBeNull();

    r.unmount();
  });
});
