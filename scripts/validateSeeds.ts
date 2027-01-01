import { Chess } from 'chess.js';
import { buildValidatedStarterData, STARTER_PACKS } from '../src/data/seedRepertoires';

function main() {
  const built = buildValidatedStarterData();
  let totalSteps = 0;

  for (const pack of STARTER_PACKS) {
    for (const line of pack.lines) {
      const chess = new Chess();
      for (let i = 0; i < line.steps.length; i++) {
        const step = line.steps[i];
        const move = chess.move(step.san);
        if (!move) {
          throw new Error(`Illegal move in ${pack.id} / ${line.chapter} at ply ${i + 1}: ${step.san}`);
        }
        if (!step.note || step.note.trim().length < 5) {
          throw new Error(`Missing Turkish explanation in ${pack.id} / ${line.chapter} at ply ${i + 1}`);
        }
        totalSteps += 1;
      }
    }
  }

  console.log(
    `[OK] Validated ${built.repertoires.length} starter repertoires, ${built.nodes.length} unique tree nodes, ${built.fsrsCards.length} FSRS cards, ${totalSteps} replayed moves cleanly in chess.js.`,
  );
}

main();
