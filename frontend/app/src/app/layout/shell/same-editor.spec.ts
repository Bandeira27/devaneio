import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { staysInEditor, urlOf } from './same-editor';

@Component({ template: '' })
class Page {}

const nobody = () => false;

describe('staysInEditor', () => {
  it.each([
    ['outro item', '/c/vale/roteiro/npcs/0', '/c/vale/roteiro/npcs/1', true],
    ['outra aba', '/c/vale/roteiro/npcs/0', '/c/vale/roteiro/regras', true],
    ['a própria campanha', '/c/vale/roteiro/regras?x=1', '/c/vale/roteiro', true],
    ['outra campanha', '/c/vale/roteiro', '/c/mar/roteiro', false],
    ['entrar no editor', '/c/vale', '/c/vale/roteiro', false],
    ['sair do editor', '/c/vale/roteiro', '/c/vale/mesas', false],
    ['abrir a campanha nova', '/', '/c/nova/roteiro', false],
  ])('%s', (_what, from, to, stays) => {
    expect(staysInEditor(from, to, nobody)).toBe(stays);
  });

  it('gravar a campanha nova troca o id, não a tela', () => {
    const created = (id: string) => id === 'vale';
    expect(staysInEditor('/c/nova/roteiro/npcs/0', '/c/vale/roteiro/npcs/0', created)).toBe(true);
    expect(staysInEditor('/c/nova/roteiro', '/c/mar/roteiro', created)).toBe(false);
  });
});

describe('urlOf', () => {
  it('a partir da raiz, que é o que a transição de tela entrega, dá o endereço inteiro', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'c/:id',
            component: Page,
            children: [{ path: 'roteiro', children: [{ path: 'npcs/:posicao', component: Page }] }],
          },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/c/vale/roteiro/npcs/2');
    expect(urlOf(router.routerState.snapshot.root)).toBe('/c/vale/roteiro/npcs/2');
  });
});
