/** Assinaturas da hospedagem de bots. Toda a lógica fica em lib/bot-billing/. */

import { routeBotPlansRequest } from './lib/bot-billing/router.js';

export default async (req: Request): Promise<Response> => routeBotPlansRequest(req);
