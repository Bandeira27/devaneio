import { Component, type Type } from '@angular/core';
import * as connectionBadge from '../features/table/components/connection-badge/connection-badge.stories';
import * as tokens from '../design/tokens.stories';
import * as motion from '../design/movimento.stories';
import * as midirS from '../design/midir.stories';
import * as brandS from '../shared/ui/brand/brand.stories';
import * as midirComponentS from '../shared/ui/midir/midir.stories';
import * as diceSceneS from '../shared/ui/dice-scene/dice-scene.stories';
import * as fallSceneS from '../shared/ui/fall-scene/fall-scene.stories';
import * as ornamentS from '../shared/ui/ornament/ornament.stories';
import * as stepsS from '../shared/ui/steps/steps.stories';
import * as badgeS from '../shared/ui/badge/badge.stories';
import * as toastS from '../shared/ui/toast/toast.stories';
import * as tooltipS from '../shared/ui/tooltip/tooltip.stories';
import * as recordS from '../shared/ui/record/record.stories';
import * as keyValueS from '../shared/ui/key-value/key-value.stories';
import * as disclosureS from '../shared/ui/disclosure/disclosure.stories';
import * as suggestS from '../shared/ui/suggest/suggest.stories';
import * as helpS from '../shared/ui/help/help.stories';
import * as stateS from '../shared/ui/state/state.stories';
import * as blankS from '../shared/ui/blank/blank.stories';
import * as choiceS from '../shared/ui/choice/choice.stories';
import * as button from '../shared/ui/button/button.stories';
import * as copyField from '../shared/ui/copy-field/copy-field.stories';
import * as field from '../shared/ui/field/field.stories';
import * as icon from '../shared/ui/icon/icon.stories';
import * as emblemS from '../shared/ui/emblem/emblem.stories';
import * as playClockS from '../shared/ui/play-clock/play-clock.stories';
import * as notice from '../shared/ui/notice/notice.stories';
import * as pips from '../shared/ui/pips/pips.stories';
import * as sheet from '../shared/ui/sheet/sheet.stories';
import * as sheetDrawer from '../shared/ui/sheet/sheet-drawer.stories';
import * as stepper from '../shared/ui/stepper/stepper.stories';
import * as selectS from '../shared/ui/select/select.stories';
import * as listEditorS from '../shared/ui/list-editor/list-editor.stories';
import * as tabsS from '../shared/ui/tabs/tabs.stories';
import * as sidebarS from '../layout/sidebar/sidebar.stories';
import * as accountS from '../features/account/pages/account-page/account.stories';
import * as accountRedesignS from '../layout/shell/account-redesign.stories';
import * as characterS from '../features/character/pages/character-page/character.stories';
import * as settingsS from '../features/settings/pages/settings-page/settings.stories';
import * as editorS from '../features/editor/pages/edit-page/editor.stories';
import * as rulesS from '../features/editor/sections/rules.stories';
import * as npcAttributesS from '../features/editor/sections/npc-attributes.stories';
import * as worldS from '../features/editor/workspace/world.stories';
import * as mapPartsS from '../features/editor/components/world-map/world-map.stories';
import * as worldMapS from '../features/editor/workspace/world-map.stories';
import * as logicS from '../features/editor/workspace/logic.stories';
import * as ruleTrialS from '../features/editor/workspace/rule-trial.stories';
import * as draftsS from '../features/editor/workspace/drafts.stories';
import * as conditionsS from '../features/editor/workspace/conditions.stories';
import * as tableActionsS from '../features/table/components/sheets/actions.stories';
import * as campaignS from '../features/campaign/campaign.stories';
import * as tablesS from '../features/campaign/tables.stories';
import * as tablesStatusS from '../features/campaign/tables-status.stories';
import * as newTableS from '../features/campaign/new-table.stories';
import * as homeS from '../features/home/pages/home-page/home.stories';
import * as inviteS from '../features/invite/pages/invite-page/invite.stories';
import * as joinS from '../features/join/pages/join-page/join.stories';
import * as sheetS from '../features/table/pages/sheet-page/sheet.stories';
import * as bookS from '../features/table/pages/book-page/book.stories';
import * as outcomeS from '../features/table/pages/table-page/outcome.stories';
import * as lobbyS from '../features/table/pages/table-page/lobby.stories';
import * as tablePageS from '../features/table/pages/table-page/table-page.stories';
import * as talkingS from '../features/table/pages/table-page/talking.stories';
import * as chatS from '../features/table/pages/table-page/chat.stories';
import * as feedDraftS from '../features/table/components/feed-list/feed-draft.stories';
import type { StoryRecipe } from './story';

/**
 * Todos os arquivos de stories (tools/stories-list.spec.ts falha se um `*.stories.ts` novo não estiver aqui). Alimenta o
 * teste de fumaça (`stories.spec.ts`) e a auditoria de acessibilidade (`stories-N.a11y.spec.ts`).
 */
