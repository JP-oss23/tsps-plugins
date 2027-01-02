// Tower of Life's three widget calculators, using only the player's widget tree and varbits.
type Widget = (id: number) => Record<string, any> | undefined;
const pipes = [
  // X, Y, model, selection varbit in widget order.
  [159, 69, 22547, 3343], [83, 80, 22531, 3341], [256, 60, 22555, 3344],
  [237, 155, 22562, 3345], [126, 64, 22539, 3342],
];
// Positive sizes are horizontal, negative sizes are vertical.
const cage = [[2, 2, -2], [-2, 3, 2], [-2, -4, 2], [4, -2, -3]];

export function towerHint(machine: string, vars: Record<number, number>, widget: Widget): number | undefined {
  if (machine === "toweroflife.PressureMachine") {
    for (const [i, id] of [3351, 3352, 3353, 3355].entries()) {
      if (vars[id] === 5) continue;
      if (vars[i < 2 ? 3356 : 3357] !== i % 2) return (510 << 16) | (i < 2 ? 136 : 141);
      const left = vars[3347 + i] !== 1 && (i < 2 || vars[id] >= i + 1);
      return (510 << 16) | (128 + 2 * i + (left ? 0 : 1));
    }
  }
  if (machine === "toweroflife.PipeMachine") {
    for (const [i, [x, y, model, active]] of pipes.entries()) {
      if (vars[active] !== 1) continue;
      const piece = widget((511 << 16) | (9 + i));
      if (!piece) return;
      const control = piece.modelId !== model ? 15
        : piece.originalX > x + 4 ? 17 : piece.originalX < x - 4 ? 19
        : piece.originalY > y + 4 ? 21 : piece.originalY < y - 4 ? 23 : undefined;
      return control && ((511 << 16) | control);
    }
  }
  if (machine === "toweroflife.Cage") {
    const group = 509 << 16;
    const visible = (id: number) => {
      const w = widget(group | id);
      return w && !w.hidden;
    };
    for (const [side, sizes] of cage.entries()) {
      const base = 5 + 5 * side;
      if (!visible(base)) continue;
      for (const [i, size] of sizes.entries()) {
        const bar = widget(group | (base + 2 + i));
        if (!bar) return;
        if (bar.modelId === 22469 + 11 * side + 3 * i) continue;
        if (!visible(size > 0 ? 38 : 40)) return group | (size > 0 ? 41 : 44);
        const current = Number(widget(group | 56)?.text);
        if (!Number.isInteger(current)) return;
        return group | (current > Math.abs(size) ? 49 : current < Math.abs(size) ? 52 : 32);
      }
      return group | 29;
    }
  }
}
