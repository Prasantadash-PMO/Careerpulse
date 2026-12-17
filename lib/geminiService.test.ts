import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractInteractionText,
  parseGeminiJsonOutput,
  resolveModelCandidates,
} from './geminiService.ts';

test('resolveModelCandidates defaults to gemini-3.5-flash-lite then gemini-4-hydrogen', () => {
  assert.deepEqual(resolveModelCandidates('auto'), [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ]);
  assert.deepEqual(resolveModelCandidates('gemini-3.5-flash-lite'), [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ]);
});

test('extractInteractionText reads output_text and falls back to model_output steps', () => {
  assert.equal(
    extractInteractionText({ output_text: '  Gemini AI is live and connected.  ' }),
    'Gemini AI is live and connected.'
  );

  assert.equal(
    extractInteractionText({
      steps: [
        { type: 'thought', content: [{ type: 'text', text: 'internal reasoning' }] },
        { type: 'model_output', content: [{ type: 'text', text: '{"ok":true}' }] },
      ],
    }),
    '{"ok":true}'
  );
});

test('parseGeminiJsonOutput strips markdown fences cleanly', () => {
  const parsed = parseGeminiJsonOutput('```json\n{"questions":["Q1","Q2"]}\n```') as {
    questions: string[];
  };
  assert.deepEqual(parsed.questions, ['Q1', 'Q2']);
});
