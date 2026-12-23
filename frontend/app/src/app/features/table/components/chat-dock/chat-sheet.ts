import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';
import { ChatThread } from './chat-thread';

/** A conversa como folha do pé da tela (celular). */
@Component({
  selector: 'dv-chat-sheet',
  imports: [DvSheetHead, ChatThread],
  templateUrl: './chat-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatSheet {}
