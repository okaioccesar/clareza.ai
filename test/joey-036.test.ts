// Pedido 036: cores sem colisão na exibição e insights do Painel só com amostra e margem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { distinctKeys, paletteKey } from '../src/core/palette.ts';
import { clearLeader } from '../src/core/stats.ts';
import { detectPlatform } from '../src/app/features/pwa.ts';

test('cores: Saúde e Estudos não ficam as duas em menta; a segunda vai para a próxima livre', () => {
  const areas = [
    { id: 'trabalho', color: 'green' },
    { id: 'casa', color: 'orange' },
    { id: 'saude', color: '#3366ff' },
    { id: 'estudos', color: 'purple' },
  ];
  assert.equal(paletteKey('#3366ff'), 'purple');
  const shown = distinctKeys(areas);
  assert.equal(shown.get('trabalho'), 'green');
  assert.equal(shown.get('casa'), 'orange');
  assert.equal(shown.get('saude'), 'purple', 'a primeira mantém a cor');
  assert.equal(shown.get('estudos'), 'blue', 'a segunda vai para a próxima livre (volta ao início da paleta)');
  assert.equal(new Set(shown.values()).size, 4);
  assert.equal(areas[3]!.color, 'purple', 'a cor salva não muda');
});

test('cores: ordem estável, próxima livre em ordem e excesso mantém a cor mapeada', () => {
  assert.deepEqual([...distinctKeys([{ id: 'a', color: 'blue' }, { id: 'b', color: 'blue' }, { id: 'c', color: 'blue' }]).values()], [
    'blue',
    'green',
    'orange',
  ]);
  // Mesma lista, mesmo resultado.
  const list = [{ id: 'x', color: 'rose' }, { id: 'y', color: 'red' }];
  assert.deepEqual([...distinctKeys(list)], [...distinctKeys(list)]);
  assert.equal(distinctKeys(list).get('y'), 'purple');
  const six = ['blue', 'green', 'orange', 'rose', 'purple', 'green'].map((color, i) => ({ id: String(i), color }));
  assert.equal(distinctKeys(six).get('5'), 'green', 'com mais áreas que cores, a sexta fica com a sua');
});

test('insights: só com total >= 10 e liderança de pelo menos 2', () => {
  assert.equal(clearLeader([0, 0, 0, 0, 0, 2, 3]), null, '3 contra 2 não é veredito');
  assert.equal(clearLeader([0, 6, 2, 0]), null, 'total 8 é pouco');
  assert.equal(clearLeader([0, 6, 2, 2]), 1);
  assert.equal(clearLeader([1, 5, 4, 0]), null, 'liderança de 1');
  assert.equal(clearLeader([1, 6, 4, 0]), 1);
  assert.equal(clearLeader([5, 5, 0, 0]), null, 'empate');
  assert.equal(clearLeader([]), null);
});

test('instalar: plataforma pelo navegador', () => {
  const ua = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
    android: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0',
    firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  };
  assert.equal(detectPlatform(ua.iphone), 'ios');
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh) Safari', true), 'ios', 'iPad se apresenta como Mac');
  assert.equal(detectPlatform(ua.android), 'android');
  assert.equal(detectPlatform(ua.edge), 'desktop');
  assert.equal(detectPlatform(ua.firefox), 'other');
});
