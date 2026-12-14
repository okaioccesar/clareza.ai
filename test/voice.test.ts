// Voice capture: what the person says becomes a quick-capture task (title, day and time).
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTime, voiceError, voiceToTask } from '../src/core/voice.ts';

const today = '2026-12-14'; // a Monday

test('comando "adicionar tarefa" vira título limpo com dia e hora', () => {
  assert.deepEqual(voiceToTask('adicionar tarefa pagar luz amanhã às 9h', today), {
    title: 'Pagar luz',
    date: '2026-12-15',
    time: '09:00',
  });
  assert.deepEqual(voiceToTask('adicione uma tarefa: estudar inglês sexta 18:30', today), {
    title: 'Estudar inglês',
    date: '2026-12-18',
    time: '18:30',
  });
});

test('lembrete sem dia fica para hoje; lembrete só com hora ganha um título', () => {
  assert.deepEqual(voiceToTask('Lembrete às 15h ligar para o médico', today), {
    title: 'Ligar para o médico',
    date: today,
    time: '15:00',
  });
  assert.deepEqual(voiceToTask('lembrete às 15h', today), { title: 'Lembrete', date: today, time: '15:00' });
  assert.equal(voiceToTask('me lembra de comprar pão', today).title, 'Comprar pão');
});

test('frase comum continua igual e texto vazio não vira tarefa', () => {
  assert.deepEqual(voiceToTask('Novo projeto do site', today), { title: 'Novo projeto do site', date: today, time: '' });
  assert.equal(voiceToTask('   ', today).title, '');
  assert.equal(voiceToTask('adicionar tarefa', today).title, '');
});

test('horários falados', () => {
  assert.equal(extractTime('às 10 horas').time, '10:00');
  assert.equal(extractTime('15h30').time, '15:30');
  assert.equal(extractTime('às 7').time, '07:00');
  assert.equal(extractTime('às 25h').time, '');
  assert.equal(extractTime('sem hora').time, '');
});

test('erros do reconhecimento de voz viram mensagem clara em português', () => {
  assert.match(voiceError('not-allowed').message, /permissão para o microfone/);
  assert.equal(voiceError('not-allowed').typing, true);
  assert.match(voiceError('network').message, /Sem internet/);
  assert.equal(voiceError('network').typing, true);
  assert.match(voiceError('no-speech').message, /Não ouvi nada/);
  assert.equal(voiceError('no-speech').typing, false);
  assert.match(voiceError('audio-capture').message, /microfone/);
  assert.equal(voiceError('aborted').message, '');
  assert.match(voiceError('qualquer-outro').message, /Tente de novo/);
});
