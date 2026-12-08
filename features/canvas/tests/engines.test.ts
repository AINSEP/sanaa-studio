import test from 'node:test';
import { createKonvaEngine } from '@sanaa/canvas-konva';
import { createSketchEngine } from '@sanaa/canvas-sketch';
import { createPaperGeometry } from '@sanaa/vector-paper';
import { runEngineContract, runVectorContract } from '../testing/index.js';

test('Konva adapter conforms to the CanvasEngine port', () => runEngineContract(createKonvaEngine));
test('Excalidraw adapter conforms to the CanvasEngine port', () => runEngineContract(createSketchEngine));
test('Paper adapter conforms to the VectorGeometry port', () => runVectorContract(createPaperGeometry()));
