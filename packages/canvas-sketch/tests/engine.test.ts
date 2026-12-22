import test from 'node:test';
import { runEngineContract } from '@sanaa/canvas/testing';
import { createSketchEngine } from '../src/index.js';

test('Excalidraw adapter conforms to the CanvasEngine port', () => runEngineContract(createSketchEngine));
