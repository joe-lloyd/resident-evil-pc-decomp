const $ = (id) => document.getElementById(id);
// The tour changes overlay display settings and restores them on close.
// It never applies mask edits or changes collision, items, or story state.
export function startTutorial() {
  const controls = [
    'workspace-layout',
    'layer-preset',
    'show-masks',
    'show-background',
    'show-mask-boxes',
    'show-actions',
    'show-collision',
    'mask-colors',
    'mask-opacity',
    'scene-source',
    'collision-style',
    'overlay-target',
  ];
  const steps = [
    {
      title: '1. Watch the game',
      target: 'scene-panel',
      preset: 'clean',
      text: 'The game draws debug overlays directly at its normal frame rate. This panel only sends switches; automatic captures are off. Keep the game and tool side by side, choose an Inspect preset, and watch the game window. This tour changes visual overlays only and restores your display settings when closed.',
    },
    {
      title: '2. Foreground masks',
      target: 'scene-panel',
      preset: 'masks',
      text: 'Cyan pixels are pieces of the background that can cover the character: railings, furniture, walls and other foreground sections. They are image sprites, not collision barriers. Colors → Sections gives each sprite a different color; Depth colors them by sorting distance. Sprite bounds exposes the underlying rectangles. Choose a Mask number in the selection list to highlight that sprite in the game. Capture now takes one picture if you want to click a section visually.',
    },
    {
      title: '3. Collision outlines',
      target: 'map-panel',
      preset: 'collision',
      layout: 'native',
      text: 'Coral lines show the edges of solid collision footprints. Merged outlines hides the shared edges between adjoining rectangular records; Individual records shows how the room stores them. The game still uses its original records. In the game these outlines lie on the floor plane; use the top-down map to check exact X/Z placement. They do not trace the artwork.',
    },
    {
      title: '4. Interaction areas',
      target: 'scene-panel',
      preset: 'actions',
      layout: 'native',
      text: 'Colored outlines mark live items, doors, triggers and room props. Dashed areas need the action button; solid areas can activate automatically. The in-game IDs match the selection list. Choose an area to highlight it and read its label and parameters. The white circle marks the probe 600 units ahead of the player; some triggers test the player’s own position instead. Selection tells you which test is used.',
    },
    {
      title: '5. Read the map',
      target: 'map-panel',
      preset: 'actions',
      layout: 'map',
      text: 'The green arrow is the player, red dots are enemies, and the green line is the walking trail. Camera numbers show where cameras sit and point. Colored switch zones indicate where a camera changes; their colors match the destination camera. The map follows the live game even when the scene picture is frozen.',
    },
    {
      title: '6. Select and report',
      target: 'selection-panel',
      preset: 'masks',
      text: 'Select scene part follows the current game camera and highlights the selected mask or area in-game. Write what is wrong in Polish feedback. Save feedback takes a single screenshot with the game overlays and records the frame, camera, position and selection. Capture now opens a still picture for visual selection; Freeze view affects only that picture.',
    },
    {
      title: '7. Preview a mask correction',
      target: 'mask-controls',
      preset: 'masks',
      text: 'With a mask selected, Send to background disables that foreground sprite; Show foreground restores it. Apply depth changes how it sorts against characters. These buttons change the running game and are separate from the tour. Reset camera edits restores the original; loading a camera also resets edits. Export mask RDT writes a separate room file. Close the tour to return to your previous display.',
    },
  ];
  let index = 0,
    saved;
  const seen = () => {
    try {
      localStorage.setItem('re1-inspector-tour', 'seen');
    } catch {}
  };
  try {
    $('welcome').hidden = localStorage.getItem('re1-inspector-tour') === 'seen';
  } catch {}
  function render() {
    const step = steps[index];
    document.querySelectorAll('.tour-highlight').forEach((el) => el.classList.remove('tour-highlight'));
    $('workspace-layout').value = step.layout ?? 'native';
    $('workspace-layout').dispatchEvent(new Event('change'));
    $('scene-source').value = 'live';
    $('layer-preset').value = step.preset;
    $('layer-preset').dispatchEvent(new Event('change'));
    const target = $(step.target);
    (target.hidden ? $('selection-panel') : target).classList.add('tour-highlight');
    $('tour-title').textContent = step.title;
    $('tour-text').textContent = step.text;
    $('tour-step').textContent = `${index + 1} / ${steps.length} · display tour`;
    $('tour-back').disabled = index === 0;
    $('tour-next').textContent = index === steps.length - 1 ? 'Finish' : 'Next';
  }
  function open() {
    if (saved) return;
    saved = controls.map((id) => ({ id, value: $(id).value, checked: $(id).checked }));
    index = 0;
    $('tutorial').hidden = false;
    $('welcome').hidden = true;
    seen();
    render();
  }
  function close() {
    if (!saved) return;
    for (const control of saved) {
      $(control.id).value = control.value;
      $(control.id).checked = control.checked;
    }
    saved = null;
    $('tutorial').hidden = true;
    document.querySelectorAll('.tour-highlight').forEach((el) => el.classList.remove('tour-highlight'));
    $('workspace-layout').dispatchEvent(new Event('change'));
    document.dispatchEvent(new Event('inspector-redraw'));
    $('open-tutorial').focus();
  }
  $('open-tutorial').onclick = open;
  $('welcome-tour').onclick = open;
  $('dismiss-welcome').onclick = () => {
    $('welcome').hidden = true;
    seen();
  };
  $('tour-close').onclick = close;
  $('tour-back').onclick = () => {
    if (index > 0) {
      index--;
      render();
    }
  };
  $('tour-next').onclick = () => {
    if (index === steps.length - 1) close();
    else {
      index++;
      render();
    }
  };
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && saved) close();
  });
}