export const FILES: Record<string, Record<string, unknown>> = {
  'design/midir.stories.ts': midirS,
  'design/movimento.stories.ts': motion,
  'design/tokens.stories.ts': tokens,
  'features/table/components/connection-badge/connection-badge.stories.ts': connectionBadge,
  'shared/ui/badge/badge.stories.ts': badgeS,
  'shared/ui/steps/steps.stories.ts': stepsS,
  'shared/ui/brand/brand.stories.ts': brandS,
  'shared/ui/midir/midir.stories.ts': midirComponentS,
  'shared/ui/dice-scene/dice-scene.stories.ts': diceSceneS,
  'shared/ui/fall-scene/fall-scene.stories.ts': fallSceneS,
  'shared/ui/ornament/ornament.stories.ts': ornamentS,
  'shared/ui/toast/toast.stories.ts': toastS,
  'shared/ui/tooltip/tooltip.stories.ts': tooltipS,
  'shared/ui/record/record.stories.ts': recordS,
  'shared/ui/key-value/key-value.stories.ts': keyValueS,
  'shared/ui/disclosure/disclosure.stories.ts': disclosureS,
  'shared/ui/help/help.stories.ts': helpS,
  'shared/ui/suggest/suggest.stories.ts': suggestS,
  'shared/ui/state/state.stories.ts': stateS,
  'shared/ui/blank/blank.stories.ts': blankS,
  'shared/ui/choice/choice.stories.ts': choiceS,
  'shared/ui/button/button.stories.ts': button,
  'shared/ui/copy-field/copy-field.stories.ts': copyField,
  'shared/ui/field/field.stories.ts': field,
  'shared/ui/icon/icon.stories.ts': icon,
  'shared/ui/emblem/emblem.stories.ts': emblemS,
  'shared/ui/play-clock/play-clock.stories.ts': playClockS,
  'shared/ui/notice/notice.stories.ts': notice,
  'shared/ui/pips/pips.stories.ts': pips,
  'shared/ui/sheet/sheet.stories.ts': sheet,
  'shared/ui/sheet/sheet-drawer.stories.ts': sheetDrawer,
  'shared/ui/stepper/stepper.stories.ts': stepper,
  'shared/ui/select/select.stories.ts': selectS,
  'shared/ui/list-editor/list-editor.stories.ts': listEditorS,
  'shared/ui/tabs/tabs.stories.ts': tabsS,
  'layout/sidebar/sidebar.stories.ts': sidebarS,
  'features/table/pages/table-page/lobby.stories.ts': lobbyS,
  'features/table/pages/table-page/outcome.stories.ts': outcomeS,
  'features/account/pages/account-page/account.stories.ts': accountS,
  'layout/shell/account-redesign.stories.ts': accountRedesignS,
  'features/character/pages/character-page/character.stories.ts': characterS,
  'features/settings/pages/settings-page/settings.stories.ts': settingsS,
  'features/editor/pages/edit-page/editor.stories.ts': editorS,
  'features/editor/sections/rules.stories.ts': rulesS,
  'features/editor/sections/npc-attributes.stories.ts': npcAttributesS,
  'features/editor/workspace/world.stories.ts': worldS,
  'features/editor/workspace/world-map.stories.ts': worldMapS,
  'features/editor/components/world-map/world-map.stories.ts': mapPartsS,
  'features/editor/workspace/logic.stories.ts': logicS,
  'features/editor/workspace/rule-trial.stories.ts': ruleTrialS,
  'features/editor/workspace/drafts.stories.ts': draftsS,
  'features/editor/workspace/conditions.stories.ts': conditionsS,
  'features/table/components/sheets/actions.stories.ts': tableActionsS,
  'features/campaign/campaign.stories.ts': campaignS,
  'features/campaign/tables.stories.ts': tablesS,
  'features/campaign/tables-status.stories.ts': tablesStatusS,
  'features/campaign/new-table.stories.ts': newTableS,
  'features/home/pages/home-page/home.stories.ts': homeS,
  'features/invite/pages/invite-page/invite.stories.ts': inviteS,
  'features/join/pages/join-page/join.stories.ts': joinS,
  'features/table/pages/sheet-page/sheet.stories.ts': sheetS,
  'features/table/pages/book-page/book.stories.ts': bookS,
  'features/table/pages/table-page/table-page.stories.ts': tablePageS,
  'features/table/pages/table-page/talking.stories.ts': talkingS,
  'features/table/pages/table-page/chat.stories.ts': chatS,
  'features/table/components/feed-list/feed-draft.stories.ts': feedDraftS,
};

/** Um componente novo por receita: o template e os imports vêm da story, então o decorador é aplicado em tempo de execução (JIT). */
export function hostOf(recipe: StoryRecipe): Type<unknown> {
  class StoryHost {
    readonly ready = true;
  }
  return Component({ template: recipe.template, imports: recipe.imports })(
    StoryHost,
  ) as Type<unknown>;
}
