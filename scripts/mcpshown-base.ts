/**
 * Spec 120 T560 slice 5: for a test that runs an MCP sink (`src/main/mcpshown.ts`): hands the window's marker (`mdplain.js` of the source tree) the compiled shared list
 * of hidden characters (`safetext-shared`) and points the sinks that have no deps object at it. Import this first.
 */
import './safetext-shared';
import * as path from 'path';
import { setShownBase } from '../src/main/mcpshown';

export const BASE = path.join(__dirname, '..', '..', 'src', 'main');
setShownBase(BASE);
