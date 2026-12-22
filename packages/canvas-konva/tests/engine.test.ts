import test from 'node:test';
import { runEngineContract } from '@sanaa/canvas/testing';
import { createKonvaEngine } from '../src/index.js';

test('Konva adapter conforms to the CanvasEngine port', () => runEngineContract(createKonvaEngine));
