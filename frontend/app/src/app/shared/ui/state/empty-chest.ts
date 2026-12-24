import { ChangeDetectionStrategy, Component } from '@angular/core';
import { pixelPath } from '../icon/icon-pixels';

/**
 * O baú aberto e vazio, em grade de pixels. Cada letra é um tom: `b` a ferragem de bronze, `h` o brilho dela, `w` e `d` a
 * madeira clara e escura, `k` o fundo, onde não há nada (só `t`, a teia no canto).
 */
const CHEST: readonly string[] = [
  '.....bbbbbbbbbbbbbb.....',
  '...bbwbwwwwwwwwwwbwbb...',
  '..bwwwbwwwwwwwwwwbwwwb..',
  '..bwwwbwwwwwwwwwwbwwwb..',
  '..bdddbddddddddddbdddb..',
  '..bhhhhhhhhhhhhhhhhhhb..',
  '..bkktktkkkkkkkkkkkkkb..',
  '..bktktkkkkkkkkkkkkkkb..',
  '.bbtktkkkkkkkkkkkkkkkbb.',
  '.bkktkkkkkkkkkkkkkkkkkb.',
  'bhhhhhhhhhhhhhhhhhhhhhhb',
  'bwwwwbwwwwbbbbwwwwbwwwwb',
  'bwwwwbwwwwbkkbwwwwbwwwwb',
  'bddddbddddbkkbddddbddddb',
  'bwwwwbwwwwbbbbwwwwbwwwwb',
  'bwwwwbwwwwwwwwwwwwbwwwwb',
  'bddddbddddddddddddbddddb',
  'bbbbbbbbbbbbbbbbbbbbbbbb',
];

const TONES = ['b', 'h', 'w', 'd', 'k', 't'] as const;

/** O traço de cada tom do desenho: um caminho por cor, todos do mesmo desenho. */
const PATHS = TONES.map((tone) => ({
  tone,
  path: pixelPath(CHEST.map((row) => [...row].map((c) => (c === tone ? '#' : '.')).join(''))),
}));

/** O desenho do estado vazio: um baú aberto sem nada dentro. Decoração (a mensagem ao lado é que diz o que falta). */
@Component({
  selector: 'dv-empty-chest',
  templateUrl: './empty-chest.html',
  styleUrl: './empty-chest.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
})
export class EmptyChest {
  protected readonly paths = PATHS;
}
