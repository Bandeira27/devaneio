import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ENTRY_STEP, GUEST_STEPS, HOST_STEPS } from '@shared/game/entry-steps';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { DvInput } from '@shared/ui/field/input';
import { DvKeyValue } from '@shared/ui/key-value/key-value';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { DvSheetFields } from '@shared/ui/sheet-fields/sheet-fields';
import { DvSteps } from '@shared/ui/steps/steps';
import { DvState } from '@shared/ui/state/state';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { commaList } from '@shared/game/sheet-text';
import { CharacterStore } from '../../character.store';
import { budgetText } from '../../budget-text';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvIcon } from '../../../../shared/ui/icon/icon';

/** Tela de criar o personagem: nome e atributos do sistema. */
@Component({
  selector: 'dv-character-page',
  imports: [
    DvIcon,
    RouterLink,
    DvButton,
    DvDisclosure,
    DvField,
    DvInput,
    DvKeyValue,
    DvSelect,
    DvNotice,
    DvOrnament,
    DvSheetFields,
    DvState,
    DvSteps,
    DvStepper,
  ],
  providers: [CharacterStore],
  templateUrl: './character-page.html',
  styleUrl: './character-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CharacterPage implements OnInit {
  protected readonly fieldValue = fieldValue;
  protected readonly commaList = commaList;
  protected readonly budgetText = budgetText;
  protected readonly hostSteps = HOST_STEPS;
  protected readonly guestSteps = GUEST_STEPS;
  protected readonly entryStep = ENTRY_STEP;
  readonly tableId = input.required<string>();

  protected readonly store = inject(CharacterStore);
  protected readonly chosen = signal('');
  protected readonly options = computed<SelectOption[]>(() => [
    { value: '', label: '(escolha um personagem)' },
    ...(this.store.library() ?? []).map((one) => ({
      value: one.id,
      label: `${one.name}, de ${one.origin_title}`,
    })),
  ]);

  ngOnInit(): void {
    this.store.tableId.set(this.tableId());
    void this.store.load();
  }
}
