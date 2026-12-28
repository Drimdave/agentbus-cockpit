// @vitest-environment jsdom
// The New session dialog waits for its agents and harnesses before drawing the
// form, using the same Loading state as New agent, so nothing appears late or
// shifts once the form draws (#296).
import { describe, expect, it, vi } from 'vitest';
import { NewSessionDialog } from '../components/NewSessionDialog';
import { Harness, SavedAgent } from '../types';
import { flush, render } from './helpers';

const HARNESSES: Harness[] = [
  {
    name: 'claude',
    label: 'Claude Code',
    found: true,
    runners: [],
    access: [{ kind: 'subscription', label: 'Claude subscription', models: ['sonnet', 'opus'], any_model: true }],
  } as Harness,
];

const DIRECT_AGENT: SavedAgent = {
  id: 'ag_dir',
  name: 'Direct Claude',
  harness: 'claude',
  access: 'subscription',
  mode: 'direct',
} as SavedAgent;

const COPY_AGENT: SavedAgent = {
  id: 'ag_copy',
  name: 'Copy Claude',
  harness: 'claude',
  access: 'subscription',
  mode: 'copy',
} as SavedAgent;

describe('NewSessionDialog opening (#296)', () => {
  it('shows Loading until agents and harnesses arrive, then draws the direct-agent form whole without an Add folder flicker', async () => {
    let resolveAgents!: (list: SavedAgent[]) => void;
    let resolveHarnesses!: (list: Harness[]) => void;
    const loadAgents = () => new Promise<SavedAgent[]>((r) => (resolveAgents = r));
    const loadHarnesses = () => new Promise<Harness[]>((r) => (resolveHarnesses = r));

    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    const r = await render(
      <NewSessionDialog
        loadAgents={loadAgents}
        loadHarnesses={loadHarnesses}
        onStart={vi.fn(async () => {})}
        onClose={() => {}}
        folders={[{ ref: 'fld_1', name: 'app' }]}
      />
    );
    try {
      const dialog = document.querySelector('.session-dialog')!;
      expect(dialog.querySelector('.loading')).not.toBeNull();
      expect(dialog.querySelector('.nd-scroll')).toBeNull();
      expect(dialog.querySelector('input, [role="combobox"], .nd-add-folder, .nd-start')).toBeNull();
      expect(document.activeElement).toBe(dialog);

      // Still loading while harnesses are pending.
      resolveAgents([DIRECT_AGENT]);
      await flush();
      expect(dialog.querySelector('.loading')).not.toBeNull();
      expect(dialog.querySelector('.nd-scroll')).toBeNull();
      expect(document.activeElement).toBe(dialog);

      // Once both arrive, the whole form draws at once: agent summary line present,
      // no Add folder button for a direct agent, Start enabled, and focus moves to
      // the first control.
      resolveHarnesses(HARNESSES);
      await flush();
      expect(dialog.querySelector('.loading')).toBeNull();
      expect(dialog.querySelector('.nd-scroll')).not.toBeNull();
      expect(dialog.querySelector('.nd-note')?.textContent).toContain('Claude Code');
      expect(dialog.querySelector('.nd-add-folder')).toBeNull();
      expect((dialog.querySelector('.nd-start') as HTMLButtonElement).disabled).toBe(false);
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(dialog);
    } finally {
      r.unmount();
      expect(document.activeElement).toBe(opener);
      opener.remove();
    }
  });

  it('draws a copy-agent form whole with agent details and Add folder present on its first draw', async () => {
    let resolveAgents!: (list: SavedAgent[]) => void;
    const loadAgents = () => new Promise<SavedAgent[]>((r) => (resolveAgents = r));

    const r = await render(
      <NewSessionDialog
        loadAgents={loadAgents}
        loadHarnesses={async () => HARNESSES}
        onStart={vi.fn(async () => {})}
        onClose={() => {}}
        folders={[{ ref: 'fld_1', name: 'app' }]}
      />
    );

    const dialog = document.querySelector('.session-dialog')!;
    expect(dialog.querySelector('.loading')).not.toBeNull();
    expect(dialog.querySelector('.nd-add-folder')).toBeNull();

    resolveAgents([COPY_AGENT]);
    await flush();
    expect(dialog.querySelector('.loading')).toBeNull();
    expect(dialog.querySelector('.nd-note')?.textContent).toContain('Claude Code');
    expect(dialog.querySelector('.nd-add-folder')).not.toBeNull();
    r.unmount();
  });

  it('shows the API error and Cancel without drawing an empty form when loading agents fails', async () => {
    let rejectAgents!: (err: Error) => void;
    const loadAgents = () => new Promise<SavedAgent[]>((_, rej) => (rejectAgents = rej));

    const r = await render(
      <NewSessionDialog
        loadAgents={loadAgents}
        onStart={vi.fn(async () => {})}
        onClose={() => {}}
      />
    );

    const dialog = document.querySelector('.session-dialog')!;
    expect(dialog.querySelector('.loading')).not.toBeNull();

    rejectAgents(new Error('agent store unavailable'));
    await flush();
    expect(dialog.querySelector('.loading')).toBeNull();
    expect(dialog.querySelector('.form-error')?.textContent).toContain('agent store unavailable');
    expect(dialog.querySelector('.nd-scroll')).toBeNull();
    expect(dialog.querySelector('.nd-start')).toBeNull();
    const cancel = dialog.querySelector('.nd-actions button');
    expect(cancel?.textContent).toBe('Cancel');
    expect(document.activeElement).toBe(cancel);
    r.unmount();
  });
});
