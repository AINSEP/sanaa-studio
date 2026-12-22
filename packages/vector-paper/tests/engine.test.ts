import test from 'node:test';
import { runVectorContract } from '@sanaa/canvas/testing';
import { createPaperGeometry } from '@sanaa/vector-paper';

test('Paper adapter conforms to the VectorGeometry port', () => runVectorContract(createPaperGeometry()));
