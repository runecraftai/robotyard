// Failing fixture: a page reaches into another slice's api/ instead of its index.ts.
import { sendMessage } from '../../bots/api/send-message.ts';

export const leak = sendMessage;
