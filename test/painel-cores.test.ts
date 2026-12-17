// Pedido 030, bloco 2: variação do Painel sem "+800%" e cores sempre na paleta do Joey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeChange } from '../src/core/stats.ts';
import { CATEGORY_PALETTE, isBlueOrPurple, paletteHex, paletteKey } from '../src/core/palette.ts';
import { normalize } from '../src/core/workspace.ts';
import { COLORS } from '../src/core/model.ts';

test('variação: base zero vira "novo", base pequena mostra a diferença absoluta', () => {
  assert.deepEqual(describeChange(0, 0), { direction: 'none', text: 'nenhuma nas duas últimas semanas' });
  assert.equal(describeChange(5, 0).direction, 'up');
  assert.match(describeChange(5, 0).text, /^novo/);
  // 1 → 9 seria "+800%": vira "+8 tarefas".
  assert.deepEqual(describeChange(9, 1), { direction: 'up', text: '+8 tarefas vs. semana anterior' });
  assert.deepEqual(describeChange(1, 2), { direction: 'down', text: '−1 tarefa vs. semana anterior' });
  assert.deepEqual(describeChange(4, 4), { direction: 'flat', text: 'igual à semana anterior' });
});

test('variação: percentual só com base real e salto até 100%', () => {
  assert.deepEqual(describeChange(12, 10), { direction: 'up', text: '+20% vs. semana anterior' });
  assert.deepEqual(describeChange(5, 10), { direction: 'down', text: '−50% vs. semana anterior' });
  assert.deepEqual(describeChange(20, 10), { direction: 'up', text: '+100% vs. semana anterior' });
  assert.deepEqual(describeChange(90, 10), { direction: 'up', text: '+80 tarefas vs. semana anterior' });
  for (let previous = 0; previous < 40; previous++)
    for (const current of [0, 1, 3, 9, 30, 120]) {
      const match = describeChange(current, previous).text.match(/(\d+)%/);
      if (match) assert.ok(Number(match[1]) <= 100, `${current} vs ${previous}: ${match[0]}`);
    }
});

test('cores: chaves da paleta passam; nomes e hex antigos são mapeados para a paleta', () => {
  for (const key of COLORS) assert.equal(paletteKey(key), key);
  assert.equal(paletteKey('red'), 'rose');
  assert.equal(paletteKey('teal'), 'purple');
  assert.equal(paletteKey('yellow'), 'orange');
  assert.equal(paletteKey('#3f6ee8'), 'purple', 'azul vira sálvia');
  assert.equal(paletteKey('#8a2be2'), 'rose', 'roxo vira argila');
  assert.equal(paletteKey('#e0662a'), 'orange', 'laranja vira dourado');
  assert.equal(paletteKey(undefined), 'blue');
  assert.equal(paletteKey('url(x)'), 'blue');
});

test('cores de categoria: qualquer hex é exibido na paleta, sem azul nem roxo', () => {
  for (const hex of CATEGORY_PALETTE) assert.equal(paletteHex(hex), hex);
  assert.equal(paletteHex('#E0662A'), '#1a1a1a', 'tom antigo da paleta lima vira o cinza mais escuro');
  assert.equal(paletteHex('#6cc800'), '#4f4f4f', 'lima salvo aparece como cinza');
  assert.equal(paletteHex('#C0603A'), '#1a1a1a', 'terracota salvo aparece como cinza escuro');
  assert.equal(paletteHex('#b08a3e'), '#1a1a1a', 'dourado salvo (Grafite Dourado) aparece como cinza escuro');
  assert.equal(paletteHex('#b5656a'), '#8f8f8f', 'argila salva aparece como cinza');
  for (const hex of CATEGORY_PALETTE) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(r === g && g === b, `só cinzas: ${hex}`);
  }
  for (const hex of ['#3f6ee8', '#0000ff', '#2b7fb8', '#6b21a8', '#d24f78', '#123456', '#00ffff', '#808080']) {
    const shown = paletteHex(hex);
    assert.ok((CATEGORY_PALETTE as readonly string[]).includes(shown), `${hex} → ${shown}`);
    assert.equal(isBlueOrPurple(shown), false, `${hex} → ${shown}`);
  }
  assert.equal(paletteHex('#808080'), '#7d7d7d', 'cinza continua cinza');
  assert.equal(paletteHex('nada'), '#b5b5b5');
  for (const hex of CATEGORY_PALETTE) assert.equal(isBlueOrPurple(hex), false, hex);
});

test('cores antigas de áreas/projetos são guardadas como estão (só a exibição muda)', () => {
  const data = normalize({
    tasks: [],
    areas: [{ id: 'a', title: 'Casa', color: '#3366ff' }],
    projects: [
      { id: 'p', title: 'Site', color: 'teal' },
      { id: 'q', title: 'Velho', color: 'green' },
      { id: 'r', title: 'Lixo', color: '<script>' },
    ],
  });
  assert.equal(data.areas[0]!.color, '#3366ff');
  assert.equal(data.projects[0]!.color, 'teal');
  assert.equal(data.projects[1]!.color, 'green');
  assert.equal(data.projects[2]!.color, 'blue', 'valor inválido continua virando a cor padrão');
  assert.equal(paletteKey(data.areas[0]!.color), 'purple');
  assert.equal(paletteKey(data.projects[0]!.color), 'purple');
});
