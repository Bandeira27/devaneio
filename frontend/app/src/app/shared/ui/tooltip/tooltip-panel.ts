import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** O balão do `dvTooltip`: só o texto, num painel pequeno. Quem o abre (a diretiva) cuida da posição e de fechá-lo. */
@Component({
  selector: 'dv-tooltip-panel',
  templateUrl: './tooltip-panel.html',
  styleUrl: './tooltip-panel.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'tooltip', '[id]': 'panelId()' },
})
export class DvTooltipPanel {
  /** O texto do balão. */
  readonly text = input.required<string>();
  /** O id que a diretiva liga ao elemento por `aria-describedby`. */
  readonly panelId = input.required<string>();
}
